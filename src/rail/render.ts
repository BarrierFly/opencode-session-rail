import type { OptimizedBuffer, RGBA } from "@opentui/core"
import type { Glyphs, RailControl, RailInteraction, RailTick, ThumbGeometry } from "../types.js"
import { clampThumb } from "./projection.js"

export interface RailTheme {
  readonly background: RGBA
  readonly textBase: RGBA
  readonly textMuted: RGBA
  readonly textFaint: RGBA
  readonly actionPrimary: RGBA
  readonly scrollbar: RGBA
  /** Foreground of a hovered control's edge. */
  readonly glow: RGBA
  /** Halo painted just outside a hovered control. */
  readonly glowBackground: RGBA
  /** Drop shadow painted next to a pressed control. */
  readonly shadow: RGBA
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
  /** Pointer state for the hover glow and press shadow. */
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

  // Rows a control occupies; halos, shadows and arrows never overwrite them.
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
    const glyph = current ? view.glyphs.markerCurrent : view.glyphs.marker
    let color = current ? theme.actionPrimary : theme.textMuted
    let background = theme.background
    let attributes = current ? view.bold : 0
    if (isPressed) {
      color = theme.pressed
      background = theme.glowBackground
    } else if (isHovered) {
      color = theme.glow
      background = theme.glowBackground
      attributes = view.bold
    }
    buffer.setCell(offsetX, offsetY + tick.row, glyph, color, background, attributes)
  }

  if (thumb) {
    const control: RailControl = { kind: "thumb" }
    const isPressed = sameControl(pressed, control)
    const isHovered = !isPressed && sameControl(hover, control)
    const bottom = thumb.top + thumb.height
    for (let y = thumb.top; y < bottom; y++) {
      // The glow marks the bar's two ends; its body keeps the bar colour so a
      // tall thumb does not become a solid block of accent.
      const edge = thumb.height > 1 && (y === thumb.top || y === bottom - 1)
      let color = theme.scrollbar
      let background = theme.background
      let attributes = 0
      if (isPressed) {
        color = theme.pressed
      } else if (isHovered && edge) {
        color = theme.glow
        background = theme.glowBackground
        attributes = view.bold
      } else {
        const marker = rowMarkers.get(y)
        if (marker) {
          color = marker.current ? theme.actionPrimary : theme.textMuted
          attributes = marker.current ? view.bold : 0
        }
      }
      buffer.setCell(offsetX, offsetY + y, view.glyphs.thumb, color, background, attributes)
    }
  }

  if (hover && !sameControl(pressed, hover)) {
    for (const row of haloRows(hover, thumb, markerRows, height)) {
      if (occupied.has(row)) continue
      buffer.setCell(offsetX, offsetY + row, " ", theme.glowBackground, theme.glowBackground)
    }
  }

  if (pressed) {
    const row = shadowRow(pressed, thumb, markerRows, height)
    if (row !== undefined && !occupied.has(row)) {
      buffer.setCell(offsetX, offsetY + row, " ", theme.shadow, theme.shadow)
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

/** The faint rows just outside a hovered control's edges. */
function haloRows(
  control: RailControl,
  thumb: ThumbGeometry | undefined,
  markerRows: ReadonlyMap<string, number>,
  height: number,
): number[] {
  const rows: number[] = []
  if (control.kind === "thumb") {
    if (!thumb) return rows
    rows.push(thumb.top - 1, thumb.top + thumb.height)
  } else {
    const row = markerRows.get(control.id)
    if (row === undefined) return rows
    rows.push(row - 1, row + 1)
  }
  return rows.filter((row) => row >= 0 && row < height)
}

/** The row that carries a pressed control's drop shadow. */
function shadowRow(
  control: RailControl,
  thumb: ThumbGeometry | undefined,
  markerRows: ReadonlyMap<string, number>,
  height: number,
): number | undefined {
  if (control.kind === "thumb") {
    if (!thumb) return undefined
    const below = thumb.top + thumb.height
    return below < height ? below : thumb.top > 0 ? thumb.top - 1 : undefined
  }
  const row = markerRows.get(control.id)
  if (row === undefined) return undefined
  return row + 1 < height ? row + 1 : row > 0 ? row - 1 : undefined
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

/** Move a colour toward black, used for a pressed control's drop shadow. */
export function shadeColor(color: RGBA, amount: number): RGBA {
  const factory = rgbaFactory(color)
  if (!factory) return color
  return mixColor(color, factory.fromInts(0, 0, 0, 255), amount)
}

function rgbaFactory(color: RGBA): { fromInts: (r: number, g: number, b: number, a?: number) => RGBA } | undefined {
  const candidate = (color as unknown as { constructor?: unknown }).constructor
  if (!candidate || typeof (candidate as { fromInts?: unknown }).fromInts !== "function") return undefined
  return candidate as { fromInts: (r: number, g: number, b: number, a?: number) => RGBA }
}
