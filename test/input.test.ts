import { describe, expect, test } from "bun:test"
import { controlAtRail, dragThumbTop, hitTestRail, thumbScrollTop, trackGrabOffset } from "../src/rail/input.ts"
import type { RailTick } from "../src/types.ts"

const ticks: RailTick[] = [
  { id: "a", row: 0, offscreen: "none" },
  { id: "b", row: 5, offscreen: "none" },
]

describe("rail input", () => {
  test("the thumb wins a press on rows it covers and keeps the marker for a click", () => {
    const hit = hitTestRail({
      row: 5,
      height: 10,
      ticks,
      thumb: { top: 4, height: 3 },
      showThumb: true,
    })
    expect(hit?.type).toBe("thumb")
    if (hit?.type !== "thumb") throw new Error("expected thumb")
    expect(hit.grabOffset).toBe(1)
    expect(hit.marker?.tick.id).toBe("b")
  })

  test("a marker outside the thumb stays a marker hit", () => {
    const hit = hitTestRail({
      row: 5,
      height: 10,
      ticks,
      thumb: { top: 0, height: 2 },
      showThumb: true,
    })
    expect(hit?.type).toBe("marker")
    if (hit?.type === "marker") expect(hit.tick.id).toBe("b")
  })

  test("empty rows are the track and out-of-range rows are ignored", () => {
    expect(hitTestRail({ row: 2, height: 10, ticks, thumb: { top: 0, height: 1 }, showThumb: true })).toEqual({
      type: "track",
      row: 2,
    })
    expect(hitTestRail({ row: -1, height: 10, ticks, thumb: { top: 0, height: 1 }, showThumb: true })).toBeUndefined()
    expect(hitTestRail({ row: 10, height: 10, ticks, thumb: { top: 0, height: 1 }, showThumb: true })).toBeUndefined()
  })

  test("an oversized or out-of-bounds thumb is clamped before hit testing", () => {
    const hit = hitTestRail({
      row: 9,
      height: 10,
      ticks: [],
      thumb: { top: 99, height: 99 },
      showThumb: true,
    })
    expect(hit).toEqual({ type: "thumb", grabOffset: 9 })
  })

  test("controlAtRail reports the hover target and nothing for the track", () => {
    const base = { height: 10, ticks, thumb: { top: 4, height: 3 }, showThumb: true }
    expect(controlAtRail({ ...base, row: 4 })).toEqual({ kind: "thumb" })
    expect(controlAtRail({ ...base, row: 8 })).toBeUndefined()
    const outside = { height: 10, ticks, thumb: { top: 0, height: 2 }, showThumb: true }
    expect(controlAtRail({ ...outside, row: 5 })).toEqual({ kind: "marker", id: "b" })
  })

  test("thumb dragging maps rows to scroll offsets and clamps", () => {
    const input = { height: 10, thumbHeight: 3, contentHeight: 1000, viewportHeight: 200 }
    expect(thumbScrollTop({ ...input, newTop: 0 })).toBe(0)
    expect(thumbScrollTop({ ...input, newTop: 7 })).toBe(800)
    expect(thumbScrollTop({ ...input, newTop: 99 })).toBe(800)
    expect(thumbScrollTop({ ...input, newTop: -5 })).toBe(0)
  })

  test("drag top respects the grab offset and rail bounds", () => {
    expect(dragThumbTop({ row: 6, grabOffset: 1, height: 10, thumbHeight: 3 })).toBe(5)
    expect(dragThumbTop({ row: 0, grabOffset: 2, height: 10, thumbHeight: 3 })).toBe(0)
    expect(dragThumbTop({ row: 99, grabOffset: 0, height: 10, thumbHeight: 3 })).toBe(7)
  })

  test("a track press continues as a drag from the jumped position", () => {
    // 1000 content rows in a 200-row viewport on a 10-row rail: a 2-row thumb.
    const base = { height: 10, contentHeight: 1000, viewportHeight: 200 }
    expect(trackGrabOffset({ ...base, row: 0 })).toBe(0)
    expect(trackGrabOffset({ ...base, row: 9 })).toBe(1)
    // The proportional jump can land the thumb top below the pressed row; the
    // negative offset keeps a following drag continuous instead of snapping.
    expect(trackGrabOffset({ ...base, row: 5 })).toBe(-1)
  })
})
