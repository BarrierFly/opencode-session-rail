import type { Marker, RailTick, ThumbGeometry } from "../types.js"

/**
 * Map content-space y values to rail rows.
 *
 * A rail is a vertical minimap: content row 0 -> rail row 0, the last content
 * row -> rail row height-1, regardless of the current scroll offset. Markers
 * outside the content are clamped, so stale geometry never paints outside the
 * rail.
 */
export function projectMarkers(input: {
  readonly height: number
  readonly contentHeight: number
  readonly markers: readonly Pick<Marker, "id" | "contentY">[]
}): RailTick[] {
  const { height, contentHeight, markers } = input
  if (!Number.isFinite(height) || height <= 0) return []
  if (!Number.isFinite(contentHeight) || contentHeight <= 0) return []
  const last = height - 1
  return markers.map((marker) => {
    // Clamp the input, not the rounded row: Math.round(-0.18) is -0, which is
    // not < 0 and would slip past a row-space check.
    const y = Math.min(contentHeight, Math.max(0, marker.contentY))
    const offscreen = marker.contentY < 0 ? "above" : marker.contentY > contentHeight ? "below" : "none"
    return { id: marker.id, row: Math.round((y / contentHeight) * last), offscreen }
  })
}

/**
 * The scrollbar thumb, in rail rows. A viewport at least as tall as the content
 * gets a full-height thumb.
 */
export function projectThumb(input: {
  readonly height: number
  readonly contentHeight: number
  readonly viewportHeight: number
  readonly scrollTop: number
}): ThumbGeometry {
  const railHeight = Math.max(1, Math.floor(input.height))
  const { contentHeight, viewportHeight, scrollTop } = input
  if (!Number.isFinite(contentHeight) || contentHeight <= 0) return { top: 0, height: railHeight }
  if (contentHeight <= viewportHeight) return { top: 0, height: railHeight }
  const thumbHeight = Math.max(1, Math.round((viewportHeight / contentHeight) * railHeight))
  const maxTop = Math.max(0, railHeight - thumbHeight)
  const maxScroll = Math.max(1, contentHeight - viewportHeight)
  const progress = Math.min(1, Math.max(0, scrollTop / maxScroll))
  return { top: Math.round(progress * maxTop), height: thumbHeight }
}

/**
 * Inverse of the marker projection: the content-space y a click on rail row
 * `row` should scroll to.
 */
export function rowToContentY(input: {
  readonly height: number
  readonly contentHeight: number
  readonly row: number
}): number {
  const last = Math.max(1, input.height - 1)
  const clamped = Math.min(last, Math.max(0, input.row))
  return Math.round((clamped / last) * input.contentHeight)
}

/**
 * The marker that represents "where the reader is": the last marker whose
 * content y is at or above the viewport top. Returns -1 when there is none.
 */
export function currentMarkerIndex(input: {
  readonly markers: readonly Pick<Marker, "contentY">[]
  readonly scrollTop: number
}): number {
  let found = -1
  for (let index = 0; index < input.markers.length; index++) {
    if (input.markers[index]!.contentY <= input.scrollTop + 1) found = index
    else break
  }
  return found
}