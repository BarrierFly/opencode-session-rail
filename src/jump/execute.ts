import type { MountedRow } from "../types.js"
import type { TranscriptHost } from "../host/transcript.js"

export type JumpFailureReason =
  | "not-ready"
  | "unknown-target"
  | "empty-transcript"
  | "window-not-reached"
  | "target-not-mounted"
  | "cancelled"
  | "reveal-failed"

export interface JumpExecutionInput {
  readonly host: TranscriptHost
  readonly order: ReadonlyMap<string, number>
  readonly targetMessageID: string
  /** Prefer a specific part row when the caller knows it. */
  readonly targetRowID?: string
  readonly align: "start" | "nearest"
  readonly maxSteps?: number
  readonly fallbackContentY?: number
  readonly isCancelled?: () => boolean
  readonly onProgress?: (step: number, scrollTop: number, rows: readonly MountedRow[]) => void
}

export interface JumpExecutionResult {
  readonly ok: boolean
  readonly approximate: boolean
  readonly steps: number
  readonly reason?: JumpFailureReason
}

const DEFAULT_MAX_STEPS = 48

/**
 * Drive the binary search against the live ScrollBox. Each step is one frame,
 * so the caller must not await an unbounded number of them.
 */
export async function executeJump(input: JumpExecutionInput): Promise<JumpExecutionResult> {
  const { host } = input
  if (!host.ready) return { ok: false, approximate: false, steps: 0, reason: "not-ready" }

  const targetIndex = input.order.get(input.targetMessageID)
  if (targetIndex === undefined || targetIndex < 0) {
    return { ok: false, approximate: false, steps: 0, reason: "unknown-target" }
  }

  const initial = host.scroll()
  if (initial.height <= 0) return { ok: false, approximate: false, steps: 0, reason: "empty-transcript" }

  const wasSticky = host.sticky()
  host.setSticky(false)
  let steps = 0

  const reveal = async (rows: readonly MountedRow[]): Promise<boolean> => {
    const targetRows = rows.filter((row) => row.messageID === input.targetMessageID)
    if (targetRows.length === 0) return false
    const preferred = input.targetRowID
      ? targetRows.find((row) => row.rowID === input.targetRowID)
      : undefined
    const row = preferred ?? targetRows.reduce((best, candidate) => (candidate.contentY < best.contentY ? candidate : best))
    if (await host.scrollChildIntoView(row.rowID, input.align)) {
      const atEnd = targetIndex >= maxOrder(input.order)
      if (atEnd && wasSticky) host.setSticky(true)
      return true
    }
    return false
  }

  if (await reveal(host.mountedRows())) {
    return { ok: true, approximate: false, steps: 0 }
  }

  const maxScroll = Math.max(0, initial.height - initial.viewport)
  let lo = 0
  let hi = maxScroll
  let lastMid = -1
  const maxSteps = input.maxSteps ?? DEFAULT_MAX_STEPS

  while (lo <= hi && steps < maxSteps) {
    if (input.isCancelled?.()) return { ok: false, approximate: false, steps, reason: "cancelled" }
    if (!host.ready) return { ok: false, approximate: false, steps, reason: "not-ready" }
    steps++
    const mid = Math.floor((lo + hi) / 2)
    if (mid === lastMid) break
    lastMid = mid

    host.scrollTo(mid)
    await host.afterLayout()
    const rows = host.mountedRows()
    input.onProgress?.(steps, mid, rows)
    if (await reveal(rows)) {
      return { ok: true, approximate: false, steps }
    }

    const indices = rows
      .map((row) => input.order.get(row.messageID))
      .filter((value): value is number => value !== undefined && value >= 0)
    if (indices.length === 0) {
      lo = mid + 1
      continue
    }

    const min = Math.min(...indices)
    const max = Math.max(...indices)
    if (targetIndex < min) {
      hi = mid - 1
    } else if (targetIndex > max) {
      lo = mid + 1
    } else {
      // The order says the target is inside this window but no row carries its
      // id. That happens when the plugin's message list is behind the host's
      // mounted rows. Land on the nearest row instead of pretending success.
      const nearest = rows.reduce<MountedRow | undefined>((best, row) => {
        const order = input.order.get(row.messageID)
        if (order === undefined) return best
        if (order < targetIndex) return best
        if (!best) return row
        const bestOrder = input.order.get(best.messageID) ?? Number.MAX_SAFE_INTEGER
        return order < bestOrder ? row : best
      }, undefined)
      if (nearest) await host.scrollChildIntoView(nearest.rowID, input.align)
      return { ok: false, approximate: true, steps, reason: "target-not-mounted" }
    }
  }

  if (input.isCancelled?.()) return { ok: false, approximate: false, steps, reason: "cancelled" }
  const fallback = input.fallbackContentY
  if (fallback !== undefined && Number.isFinite(fallback)) {
    host.scrollTo(Math.min(maxScroll, Math.max(0, fallback)))
    await host.afterLayout()
  }
  return { ok: false, approximate: true, steps, reason: "window-not-reached" }
}

function maxOrder(order: ReadonlyMap<string, number>): number {
  let max = -1
  for (const value of order.values()) if (value > max) max = value
  return max
}