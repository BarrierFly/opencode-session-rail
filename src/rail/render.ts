import type { OptimizedBuffer, RGBA } from "@opentui/core"
import type { Glyphs, RailControl, RailInteraction, RailTick, ThumbGeometry } from "../types.js"
import { clampThumb } from "./projection.js"

/**
 * Glyph used when a marker thickens on hover/press. A full block reads as a bar
 * in any cell width and matches the thumb, so the thickened marker never looks
 * like a different kind of control.
 */
const THICK_MARKER = "█"

export interface RailTheme {
  readonly background: RGBA
  readonly textBase: RGBA
  readonly textMuted: RGBA
  /** Dimmer colour for inactive markers, so a hovered marker's glow stands out. */
  readonly markerMuted: RGBA
  readonly textFaint: RGBA
  readonly actionPrimary: RGBA
  readonly scrollbar: RGBA
  /** Foreground of a hovered marker. */
  readonly glow: RGBA
  /** Foreground of the whole thumb while hovered. */
  readonly thumbGlow: RGBA
  /** Foreground of a pressed control. */
  readonly pressed: RGBA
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
  /** Pointer state for the hover glow and press colour. */
  readonly interaction?: RailInteraction
}

/**
 * Paint the whole rail. Every cell is written on every frame the node paints:
 * OpenTUI clears a buffered node's frame buffer before composing it, so leaving
 * a cell untouched would keep a stale glyph after the thumb or a marker moves —
 * and skipping the write entirely would blank the rail for that frame.
 *
 * The thumb is clamped to the rail and painted above the markers, so it is a
 * complete bar wherever it sits and can be grabbed on every row it covers.
 * Markers that fall inside it stay visible as colour notches in the bar, using
 * the thumb glyph so the bar never has holes.
 *
 * Hover and press never paint outside the control: only the control's own glyph
 * changes colour. Markers use a deliberately dim colour so the hover glow is
 * easy to notice on a one-cell rail.
 */
