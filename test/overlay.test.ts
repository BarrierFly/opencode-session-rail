import { afterEach, describe, expect, test } from "bun:test"
import * as core from "@opentui/core"
import { BoxRenderable, RGBA, ScrollBoxRenderable } from "@opentui/core"
import { createTestRenderer, type TestRendererSetup } from "@opentui/core/testing"
import { TranscriptHost } from "../src/host/transcript.ts"
import { resolveRailRect } from "../src/rail/geometry.ts"
import { RailOverlay, type OverlayHandlers } from "../src/rail/overlay.ts"
import type { RailView } from "../src/rail/render.ts"

const bg = RGBA.fromInts(0, 0, 0, 255)
const fg = RGBA.fromInts(255, 255, 255, 255)
const accent = RGBA.fromInts(0, 255, 0, 255)

function theme(): RailView["theme"] {
  return {
    background: bg,
    textBase: fg,
    textMuted: RGBA.fromInts(160, 160, 160, 255),
    markerMuted: RGBA.fromInts(110, 110, 110, 255),
    textFaint: RGBA.fromInts(100, 100, 100, 255),
    actionPrimary: accent,
    scrollbar: RGBA.fromInts(200, 200, 200, 255),
    glow: RGBA.fromInts(0, 255, 255, 255),
    thumbGlow: RGBA.fromInts(140, 255, 255, 255),
    pressed: RGBA.fromInts(120, 120, 120, 255),
  }
}

function view(): RailView {
  return {
    width: 1,
    height: 8,
    ticks: [
      { id: "a", row: 2, offscreen: "none" },
      { id: "b", row: 5, offscreen: "none" },
    ],
    currentIndex: 0,
    thumb: { top: 0, height: 2 },
    showThumb: true,
    glyphs: {
      marker: "•",
      markerCurrent: "▎",
      thumb: "█",
      overflowUp: "▴",
      overflowDown: "▾",
    },
    theme: theme(),
    bold: core.TextAttributes.BOLD,
  }
}

const setups: TestRendererSetup[] = []

afterEach(async () => {
  while (setups.length > 0) await setups.pop()!.dispose()
})

function backgroundColorAt(frame: ReturnType<TestRendererSetup["captureSpans"]>, x: number, y: number): number[] {
  let offset = 0
  for (const span of frame.lines[y]!.spans) {
    const end = offset + span.text.length
    if (x < end) return [Math.round(span.bg.r * 255), Math.round(span.bg.g * 255), Math.round(span.bg.b * 255)]
    offset = end
  }
  throw new Error(`no cell at ${x},${y}`)
}

async function setup(): Promise<{ t: TestRendererSetup; scroll: ScrollBoxRenderable; handlers: OverlayHandlers; rows: number[] }> {
  const t = await createTestRenderer({ width: 40, height: 10 })
  setups.push(t)
  const scroll = new ScrollBoxRenderable(t.renderer, {
    id: "transcript",
    position: "absolute",
    left: 0,
    top: 0,
    width: 30,
    height: 8,
    stickyStart: "bottom",
    viewportOptions: { paddingRight: 1 },
    verticalScrollbarOptions: { visible: true },
    backgroundColor: bg,
  })
  t.renderer.root.add(scroll)
  for (let index = 0; index < 40; index++) {
    const row = new BoxRenderable(t.renderer, {
      id: index % 2 === 0 ? `msg_${index}` : `session-part:msg_${index}:prt_${index}`,
      height: 1,
      width: 29,
      backgroundColor: bg,
    })
    scroll.add(row)
  }
  await t.renderOnce()

  const handlers: OverlayHandlers = {
    onPress: () => {},
    onDrag: () => {},
    onRelease: () => {},
    onScroll: () => {},
    onHover: () => {},
  }
  return { t, scroll, handlers, rows: [] as number[] }
}

