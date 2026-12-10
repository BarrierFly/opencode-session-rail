import type { OptimizedBuffer, RGBA } from "@opentui/core"
import type { Glyphs, RailTick, ThumbGeometry } from "../types.js"

export interface RailTheme {
  readonly background: RGBA
  readonly textBase: RGBA
  readonly textMuted: RGBA
  readonly textFaint: RGBA
  readonly actionPrimary: RGBA
  readonly scrollbar: RGBA
}

export interface RailView {
  readonly width: number
  readonly height: number
  readonly ticks: readonly RailTick[]
  readonly currentIndex: number
  readonly thumb: ThumbGeometry
  readonly showThumb: boolean
  readonly glyphs: Glyphs
  readonly theme: RailTheme
  /** `TextAttributes.BOLD` from the host's OpenTUI instance. */
  readonly bold: number
}

/**
 * Paint the whole rail. Every cell is written on every frame the node paints:
 * OpenTUI clears a buffered node's frame buffer before composing it, so leaving
 * a cell untouched would keep a stale glyph after the thumb or a marker moves —
 * and skipping the write entirely would blank the rail for that frame.
 */
export function drawRail(buffer: OptimizedBuffer, view: RailView, offsetX = 0, offsetY = 0): void {
  const { width, height, theme } = view
  if (width <= 0 || height <= 0) return

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      buffer.setCell(offsetX + x, offsetY + y, " ", theme.textBase, theme.background)
    }
  }

  if (view.showThumb) {
    const top = Math.max(0, Math.min(height - 1, view.thumb.top))
    const bottom = Math.min(height, top + Math.max(1, view.thumb.height))
    for (let y = top; y < bottom; y++) {
      for (let x = 0; x < width; x++) {
        buffer.setCell(offsetX + x, offsetY + y, view.glyphs.thumb, theme.scrollbar, theme.background)
      }
    }
  }

  let hasAbove = false
  let hasBelow = false
  for (const tick of view.ticks) {
    if (tick.offscreen === "above") hasAbove = true
    if (tick.offscreen === "below") hasBelow = true
  }

  for (let index = 0; index < view.ticks.length; index++) {
    const tick = view.ticks[index]!
    if (tick.row < 0 || tick.row >= height) continue
    const current = index === view.currentIndex
    const glyph = current ? view.glyphs.markerCurrent : view.glyphs.marker
    const color = current ? theme.actionPrimary : theme.textMuted
    const attributes = current ? view.bold : 0
    buffer.setCell(offsetX, offsetY + tick.row, glyph, color, theme.background, attributes)
  }

  // Overflow hints never hide a marker. On a one-column rail an occupied edge
  // row wins; wider rails put the arrow in the rightmost column.
  const arrowX = width > 1 ? width - 1 : 0
  if (hasAbove && !hasMarkerAt(view.ticks, 0)) {
    buffer.setCell(offsetX + arrowX, offsetY, view.glyphs.overflowUp, theme.textFaint, theme.background)
  }
  if (hasBelow && !hasMarkerAt(view.ticks, height - 1)) {
    buffer.setCell(offsetX + arrowX, offsetY + height - 1, view.glyphs.overflowDown, theme.textFaint, theme.background)
  }
}

function hasMarkerAt(ticks: readonly RailTick[], row: number): boolean {
  for (const tick of ticks) if (tick.row === row) return true
  return false
}