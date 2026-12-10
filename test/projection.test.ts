import { describe, expect, test } from "bun:test"
import { currentMarkerIndex, projectMarkers, projectThumb, rowToContentY } from "../src/rail/projection.ts"

describe("rail projection", () => {
  test("spreads markers from the first to the last row", () => {
    const ticks = projectMarkers({
      height: 10,
      contentHeight: 1000,
      markers: [
        { id: "a", contentY: 0 },
        { id: "b", contentY: 500 },
        { id: "c", contentY: 999 },
      ],
    })
    expect(ticks).toEqual([
      { id: "a", row: 0, offscreen: "none" },
      { id: "b", row: 5, offscreen: "none" },
      { id: "c", row: 9, offscreen: "none" },
    ])
  })

  test("clamps markers outside content and reports the overflow side", () => {
    const ticks = projectMarkers({
      height: 10,
      contentHeight: 1000,
      markers: [
        { id: "early", contentY: -20 },
        { id: "late", contentY: 1200 },
      ],
    })
    expect(ticks[0]).toEqual({ id: "early", row: 0, offscreen: "above" })
    expect(ticks[1]).toEqual({ id: "late", row: 9, offscreen: "below" })
  })

  test("degenerate geometry paints nothing", () => {
    expect(projectMarkers({ height: 0, contentHeight: 1000, markers: [] })).toEqual([])
    expect(projectMarkers({ height: 10, contentHeight: 0, markers: [{ id: "x", contentY: 0 }] })).toEqual([])
  })

  test("thumb fills the rail when content fits", () => {
    expect(projectThumb({ height: 10, contentHeight: 20, viewportHeight: 20, scrollTop: 0 })).toEqual({
      top: 0,
      height: 10,
    })
  })

  test("thumb is proportional and clamps at both ends", () => {
    const middle = projectThumb({ height: 10, contentHeight: 1000, viewportHeight: 250, scrollTop: 375 })
    expect(middle.height).toBe(3)
    expect(middle.top).toBe(Math.round((375 / 750) * 7))

    const end = projectThumb({ height: 10, contentHeight: 1000, viewportHeight: 250, scrollTop: 750 })
    expect(end.top + end.height).toBe(10)

    const overscroll = projectThumb({ height: 10, contentHeight: 1000, viewportHeight: 250, scrollTop: 99999 })
    expect(overscroll.top + overscroll.height).toBe(10)
  })

  test("click mapping round-trips within one rail row and clamps", () => {
    expect(rowToContentY({ height: 10, contentHeight: 1000, row: 0 })).toBe(0)
    expect(rowToContentY({ height: 10, contentHeight: 1000, row: 9 })).toBe(1000)
    expect(rowToContentY({ height: 10, contentHeight: 1000, row: -5 })).toBe(0)
    expect(rowToContentY({ height: 10, contentHeight: 1000, row: 50 })).toBe(1000)

    for (let row = 0; row < 10; row++) {
      const y = rowToContentY({ height: 10, contentHeight: 1000, row })
      const back = projectMarkers({ height: 10, contentHeight: 1000, markers: [{ id: "t", contentY: y }] })[0]!.row
      expect(Math.abs(back - row)).toBeLessThanOrEqual(1)
    }
  })

  test("the current marker is the last one at or above the viewport top", () => {
    const markers = [
      { contentY: 0 },
      { contentY: 200 },
      { contentY: 400 },
    ]
    expect(currentMarkerIndex({ markers, scrollTop: 0 })).toBe(0)
    expect(currentMarkerIndex({ markers, scrollTop: 198 })).toBe(0)
    expect(currentMarkerIndex({ markers, scrollTop: 199 })).toBe(1)
    expect(currentMarkerIndex({ markers, scrollTop: 200 })).toBe(1)
    expect(currentMarkerIndex({ markers, scrollTop: 401 })).toBe(2)
    expect(currentMarkerIndex({ markers: [], scrollTop: 10 })).toBe(-1)
  })
})