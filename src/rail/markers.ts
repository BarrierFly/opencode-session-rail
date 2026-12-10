import type { Marker, MarkerKind, MarkerMode } from "../types.js"
import type { Calibration } from "./calibration.js"

export interface MarkerPart {
  readonly type?: string
  readonly id?: string
  readonly name?: string
  readonly text?: string
}

export interface MarkerMessage {
  readonly id: string
  readonly type?: string
  readonly text?: string
  readonly content?: readonly MarkerPart[]
  readonly time?: { readonly created?: number }
}

interface MarkerSpec {
  readonly id: string
  readonly messageID: string
  readonly partID?: string
  readonly kind: MarkerKind
  readonly ordinal: number
  readonly title: string
  /** Position within its message (0..1) for multiple tool markers. */
  readonly fraction: number
}

/**
 * Build the semantic markers for the rail.
 *
 * Exact positions come from calibration. Messages that have never been mounted
 * are interpolated by ordinal between the nearest calibrated messages, then
 * clamped to the transcript's content height. Calibration improves as the user
 * reads; an uncalibrated rail is still useful and never paints outside bounds.
 */
export function buildMarkers(input: {
  readonly messages: readonly MarkerMessage[]
  readonly calibration: Calibration
  readonly contentHeight: number
  readonly mode: MarkerMode
}): Marker[] {
  const { messages, calibration, contentHeight, mode } = input
  if (messages.length === 0) return []

  const ordered = orderMessages(messages)
  const specs = collectSpecs(ordered, mode)
  if (specs.length === 0) return []

  const positions = estimatePositions(ordered, calibration, contentHeight)
  const maxY = Math.max(0, contentHeight)

  return specs.map((spec) => {
    let contentY: number
    if (spec.partID !== undefined) {
      const anchor = calibration.partAnchor(`session-part:${spec.messageID}:${spec.partID}`)
      const rowAnchor = anchor ? anchor.contentY : undefined
      if (rowAnchor !== undefined) {
        contentY = rowAnchor
      } else {
        const start = positions[spec.ordinal] ?? 0
        const next = spec.ordinal + 1 < positions.length ? (positions[spec.ordinal + 1] ?? maxY) : maxY
        contentY = start + (next - start) * spec.fraction
      }
    } else {
      contentY = positions[spec.ordinal] ?? 0
    }
    return {
      id: spec.id,
      messageID: spec.messageID,
      ...(spec.partID === undefined ? {} : { partID: spec.partID }),
      kind: spec.kind,
      ordinal: spec.ordinal,
      contentY: clamp(contentY, 0, maxY),
      title: spec.title,
    }
  })
}

function orderMessages(messages: readonly MarkerMessage[]): MarkerMessage[] {
  // `session.message.list()` is the host's transcript order; the rail and the
  // jump search must use the same order, so do not re-sort it by timestamp.
  return [...messages]
}

function collectSpecs(messages: readonly MarkerMessage[], mode: MarkerMode): MarkerSpec[] {
  const specs: MarkerSpec[] = []
  for (let ordinal = 0; ordinal < messages.length; ordinal++) {
    const message = messages[ordinal]!
    if (mode === "user") {
      if (message.type !== "user" || !hasText(message.text)) continue
      specs.push({
        id: message.id,
        messageID: message.id,
        kind: "user",
        ordinal,
        title: messageTitle(message, ordinal),
        fraction: 0,
      })
      continue
    }

    if (mode === "turn") {
      if (message.type !== "assistant") continue
      specs.push({
        id: message.id,
        messageID: message.id,
        kind: "turn",
        ordinal,
        title: messageTitle(message, ordinal),
        fraction: 0,
      })
      continue
    }

    // all: user prompts plus every tool call.
    if (message.type === "user" && hasText(message.text)) {
      specs.push({
        id: message.id,
        messageID: message.id,
        kind: "user",
        ordinal,
        title: messageTitle(message, ordinal),
        fraction: 0,
      })
      continue
    }
    if (message.type !== "assistant") continue
    const tools = (message.content ?? []).filter((part) => part.type === "tool" && typeof part.id === "string")
    for (let index = 0; index < tools.length; index++) {
      const part = tools[index]!
      specs.push({
        id: `${message.id}:${part.id}`,
        messageID: message.id,
        partID: part.id,
        kind: "tool",
        ordinal,
        title: part.name ? `Tool: ${part.name}` : "Tool call",
        fraction: tools.length === 1 ? 0.5 : (index + 1) / (tools.length + 1),
      })
    }
  }
  return specs
}