describe("rail overlay", () => {
  test("paints over the host scrollbar column and hit-tests locally", async () => {
    const { t, scroll, handlers } = await setup()
    const host = new TranscriptHost(scroll)
    const rect = host.rect()!
    const geometry = resolveRailRect(rect, "gutter", 1)
    expect(geometry).toMatchObject({ x: 29, mode: "gutter" })

    const pressed: number[] = []
    const scrolled: number[] = []
    const overlay = new RailOverlay(t.renderer, core as never, {
      ...handlers,
      onPress: (row) => pressed.push(row),
      onScroll: (delta) => scrolled.push(delta),
    })
    overlay.mount()
    overlay.update(view(), { x: geometry.x, y: geometry.y, width: geometry.width, height: geometry.height }, true)
    await t.renderOnce()

    const frame = t.captureCharFrame().split("\n")
    expect(frame[0]![29]).toBe("█")
    expect(frame[2]![29]).toBe("▎")
    expect(frame[5]![29]).toBe("•")

    await t.mockMouse.click(29, 2)
    expect(pressed).toEqual([2])

    await t.mockMouse.scroll(29, 3, "down")
    expect(scrolled).toEqual([1])

    overlay.destroy()
  })

  test("starts and follows a thumb drag", async () => {
    const { t, scroll } = await setup()
    const rect = new TranscriptHost(scroll).rect()!
    const geometry = resolveRailRect(rect, "gutter", 1)
    const drags: number[] = []
    const releases: number[] = []
    const overlay = new RailOverlay(t.renderer, core as never, {
      onPress: () => {},
      onDrag: (row) => drags.push(row),
      onRelease: () => releases.push(1),
      onScroll: () => {},
      onHover: () => {},
    })
    overlay.mount()
    overlay.update(view(), { x: geometry.x, y: geometry.y, width: geometry.width, height: geometry.height }, true)
    await t.renderOnce()

    await t.mockMouse.pressDown(29, 1)
    await t.mockMouse.emitMouseEvent("drag", 29, 6)
    await t.mockMouse.release(29, 6)
    await t.renderOnce()

    expect(drags).toEqual([6])
    expect(releases).toHaveLength(1)
    overlay.destroy()
  })

  test("keeps every rail cell painted across frames without an update", async () => {
    const { t, scroll, handlers } = await setup()
    const rect = new TranscriptHost(scroll).rect()!
    const geometry = resolveRailRect(rect, "gutter", 1)
    const overlay = new RailOverlay(t.renderer, core as never, handlers)
    overlay.mount()
    overlay.update(view(), { x: geometry.x, y: geometry.y, width: geometry.width, height: geometry.height }, true)
    await t.renderOnce()

    const column = () => t.captureCharFrame().split("\n").map((line) => line[geometry.x] ?? "?")
    const expected = ["█", "█", "▎", " ", " ", "•", " ", " "]
    expect(column().slice(0, 8)).toEqual(expected)

    // OpenTUI repaints frames on its own (cursor blink, animations, host
    // layout). The rail must survive those frames even when the controller has
    // not synced, otherwise it blinks at the host's frame rate.
    for (let frame = 0; frame < 3; frame++) {
      await t.renderOnce()
      expect(column().slice(0, 8)).toEqual(expected)
    }

    overlay.destroy()
  })

  test("a hidden overlay ignores input", async () => {
    const { t, scroll } = await setup()
    const rect = new TranscriptHost(scroll).rect()!
    const geometry = resolveRailRect(rect, "gutter", 1)
    let pressed = 0
    const overlay = new RailOverlay(t.renderer, core as never, {
      onPress: () => pressed++,
      onDrag: () => {},
      onRelease: () => {},
      onScroll: () => {},
      onHover: () => {},
    })
    overlay.mount()
    overlay.update(view(), { x: geometry.x, y: geometry.y, width: geometry.width, height: geometry.height }, true)
    await t.renderOnce()
    overlay.hide()
    await t.renderOnce()
    await t.mockMouse.click(29, 2)
    expect(pressed).toBe(0)
    overlay.destroy()
  })

  test("tracks hover in and out of the rail", async () => {
    const { t, scroll } = await setup()
    const rect = new TranscriptHost(scroll).rect()!
    const geometry = resolveRailRect(rect, "gutter", 1)
    const hovered: Array<number | undefined> = []
    const overlay = new RailOverlay(t.renderer, core as never, {
      onPress: () => {},
      onDrag: () => {},
      onRelease: () => {},
      onScroll: () => {},
      onHover: (row) => hovered.push(row),
    })
    overlay.mount()
    overlay.update(view(), { x: geometry.x, y: geometry.y, width: geometry.width, height: geometry.height }, true)
    await t.renderOnce()

    await t.mockMouse.moveTo(29, 3)
    await t.renderOnce()
    expect(hovered).toContain(3)

    await t.mockMouse.moveTo(5, 3)
    await t.renderOnce()
    expect(hovered[hovered.length - 1]).toBeUndefined()
    overlay.destroy()
  })

  test("a track press keeps the button for a drag", async () => {
    const { t, scroll } = await setup()
    const rect = new TranscriptHost(scroll).rect()!
    const geometry = resolveRailRect(rect, "gutter", 1)
    const presses: number[] = []
    const drags: number[] = []
    const overlay = new RailOverlay(t.renderer, core as never, {
      onPress: (row) => presses.push(row),
      onDrag: (row) => drags.push(row),
      onRelease: () => {},
      onScroll: () => {},
      onHover: () => {},
    })
    overlay.mount()
    // A short thumb leaves rows 2..7 as track.
    overlay.update(
      { ...view(), thumb: { top: 0, height: 2 } },
      { x: geometry.x, y: geometry.y, width: geometry.width, height: geometry.height },
      true,
    )
    await t.renderOnce()

    await t.mockMouse.pressDown(29, 5)
    await t.mockMouse.emitMouseEvent("drag", 29, 7)
    await t.mockMouse.release(29, 7)
    await t.renderOnce()

    expect(presses).toEqual([5])
    expect(drags).toEqual([7])
    overlay.destroy()
  })

  test("setInteraction repaints without a full update", async () => {
    const { t, scroll, handlers } = await setup()
    const rect = new TranscriptHost(scroll).rect()!
    const geometry = resolveRailRect(rect, "gutter", 1)
    const overlay = new RailOverlay(t.renderer, core as never, handlers)
    overlay.mount()
    overlay.update(view(), { x: geometry.x, y: geometry.y, width: geometry.width, height: geometry.height }, true)
    await t.renderOnce()

    const column = () => t.captureCharFrame().split("\n").map((line) => line[geometry.x] ?? "?")
    // The fixture's thumb is rows 0..1; markers sit at rows 2 and 5.
    expect(column()[0]).toBe("█")

    overlay.setInteraction({ hover: { kind: "thumb" } })
    await t.renderOnce()
    // The hover repaint changes the colour, not the glyph or layout.
    expect(column()[0]).toBe("█")
    expect(column()[2]).toBe("▎")
    overlay.destroy()
  })

  test("follows the transcript when it is reparented", async () => {
    const { t, scroll, handlers } = await setup()
    const overlay = new RailOverlay(t.renderer, core as never, handlers)

    const before = new TranscriptHost(scroll).rect()!
    const beforeGeometry = resolveRailRect(before, "gutter", 1)
    overlay.mount()
    overlay.update(view(), { x: beforeGeometry.x, y: beforeGeometry.y, width: 1, height: 8 }, true)
    await t.renderOnce()
    expect(t.captureCharFrame().split("\n")[beforeGeometry.y]![beforeGeometry.x]).toBe("█")

    // The host can rebuild the session layout and move the transcript under a
    // new container with a different screen origin.
    const main = new BoxRenderable(t.renderer, {
      id: "main",
      position: "absolute",
      left: 3,
      top: 2,
      width: 36,
      height: 8,
    })
    t.renderer.root.add(main)
    t.renderer.root.remove(scroll)
    main.add(scroll)
    await t.renderOnce()

    const after = new TranscriptHost(scroll).rect()!
    const afterGeometry = resolveRailRect(after, "gutter", 1)
    expect(afterGeometry.x).not.toBe(beforeGeometry.x)
    overlay.mount(scroll.parent ?? undefined)
    overlay.update(view(), { x: afterGeometry.x, y: afterGeometry.y, width: 1, height: 8 }, true)
    await t.renderOnce()
    expect(t.captureCharFrame().split("\n")[afterGeometry.y]![afterGeometry.x]).toBe("█")
    overlay.destroy()
  })

  test("stays below host overlays in the transcript's stacking context", async () => {
    const t = await createTestRenderer({ width: 40, height: 12 })
    setups.push(t)

    // Mimic the host: the transcript lives inside a main-content box, while a
    // toast is a later sibling of that box under the app root. OpenTUI orders
    // zIndex only between siblings, so a rail attached to renderer.root would
    // paint above the toast; attaching it beside the transcript must not.
    const main = new BoxRenderable(t.renderer, {
      id: "main",
      position: "absolute",
      left: 5,
      top: 2,
      width: 30,
      height: 8,
    })
    t.renderer.root.add(main)

    const scroll = new ScrollBoxRenderable(t.renderer, {
      id: "transcript",
      position: "absolute",
      left: 0,
      top: 0,
      width: 30,
      height: 8,
      stickyStart: "bottom",
      viewportOptions: { paddingRight: 1 },
      verticalScrollbarOptions: { visible: true },
      backgroundColor: bg,
    })
    main.add(scroll)
    for (let index = 0; index < 40; index++) {
      scroll.add(
        new BoxRenderable(t.renderer, {
          id: `session-part:msg_${index}:prt_${index}`,
          height: 1,
          width: 29,
          backgroundColor: bg,
        }),
      )
    }
    await t.renderOnce()

    const toast = new BoxRenderable(t.renderer, {
      id: "toast",
      position: "absolute",
      left: 34,
      top: 0,
      width: 6,
      height: 3,
      backgroundColor: RGBA.fromInts(180, 0, 0, 255),
    })
    t.renderer.root.add(toast)

    const rect = new TranscriptHost(scroll).rect()!
    const geometry = resolveRailRect(rect, "gutter", 1)
    // The rail lands on the transcript's scrollbar column, which the toast
    // covers too, so the two overlap by one cell.
    expect(geometry).toMatchObject({ x: 34, y: 2, width: 1, height: 8 })

    const overlay = new RailOverlay(t.renderer, core as never, {
      onPress: () => {},
      onDrag: () => {},
      onRelease: () => {},
      onScroll: () => {},
      onHover: () => {},
    })
    overlay.mount(scroll.parent ?? undefined)
    overlay.update(view(), { x: geometry.x, y: geometry.y, width: geometry.width, height: geometry.height }, true)
    await t.renderOnce()

    // The toast wins the overlapping cell (the rail's first row is the thumb).
    expect(backgroundColorAt(t.captureSpans(), geometry.x, geometry.y)).toEqual([180, 0, 0])
    // ...and the rail still paints above the transcript outside the toast.
    const markerRow = geometry.y + 5
    expect(t.captureCharFrame().split("\n")[markerRow]![geometry.x]).toBe("•")
    overlay.destroy()
  })
})