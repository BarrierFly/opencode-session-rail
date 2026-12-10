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
    textFaint: RGBA.fromInts(100, 100, 100, 255),
    actionPrimary: accent,
    scrollbar: RGBA.fromInts(200, 200, 200, 255),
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
})