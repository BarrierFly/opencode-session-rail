import { describe, expect, test } from "bun:test"
import { resolveRailRect } from "../src/rail/geometry.ts"
import type { TranscriptRect } from "../src/types.ts"

function rect(overrides: Partial<TranscriptRect> = {}): TranscriptRect {
  return {
    screenX: 0,
    screenY: 0,
    width: 30,
    height: 10,
    paddingRight: 0,
    scrollBar: { visible: false, screenX: 29, width: 0 },
    ...overrides,
  }
}

describe("rail geometry", () => {
  test("covers the host scrollbar's own column when it is visible", () => {
    expect(
      resolveRailRect(
        rect({
          screenX: 10,
          width: 29,
          paddingRight: 1,
          scrollBar: { visible: true, screenX: 39, width: 1 },
        }),
        "gutter",
        1,
      ),
    ).toEqual({ x: 39, y: 0, width: 1, height: 10, mode: "gutter", fallback: false })
  })

  test("wider rails extend left over the empty padding column", () => {
    const result = resolveRailRect(
      rect({ screenX: 10, width: 29, paddingRight: 1, scrollBar: { visible: true, screenX: 39, width: 1 } }),
      "gutter",
      2,
    )
    expect(result.x).toBe(38)
    expect(result.width).toBe(2)
    expect(result.mode).toBe("gutter")
  })

  test("uses the empty padding column when the bar is hidden but padding remains", () => {
    const result = resolveRailRect(rect({ screenX: 5, width: 30, paddingRight: 1 }), "gutter", 1)
    expect(result).toEqual({ x: 34, y: 0, width: 1, height: 10, mode: "gutter", fallback: false })
  })

  test("falls back to overlay over the last text column when there is no gutter", () => {
    const result = resolveRailRect(rect({ screenX: 0, width: 40, paddingRight: 0 }), "gutter", 1)
    expect(result).toEqual({ x: 39, y: 0, width: 1, height: 10, mode: "overlay", fallback: true })
  })

  test("overlay ignores the bar and stays on the content edge", () => {
    const result = resolveRailRect(
      rect({ screenX: 10, width: 29, paddingRight: 1, scrollBar: { visible: true, screenX: 39, width: 1 } }),
      "overlay",
      1,
    )
    expect(result).toEqual({ x: 38, y: 0, width: 1, height: 10, mode: "overlay", fallback: false })
  })

  test("clamps a narrow viewport to its width", () => {
    const result = resolveRailRect(rect({ screenX: 5, width: 1, height: 5 }), "overlay", 3)
    expect(result.width).toBe(1)
    expect(result.x).toBe(5)
  })

  test("zero width or height hides the rail", () => {
    const zeroWidth = resolveRailRect(rect({ screenX: 7, width: 0, height: 3 }), "gutter", 1)
    expect(zeroWidth).toMatchObject({ x: 7, width: 0, height: 3 })
    const zeroHeight = resolveRailRect(rect({ height: 0 }), "gutter", 1)
    expect(zeroHeight.height).toBe(0)
    expect(zeroHeight.width).toBe(0)
  })

  test("never leaves the viewport's horizontal range", () => {
    const result = resolveRailRect(rect({ screenX: 3, width: 2, paddingRight: 9 }), "gutter", 1)
    expect(result.x).toBeGreaterThanOrEqual(3)
    expect(result.x + result.width).toBeLessThanOrEqual(5)
  })
})