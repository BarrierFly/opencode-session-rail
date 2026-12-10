import { describe, expect, test } from "bun:test"
import { RGBA } from "@opentui/core"
import { drawRail, type RailTheme, type RailView } from "../src/rail/render.ts"

interface Cell {
  char: string
  fg: RGBA
  bg: RGBA
}

/** Minimal OptimizedBuffer stand-in that records the cells drawRail writes. */
function recorder(): { buffer: { setCell: (x: number, y: number, char: string, fg: RGBA, bg: RGBA) => void }; cells: Map<string, Cell> } {
  const cells = new Map<string, Cell>()
  return {
    cells,
    buffer: {
      setCell: (x, y, char, fg, bg) => {
        cells.set(`${x},${y}`, { char, fg, bg })
      },
    },
  }
}

const background = RGBA.fromInts(0, 0, 0, 255)
const muted = RGBA.fromInts(160, 160, 160, 255)
const accent = RGBA.fromInts(0, 255, 0, 255)
const scrollbar = RGBA.fromInts(200, 200, 200, 255)
const glow = RGBA.fromInts(0, 255, 255, 255)
const glowRing = RGBA.fromInts(0, 30, 30, 255)
const shadow = RGBA.fromInts(20, 20, 20, 255)
const pressed = RGBA.fromInts(120, 120, 120, 255)

function theme(): RailTheme {
  return {
    background,
    textBase: RGBA.fromInts(255, 255, 255, 255),
    textMuted: muted,
    textFaint: RGBA.fromInts(100, 100, 100, 255),
    actionPrimary: accent,
    scrollbar,
    glow,
    glowRing,
    shadow,
    pressed,
  }
}

function view(overrides: Partial<RailView> = {}): RailView {
  return {
    width: 1,
    height: 8,
    ticks: [
      { id: "a", row: 0, offscreen: "none" },
      { id: "b", row: 6, offscreen: "none" },
    ],
    currentIndex: 0,
    thumb: { top: 2, height: 2 },
    showThumb: true,
    glyphs: { marker: "•", markerCurrent: "▎", thumb: "█", overflowUp: "▴", overflowDown: "▾" },
    theme: theme(),
    bold: 1,
    ...overrides,
  }
}

function paint(input: RailView): Map<string, Cell> {
  const { buffer, cells } = recorder()
  drawRail(buffer as never, input)
  return cells
}

function cell(cells: Map<string, Cell>, row: number): Cell {
  const value = cells.get(`0,${row}`)
  if (!value) throw new Error(`no cell at row ${row}`)
  return value
}

describe("rail rendering", () => {
  test("the thumb is painted across its full extent, above the markers", () => {
    const cells = paint(view())
    for (const row of [2, 3]) {
      expect(cell(cells, row).char).toBe("█")
    }
    // Markers outside the thumb keep their own glyphs.
    expect(cell(cells, 0).char).toBe("▎")
    expect(cell(cells, 6).char).toBe("•")
  })

  test("a thumb that reaches the bottom is clamped instead of clipped", () => {
    const cells = paint(view({ thumb: { top: 7, height: 5 }, ticks: [] }))
    // Rows 7 and below: the clamped thumb covers the last row.
    expect(cell(cells, 7).char).toBe("█")
    expect(cells.has("0,8")).toBe(false)
  })

  test("hovering the thumb lights its end cells and rings the row just outside", () => {
    const cells = paint(view({ interaction: { hover: { kind: "thumb" } } }))
    expect(cell(cells, 2).fg).toEqual(glow)
    expect(cell(cells, 3).fg).toEqual(glow)
    // The control keeps its own glyph; only the glyph colour changes.
    expect(cell(cells, 2).char).toBe("█")
    expect(cell(cells, 2).bg).toEqual(background)
    // The row just below the thumb (row 4) carries the thin ring tint.
    expect(cell(cells, 4).bg).toEqual(glowRing)
    expect(cell(cells, 4).char).toBe(" ")
  })

  test("hovering a marker lights that row and rings only its neighbours", () => {
    const cells = paint(view({ interaction: { hover: { kind: "marker", id: "b" } } }))
    expect(cell(cells, 6).fg).toEqual(glow)
    expect(cell(cells, 6).char).toBe("•")
    expect(cell(cells, 6).bg).toEqual(background)
    expect(cell(cells, 5).bg).toEqual(glowRing)
    expect(cell(cells, 7).bg).toEqual(glowRing)
  })

  test("pressing a control darkens it and drops a shadow below it", () => {
    const cells = paint(view({ interaction: { pressed: { kind: "thumb" } } }))
    expect(cell(cells, 2).fg).toEqual(pressed)
    expect(cell(cells, 3).fg).toEqual(pressed)
    expect(cell(cells, 4).bg).toEqual(shadow)
    expect(cell(cells, 4).char).toBe(" ")
  })

  test("a pressed marker carries its own shadow", () => {
    const cells = paint(view({ interaction: { pressed: { kind: "marker", id: "b" } } }))
    expect(cell(cells, 6).fg).toEqual(pressed)
    expect(cell(cells, 7).bg).toEqual(shadow)
  })
})
