import type { RailTick, ThumbGeometry } from "../types.js"

export type RailHit =
  | { readonly type: "thumb"; readonly grabOffset: number }
  | { readonly type: "marker"; readonly index: number; readonly tick: RailTick }
  | { readonly type: "track"; readonly row: number }

export interface RailHitInput {
  readonly row: number
  readonly height: number
  readonly ticks: readonly RailTick[]
  readonly thumb: ThumbGeometry
  readonly showThumb: boolean
}

/**
 * Map a rail row to what the user pressed. Markers win over the thumb where
 * they overlap: a prompt inside the visible range must stay clickable. The
 * thumb can still be grabbed on any other row it covers. Overlapping markers
 * resolve to the first one in transcript order.
 */
export function hitTestRail(input: RailHitInput): RailHit | undefined {
  const row = Math.floor(input.row)
  if (!Number.isFinite(row) || row < 0 || row >= input.height) return undefined

  for (let index = 0; index < input.ticks.length; index++) {
    const tick = input.ticks[index]!
    if (tick.row === row) return { type: "marker", index, tick }
  }

  if (input.showThumb && row >= input.thumb.top && row < input.thumb.top + input.thumb.height) {
    return { type: "thumb", grabOffset: row - input.thumb.top }
  }

  return { type: "track", row }
}

/**
 * The scroll offset that puts the thumb's top at `newTop` rail rows.
 * `maxTop` is `height - thumbHeight`; the caller clamps the pointer row first.
 */
export function thumbScrollTop(input: {
  readonly newTop: number
  readonly height: number
  readonly thumbHeight: number
  readonly contentHeight: number
  readonly viewportHeight: number
}): number {
  const maxTop = Math.max(0, input.height - input.thumbHeight)
  const progress = maxTop === 0 ? 0 : Math.min(1, Math.max(0, input.newTop / maxTop))
  const maxScroll = Math.max(0, input.contentHeight - input.viewportHeight)
  return Math.round(progress * maxScroll)
}

/** The rail row a pointer at `row` should move the thumb to while dragging. */
export function dragThumbTop(input: {
  readonly row: number
  readonly grabOffset: number
  readonly height: number
  readonly thumbHeight: number
}): number {
  const maxTop = Math.max(0, input.height - input.thumbHeight)
  return Math.min(maxTop, Math.max(0, Math.floor(input.row) - input.grabOffset))
}