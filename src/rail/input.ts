import type { RailControl, RailTick, ThumbGeometry } from "../types.js"
import { clampThumb, projectThumb, rowToContentY } from "./projection.js"

export type RailHit =
  | {
      readonly type: "thumb"
      readonly grabOffset: number
      /** A marker on the same row, jumped to when the press does not become a drag. */
      readonly marker?: { readonly index: number; readonly tick: RailTick }
    }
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
 * Map a rail row to what the user pressed.
 *
 * The thumb is painted above the markers and owns every row it covers, so it is
 * always complete and can be dragged from any of its rows. Markers outside the
 * thumb stay clickable. Overlapping markers resolve to the first one in
 * transcript order.
 */
export function hitTestRail(input: RailHitInput): RailHit | undefined {
  const row = Math.floor(input.row)
  if (!Number.isFinite(row) || row < 0 || row >= input.height) return undefined

  const marker = markerAt(input.ticks, row)

  if (input.showThumb) {
    const thumb = clampThumb(input.thumb, input.height)
    if (row >= thumb.top && row < thumb.top + thumb.height) {
      return { type: "thumb", grabOffset: row - thumb.top, ...(marker === undefined ? {} : { marker }) }
    }
  }

  if (marker) return { type: "marker", index: marker.index, tick: marker.tick }
  return { type: "track", row }
}

/** The control under a rail row, for hover and press visuals. Track rows have none. */
export function controlAtRail(input: RailHitInput): RailControl | undefined {
  const hit = hitTestRail(input)
  if (!hit || hit.type === "track") return undefined
  if (hit.type === "thumb") return { kind: "thumb" }
  return { kind: "marker", id: hit.tick.id }
}

function markerAt(ticks: readonly RailTick[], row: number): { index: number; tick: RailTick } | undefined {
  for (let index = 0; index < ticks.length; index++) {
    const tick = ticks[index]!
    if (tick.row === row) return { index, tick }
  }
  return undefined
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
  const height = Math.max(1, Math.floor(input.height))
  const thumbHeight = Math.max(1, Math.min(height, Math.floor(input.thumbHeight)))
  const maxTop = Math.max(0, height - thumbHeight)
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
  const height = Math.max(1, Math.floor(input.height))
  const thumbHeight = Math.max(1, Math.min(height, Math.floor(input.thumbHeight)))
  const maxTop = Math.max(0, height - thumbHeight)
  return Math.min(maxTop, Math.max(0, Math.floor(input.row) - input.grabOffset))
}

/**
 * The grab offset that lets a track press continue as a drag without the thumb
 * jumping a second time. The press scrolls to the row's proportional content
 * position; this computes where the thumb then sits and how far inside it the
 * pointer is.
 */
export function trackGrabOffset(input: {
  readonly row: number
  readonly height: number
  readonly contentHeight: number
  readonly viewportHeight: number
}): number {
  const thumb = projectThumb({
    height: input.height,
    contentHeight: input.contentHeight,
    viewportHeight: input.viewportHeight,
    scrollTop: rowToContentY(input),
  })
  const row = Math.min(Math.max(0, Math.floor(input.row)), Math.max(0, Math.floor(input.height) - 1))
  // A negative offset is valid: the proportional jump can land the thumb top
  // below the pressed row. Keeping the sign makes a following drag continuous
  // instead of snapping the thumb to the pointer.
  return Math.min(thumb.height - 1, row - thumb.top)
}
