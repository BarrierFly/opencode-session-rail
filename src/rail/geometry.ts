import type { Placement, TranscriptRect } from "../types.js"

export interface RailRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  readonly mode: "gutter" | "overlay"
  /** True when `gutter` was requested but the host has no gutter to cover. */
  readonly fallback: boolean
}

/**
 * Where the rail sits in screen cells.
 *
 * OpenTUI 0.8.4 sizes `ScrollBoxViewport.width` *without* the vertical bar's
 * column: with a 30-cell box and a visible bar, `viewport.width` is 29 and the
 * bar starts at 29. The host's `viewport.paddingRight` is an inset inside that
 * content box, not the bar's column. So a gutter rail must align to the bar's
 * own screen rect rather than subtracting `paddingRight` from the viewport.
 *
 * When the bar is hidden, `paddingRight` still leaves an empty column we can
 * use. When neither exists, `overlay` is the only option and may cover the last
 * text column; that is reported as `fallback`.
 */
export function resolveRailRect(rect: TranscriptRect, placement: Placement, requestedWidth: number): RailRect {
  const height = Math.max(0, Math.floor(rect.height))
  const contentRight = rect.screenX + Math.max(0, rect.width)
  const barRight = rect.scrollBar.visible ? rect.scrollBar.screenX + Math.max(0, rect.scrollBar.width) : contentRight
  const right = Math.max(contentRight, barRight)
  const available = right - rect.screenX
  const requested = Number.isFinite(requestedWidth)
    ? Math.max(1, Math.min(4, Math.floor(requestedWidth)))
    : 1
  const width = available > 0 ? Math.min(requested, available) : 0

  if (height === 0 || width === 0) {
    return { x: rect.screenX, y: rect.screenY, width: 0, height, mode: placement, fallback: false }
  }

  const overlayX = clamp(rect.screenX, contentRight - width, right - width)

  if (placement === "overlay") {
    return { x: overlayX, y: rect.screenY, width, height, mode: "overlay", fallback: false }
  }

  if (rect.scrollBar.visible) {
    return {
      x: clamp(rect.screenX, barRight - width, right - width),
      y: rect.screenY,
      width,
      height,
      mode: "gutter",
      fallback: false,
    }
  }

  if (rect.paddingRight >= width) {
    return {
      x: clamp(rect.screenX, contentRight - width, right - width),
      y: rect.screenY,
      width,
      height,
      mode: "gutter",
      fallback: false,
    }
  }

  return { x: overlayX, y: rect.screenY, width, height, mode: "overlay", fallback: true }
}

function clamp(min: number, value: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}