/**
 * Position every message in content space. Exact calibrations win; gaps are
 * interpolated between known neighbours. With no calibration at all, ordinals
 * spread evenly across the content height (the documented first-run behavior).
 */
export function estimatePositions(
  messages: readonly MarkerMessage[],
  calibration: Calibration,
  contentHeight: number,
): number[] {
  const count = messages.length
  if (count === 0) return []
  const height = Math.max(0, contentHeight)
  const known = new Map<number, number>()
  for (let index = 0; index < count; index++) {
    const value = calibration.messageStart(messages[index]!.id)
    if (value !== undefined) known.set(index, value)
  }

  if (known.size === 0) {
    return messages.map((_, index) => clamp((index / Math.max(1, count)) * height, 0, height))
  }

  const knownIndices = [...known.keys()].sort((left, right) => left - right)
  const knownPositions = knownIndices.map((index) => known.get(index) as number)
  const averageGap = averageStep(knownIndices, knownPositions, height, count)

  const result = new Array<number>(count)
  for (let index = 0; index < count; index++) {
    const exact = known.get(index)
    if (exact !== undefined) {
      result[index] = exact
      continue
    }
    const before = lastAtMost(knownIndices, index)
    const after = firstAtLeast(knownIndices, index)
    if (before !== undefined && after !== undefined) {
      const beforeIndex = knownIndices[before]!
      const afterIndex = knownIndices[after]!
      const beforeY = knownPositions[before]!
      const afterY = knownPositions[after]!
      const span = Math.max(1, afterIndex - beforeIndex)
      result[index] = beforeY + ((afterY - beforeY) * (index - beforeIndex)) / span
    } else if (before !== undefined) {
      const beforeIndex = knownIndices[before]!
      result[index] = knownPositions[before]! + averageGap * (index - beforeIndex)
    } else if (after !== undefined) {
      const afterIndex = knownIndices[after]!
      result[index] = knownPositions[after]! - averageGap * (afterIndex - index)
    } else {
      result[index] = (index / Math.max(1, count)) * height
    }
  }

  // Transcript order is monotonic in content space. Floating point noise from
  // interpolation must not make a later marker paint above an earlier one.
  let previous = 0
  for (let index = 0; index < result.length; index++) {
    const value = clamp(Math.max(result[index]!, previous), 0, height)
    result[index] = value
    previous = value
  }
  return result
}

function averageStep(indices: readonly number[], positions: readonly number[], height: number, count: number): number {
  if (indices.length >= 2) {
    const firstIndex = indices[0]!
    const lastIndex = indices[indices.length - 1]!
    const firstY = positions[0]!
    const lastY = positions[positions.length - 1]!
    const span = lastIndex - firstIndex
    if (span > 0) return Math.max(0, (lastY - firstY) / span)
  }
  return height / Math.max(1, count)
}

function lastAtMost(indices: readonly number[], value: number): number | undefined {
  let found: number | undefined
  for (let index = 0; index < indices.length; index++) {
    if (indices[index]! <= value) found = index
    else break
  }
  return found
}

function firstAtLeast(indices: readonly number[], value: number): number | undefined {
  for (let index = 0; index < indices.length; index++) {
    if (indices[index]! >= value) return index
  }
  return undefined
}

function messageTitle(message: MarkerMessage, ordinal: number): string {
  if (message.type === "user" && hasText(message.text)) return snippet(message.text)
  if (message.type === "assistant") {
    const text = (message.content ?? []).find((part) => part.type === "text" && hasText(part.text))
    if (text?.text) return snippet(text.text)
    return `Assistant turn ${ordinal + 1}`
  }
  return `Message ${ordinal + 1}`
}

function snippet(value: string | undefined): string {
  if (!value) return ""
  const collapsed = value.replace(/\s+/g, " ").trim()
  if (collapsed.length <= 72) return collapsed
  return `${collapsed.slice(0, 71)}…`
}

function hasText(value: string | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}