export function drawRail(buffer: OptimizedBuffer, view: RailView, offsetX = 0, offsetY = 0): void {
  const { width, height, theme } = view
  if (width <= 0 || height <= 0) return

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      buffer.setCell(offsetX + x, offsetY + y, " ", theme.textBase, theme.background)
    }
  }

  const thumb = view.showThumb ? clampThumb(view.thumb, height) : undefined
  const hover = view.interaction?.hover
  const pressed = view.interaction?.pressed

  // Precompute both indexes once: a rail can carry hundreds of markers and the
  // thumb loop would otherwise scan them per row.
  const markerRows = new Map<string, number>()
  const rowMarkers = new Map<number, { readonly id: string; readonly current: boolean }>()
  for (let index = 0; index < view.ticks.length; index++) {
    const tick = view.ticks[index]!
    if (tick.row < 0 || tick.row >= height) continue
    markerRows.set(tick.id, tick.row)
    // Later ticks paint on top, so the last one on a row is the visible marker.
    rowMarkers.set(tick.row, { id: tick.id, current: index === view.currentIndex })
  }

  // Rows a control occupies; arrows never overwrite them.
  const occupied = new Set<number>()
  if (thumb) {
    for (let y = thumb.top; y < thumb.top + thumb.height; y++) occupied.add(y)
  }

  for (let index = 0; index < view.ticks.length; index++) {
    const tick = view.ticks[index]!
    if (tick.row < 0 || tick.row >= height) continue
    // Inside the thumb the marker is a colour notch painted by the thumb pass.
    if (thumb && tick.row >= thumb.top && tick.row < thumb.top + thumb.height) continue
    occupied.add(tick.row)
    const current = index === view.currentIndex
    const control: RailControl = { kind: "marker", id: tick.id }
    const isPressed = sameControl(pressed, control)
    const isHovered = !isPressed && sameControl(hover, control)
    if (isPressed || isHovered) {
      // Thicken the marker to a bar that spans the rail's full width. On a
      // one-column rail that is a solid cell; on a wider rail it fills every
      // column. This is the visible extent of the marker's hit area, which has
      // always been the whole rail row.
      const color = isPressed ? theme.pressed : theme.glow
      for (let x = 0; x < width; x++) {
        buffer.setCell(offsetX + x, offsetY + tick.row, THICK_MARKER, color, theme.background, view.bold)
      }
      continue
    }
    const glyph = current ? view.glyphs.markerCurrent : view.glyphs.marker
    const color = current ? theme.actionPrimary : theme.markerMuted
    buffer.setCell(offsetX, offsetY + tick.row, glyph, color, theme.background, current ? view.bold : 0)
  }

  if (thumb) {
    const control: RailControl = { kind: "thumb" }
    const isPressed = sameControl(pressed, control)
    const isHovered = !isPressed && sameControl(hover, control)
    const bottom = thumb.top + thumb.height
    for (let y = thumb.top; y < bottom; y++) {
      // Hover brightens the whole bar, not just its ends, so a short thumb reads
      // as one lit control.
      let color = isHovered ? theme.thumbGlow : theme.scrollbar
      let attributes = isHovered ? view.bold : 0
      if (isPressed) {
        color = theme.pressed
        attributes = 0
      } else if (!isHovered) {
        const marker = rowMarkers.get(y)
        if (marker) {
          color = marker.current ? theme.actionPrimary : theme.markerMuted
          attributes = marker.current ? view.bold : 0
        }
      }
      buffer.setCell(offsetX, offsetY + y, view.glyphs.thumb, color, theme.background, attributes)
    }
  }

  // Overflow hints never hide a control. On a one-column rail an occupied edge
  // row wins; wider rails put the arrow in the rightmost column.
  const arrowX = width > 1 ? width - 1 : 0
  if (hasOffscreen(view.ticks, "above") && !occupied.has(0)) {
    buffer.setCell(offsetX + arrowX, offsetY, view.glyphs.overflowUp, theme.textFaint, theme.background)
  }
  if (hasOffscreen(view.ticks, "below") && !occupied.has(height - 1)) {
    buffer.setCell(offsetX + arrowX, offsetY + height - 1, view.glyphs.overflowDown, theme.textFaint, theme.background)
  }
}

function sameControl(left: RailControl | undefined, right: RailControl): boolean {
  if (!left || left.kind !== right.kind) return false
  if (left.kind === "thumb" || right.kind === "thumb") return left.kind === right.kind
  return left.id === right.id
}

function hasOffscreen(ticks: readonly RailTick[], side: "above" | "below"): boolean {
  for (const tick of ticks) if (tick.offscreen === side) return true
  return false
}

/**
 * Mix two colours through their 8-bit channels. The plugin only receives
 * `RGBA` instances from the host theme, so the existing instance's constructor
 * supplies the factory instead of importing `RGBA` from `@opentui/core`.
 */
export function mixColor(left: RGBA, right: RGBA, amount: number): RGBA {
  const t = Math.max(0, Math.min(1, amount))
  const [lr, lg, lb, la] = left.toInts()
  const [rr, rg, rb, ra] = right.toInts()
  const factory = rgbaFactory(left)
  if (!factory) return left
  return factory.fromInts(
    Math.round(lr + (rr - lr) * t),
    Math.round(lg + (rg - lg) * t),
    Math.round(lb + (rb - lb) * t),
    Math.round(la + (ra - la) * t),
  )
}

function rgbaFactory(color: RGBA): { fromInts: (r: number, g: number, b: number, a?: number) => RGBA } | undefined {
  const candidate = (color as unknown as { constructor?: unknown }).constructor
  if (!candidate || typeof (candidate as { fromInts?: unknown }).fromInts !== "function") return undefined
  return candidate as { fromInts: (r: number, g: number, b: number, a?: number) => RGBA }
}
