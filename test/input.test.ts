import { describe, expect, test } from "bun:test"
import { dragThumbTop, hitTestRail, thumbScrollTop } from "../src/rail/input.ts"
import type { RailTick } from "../src/types.ts"

const ticks: RailTick[] = [
  { id: "a", row: 0, offscreen: "none" },
  { id: "b", row: 5, offscreen: "none" },
]

describe("rail input", () => {
  test("a marker wins over the thumb so visible prompts stay clickable", () => {
    const hit = hitTestRail({
      row: 5,
      height: 10,
      ticks,
      thumb: { top: 4, height: 3 },
      showThumb: true,
    })
    expect(hit?.type).toBe("marker")
    if (hit?.type === "marker") expect(hit.tick.id).toBe("b")
  })

  test("the thumb is reachable on rows without a marker", () => {
    const hit = hitTestRail({
      row: 4,
      height: 10,
      ticks,
      thumb: { top: 4, height: 3 },
      showThumb: true,
    })
    expect(hit).toEqual({ type: "thumb", grabOffset: 0 })
  })

  test("empty rows are the track and out-of-range rows are ignored", () => {
    expect(hitTestRail({ row: 2, height: 10, ticks, thumb: { top: 0, height: 1 }, showThumb: true })).toEqual({
      type: "track",
      row: 2,
    })
    expect(hitTestRail({ row: -1, height: 10, ticks, thumb: { top: 0, height: 1 }, showThumb: true })).toBeUndefined()
    expect(hitTestRail({ row: 10, height: 10, ticks, thumb: { top: 0, height: 1 }, showThumb: true })).toBeUndefined()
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
})