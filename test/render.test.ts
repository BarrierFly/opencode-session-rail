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
const markerMuted = RGBA.fromInts(110, 110, 110, 255)
const accent = RGBA.fromInts(0, 255, 0, 255)
const scrollbar = RGBA.fromInts(200, 200, 200, 255)
const glow = RGBA.fromInts(0, 255, 255, 255)
const thumbGlow = RGBA.fromInts(140, 255, 255, 255)
const pressed = RGBA.fromInts(120, 120, 120, 255)

function theme(): RailTheme {
  return {
    background,
    textBase: RGBA.fromInts(255, 255, 255, 255),
    textMuted: muted,
    markerMuted,
    textFaint: RGBA.fromInts(100, 100, 100, 255),
    actionPrimary: accent,
    scrollbar,
    glow,
    thumbGlow,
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

  test("hovering the thumb brightens the whole bar", () => {
    const cells = paint(view({ interaction: { hover: { kind: "thumb" } } }))
    expect(cell(cells, 2).fg).toEqual(thumbGlow)
    expect(cell(cells, 3).fg).toEqual(thumbGlow)
    // The control keeps its own glyph and background; only the glyph changes.
    expect(cell(cells, 2).char).toBe("█")
    expect(cell(cells, 2).bg).toEqual(background)
    // Nothing outside the control is painted: the row below stays background.
    expect(cell(cells, 4).bg).toEqual(background)
    expect(cell(cells, 4).char).toBe(" ")
  })

  test("hovering a marker thickens it into a full bar across the rail", () => {
    const cells = paint(view({ interaction: { hover: { kind: "marker", id: "b" } } }))
    expect(cell(cells, 6).fg).toEqual(glow)
    expect(cell(cells, 6).char).toBe("█")
    // Only the marker's own row changes; its neighbours stay background.
    expect(cell(cells, 5).bg).toEqual(background)
    expect(cell(cells, 7).bg).toEqual(background)
  })

  test("hovering a wide marker fills every rail column", () => {
    const cells = paint(view({ width: 3, interaction: { hover: { kind: "marker", id: "b" } } }))
    for (let x = 0; x < 3; x++) {
      expect(cells.get(`${x},6`)?.char).toBe("█")
      expect(cells.get(`${x},6`)?.fg).toEqual(glow)
    }
  })

  test("the thin current marker thickens on hover too", () => {
    const cells = paint(view({ interaction: { hover: { kind: "marker", id: "a" } } }))
    // Row 0 is the current marker, drawn with the thin "▎" glyph at rest.
    expect(cell(cells, 0).char).toBe("█")
    expect(cell(cells, 0).fg).toEqual(glow)
  })

  test("resting markers use the dim marker colour so the glow stands out", () => {
    const cells = paint(view())
    expect(cell(cells, 6).char).toBe("•")
    expect(cell(cells, 6).fg).toEqual(markerMuted)
    expect(cell(cells, 0).char).toBe("▎")
    expect(cell(cells, 0).fg).toEqual(accent)
  })

  test("pressing a control darkens only that control", () => {
    const cells = paint(view({ interaction: { pressed: { kind: "thumb" } } }))
    expect(cell(cells, 2).fg).toEqual(pressed)
    expect(cell(cells, 3).fg).toEqual(pressed)
    expect(cell(cells, 4).bg).toEqual(background)
    expect(cell(cells, 4).char).toBe(" ")
  })

  test("a pressed marker thickens and darkens only that marker", () => {
    const cells = paint(view({ interaction: { pressed: { kind: "marker", id: "b" } } }))
    expect(cell(cells, 6).fg).toEqual(pressed)
    expect(cell(cells, 6).char).toBe("█")
    expect(cell(cells, 7).bg).toEqual(background)
  })
})
