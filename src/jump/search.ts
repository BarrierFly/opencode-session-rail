/**
 * Anchored jump for messages that are scrolled far out of the host's window.
 *
 * The host only mounts transcript rows near the viewport. A plugin therefore
 * cannot find a row that is far away, but it can still jump precisely:
 *
 *   1. Read the mounted rows' message ids after a scroll.
 *   2. Compare the target's message order against the mounted range.
 *   3. Binary-search `scrollTop` until the target is mounted, then reveal it.
 *
 * The search only needs a monotonic oracle: larger scrollTop => mounted rows
 * come from later in the message list.
 */

export interface JumpTranscript {
  readonly messageIDs: readonly string[]
  readonly heights: readonly number[]
  readonly viewportHeight: number
  readonly windowRows: number
}

export type JumpFailure = "unknown-target" | "window-not-reached" | "empty"

export interface JumpInput extends JumpTranscript {
  readonly target: string
  readonly order: ReadonlyMap<string, number>
  readonly mount?: (scrollTop: number) => string[]
  readonly reveal: (scrollTop: number, messageID: string) => void
  readonly maxSteps?: number
  readonly startScrollTop?: number
}

export interface JumpResult {
  readonly ok: boolean
  readonly steps: number
  readonly scrollTop: number
  readonly reason?: JumpFailure
}

export function contentHeight(transcript: Pick<JumpTranscript, "heights">): number {
  return transcript.heights.reduce((sum, height) => sum + height, 0)
}

/** Mounted rows at a scroll offset, top to bottom. Mirrors the host's window. */
export function mountAt(transcript: JumpTranscript, scrollTop: number): string[] {
  const top = scrollTop - transcript.windowRows
  const bottom = scrollTop + transcript.viewportHeight + transcript.windowRows
  const ids: string[] = []
  let y = 0
  for (let index = 0; index < transcript.heights.length; index++) {
    const height = transcript.heights[index]!
    if (y < bottom && y + height > top) ids.push(transcript.messageIDs[index]!)
    y += height
  }
  return ids
}

export function jumpToMessage(input: JumpInput): JumpResult {
  const orderOf = (id: string) => input.order.get(id) ?? -1
  const targetIndex = orderOf(input.target)
  if (targetIndex < 0) return { ok: false, steps: 0, scrollTop: 0, reason: "unknown-target" }

  const total = contentHeight(input)
  if (total <= 0) return { ok: false, steps: 0, scrollTop: 0, reason: "empty" }
  const maxScroll = Math.max(0, total - input.viewportHeight)
  const maxSteps = input.maxSteps ?? 48
  const mount = input.mount ?? ((top: number) => mountAt(input, top))
  let steps = 0
  let scrollTop = Math.min(maxScroll, Math.max(0, input.startScrollTop ?? maxScroll))

  const inWindow = (ids: readonly string[]) => ids.some((id) => orderOf(id) === targetIndex)

  // Already visible? Do not scroll away from the reader's current place.
  if (inWindow(mount(scrollTop))) {
    input.reveal(scrollTop, input.target)
    return { ok: true, steps: 0, scrollTop }
  }

  let lo = 0
  let hi = maxScroll
  while (lo <= hi && steps < maxSteps) {
    steps++
    const mid = Math.floor((lo + hi) / 2)
    scrollTop = mid
    const ids = mount(mid)
    if (ids.length === 0) {
      lo = mid + 1
      continue
    }
    const indices = ids.map(orderOf).filter((value) => value >= 0)
    if (indices.length === 0) {
      lo = mid + 1
      continue
    }
    const min = Math.min(...indices)
    const max = Math.max(...indices)
    if (targetIndex >= min && targetIndex <= max) {
      input.reveal(mid, input.target)
      return { ok: true, steps, scrollTop: mid }
    }
    if (targetIndex < min) hi = mid - 1
    else lo = mid + 1
  }

  return { ok: false, steps, scrollTop, reason: "window-not-reached" }
}