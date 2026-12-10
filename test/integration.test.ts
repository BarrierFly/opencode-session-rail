import { afterEach, describe, expect, test } from "bun:test"
import { BoxRenderable, RGBA, ScrollBoxRenderable } from "@opentui/core"
import { createTestRenderer, type TestRendererSetup } from "@opentui/core/testing"
import type { Context, KeymapCommand } from "@opencode/plugin/tui/context"
import plugin from "../src/tui.ts"

const bg = RGBA.fromInts(0, 0, 0, 255)
const fg = RGBA.fromInts(255, 255, 255, 255)
const muted = RGBA.fromInts(160, 160, 160, 255)
const faint = RGBA.fromInts(100, 100, 100, 255)
const accent = RGBA.fromInts(0, 255, 0, 255)
const scrollbar = RGBA.fromInts(200, 200, 200, 255)

const setups: TestRendererSetup[] = []
const cleanups: Array<() => void | Promise<void>> = []

afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()!()
  while (setups.length > 0) await setups.pop()!.dispose()
})

interface FakeHost {
  readonly context: Context
  readonly toasts: Array<{ title?: string; message: string }>
  readonly dialogs: string[]
  readonly commands: KeymapCommand[]
  readonly dispatched: string[]
}

async function setupHost(options: { rows?: number } = {}): Promise<{ t: TestRendererSetup; host: FakeHost }> {
  const t = await createTestRenderer({ width: 40, height: 12 })
  setups.push(t)

  const scroll = new ScrollBoxRenderable(t.renderer, {
    id: "transcript",
    position: "absolute",
    left: 0,
    top: 0,
    width: 32,
    height: 9,
    stickyStart: "bottom",
    viewportOptions: { paddingRight: 1 },
    verticalScrollbarOptions: { visible: true },
    backgroundColor: bg,
  })
  t.renderer.root.add(scroll)
  const rows = [
    "msg_1",
    "session-part:msg_2:prt_text",
    "session-part:msg_2:prt_tool",
    "msg_3",
    "session-part:msg_4:prt_text",
  ]
  for (const id of rows) {
    scroll.add(new BoxRenderable(t.renderer, { id, height: 1, width: 31, backgroundColor: bg }))
  }
  // Extra filler rows make the transcript taller than its viewport so it can
  // actually scroll in interaction tests.
  for (let index = rows.length; index < (options.rows ?? rows.length); index++) {
    scroll.add(
      new BoxRenderable(t.renderer, {
        id: `session-part:msg_filler_${index}:prt_${index}`,
        height: 1,
        width: 31,
        backgroundColor: bg,
      }),
    )
  }
  await t.renderOnce()

  const messages = [
    { id: "msg_1", type: "user", text: "first prompt" },
    {
      id: "msg_2",
      type: "assistant",
      content: [
        { type: "text", text: "answer" },
        { type: "tool", id: "prt_tool", name: "read" },
      ],
    },
    { id: "msg_3", type: "user", text: "second prompt" },
    { id: "msg_4", type: "assistant", content: [{ type: "text", text: "done" }] },
  ]

  const toasts: Array<{ title?: string; message: string }> = []
  const dialogs: string[] = []
  const commands: KeymapCommand[] = []
  const dispatched: string[] = []

  const context = {
    options: {},
    location: undefined,
    app: { version: "2.2.5-test", channel: "test" },
    renderer: t.renderer,
    client: {},
    data: {
      on: () => () => {},
      listen: () => () => {},
      session: {
        list: () => [],
        get: () => undefined,
        root: (id: string) => id,
        family: (id: string) => [id],
        cost: () => 0,
        status: () => "idle",
        sync: async () => {},
        invalidate: () => {},
        message: {
          list: () => messages,
          get: (_sessionID: string, messageID: string) => messages.find((message) => message.id === messageID),
          sync: async () => {},
          invalidate: () => {},
        },
      },
    },
    attention: { notify: async () => ({ ok: true, notification: false, sound: false }) },
    theme: {
      background: { base: bg },
      text: {
        base: fg,
        muted,
        faint,
        action: { primary: { base: accent } },
      },
      scrollbar: { base: scrollbar },
    },
    themeMode: "dark",
    markdown: { registerCodeBlockRenderer: () => () => {} },
    keymap: {
      layer: (factory: () => { commands?: readonly KeymapCommand[] }) => {
        const layer = factory()
        commands.push(...(layer.commands ?? []))
      },
      dispatch: (id: string) => {
        dispatched.push(id)
      },
      shortcuts: () => [],
      commands: () => commands,
      pending: () => [],
      active: () => [],
      mode: { current: () => "base", push: () => () => {} },
    },
    storage: {
      store: (_key: string, options: { initial: object }) => {
        const value = structuredClone(options.initial)
        return [value, async (mutation: (draft: object) => void) => mutation(value)]
      },
      memory: (_key: string, options: { initial: object }) => {
        // Unlike durable storage, memory values are live (not JSON-cloned); the
        // calibration instance must keep its methods.
        const value = { ...options.initial }
        return [value, (mutation: (draft: object) => void) => mutation(value)]
      },
    },
    ui: {
      dialog: {
        show: () => {},
        set: () => {},
        clear: () => {},
        alert: async (options: { message: string }) => {
          dialogs.push(options.message)
        },
        confirm: async () => undefined,
        prompt: async () => undefined,
        select: async () => undefined,
      },
      toast: {
        show: (options: { title?: string; message: string }) => toasts.push(options),
      },
      format: { path: (value: string) => value },
      router: { register: () => () => {}, navigate: () => {}, current: () => ({ type: "session", sessionID: "ses_test" }) },
      panel: { open: () => false, close: () => {}, current: () => undefined },
      tabs: { enabled: () => false, list: () => [], open: () => false, focus: () => false, move: () => false, close: () => false },
      model: { current: () => undefined, variant: { list: () => [], set: () => false } },
      slot: () => () => {},
    },
  } as unknown as Context

  return { t, host: { context, toasts, dialogs, commands, dispatched } }
}

describe("plugin integration", () => {
  test("loads, finds the transcript, paints the rail and registers commands", async () => {
    const { t, host } = await setupHost()
    const cleanup = await plugin.setup(host.context)
    cleanups.push(cleanup as () => void)
    await t.renderOnce()

    const node = t.renderer.root.findDescendantById("plugin.session-rail.overlay")
    expect(node).toBeDefined()
    expect(node?.visible).toBe(true)

    const frame = t.captureCharFrame().split("\n")
    expect(frame[0]![31]).toBe("▎")

    expect(host.commands.map((command) => command.id)).toContain("rail.toggle")
    expect(host.commands.map((command) => command.id)).toContain("rail.outline")

    const toggle = host.commands.find((command) => command.id === "rail.toggle")!
    await toggle.run?.()
    await t.renderOnce()
    expect(node?.visible).toBe(false)
    await toggle.run?.()
    await t.renderOnce()
    expect(node?.visible).toBe(true)

    const diagnose = host.commands.find((command) => command.id === "rail.diagnose")!
    await diagnose.run?.()
    expect(host.dialogs[0]).toContain("transcript: found")
    expect(host.dialogs[0]).toContain("rows: 5 mounted")
  })

  test("cleans up the overlay and listeners", async () => {
    const { t, host } = await setupHost()
    const cleanup = await plugin.setup(host.context)
    await t.renderOnce()
    await cleanup?.()
    expect(t.renderer.root.findDescendantById("plugin.session-rail.overlay")).toBeUndefined()
  })

  test("hovering the rail repaints without a sync and pressing empty track starts a drag", async () => {
    const { t, host } = await setupHost({ rows: 60 })
    const cleanup = await plugin.setup(host.context)
    cleanups.push(cleanup as () => void)
    await t.renderOnce()

    const scroll = host.context.renderer.root.findDescendantById("transcript") as unknown as {
      scrollTop: number
      scrollHeight: number
    }
    // Move the pointer onto the rail column; the hover glow must not throw or
    // require a controller sync (which would hit the locator on every move).
    await t.mockMouse.moveTo(31, 0)
    await t.renderOnce()
    await t.mockMouse.moveTo(31, 6)
    await t.renderOnce()

    // Press empty track and keep the button down while moving: the rail must
    // follow the pointer, which is only possible if the press started a drag.
    await t.mockMouse.pressDown(31, 6)
    const afterPress = scroll.scrollTop
    await t.mockMouse.emitMouseEvent("drag", 31, 8)
    await t.renderOnce()
    const afterDrag = scroll.scrollTop
    await t.mockMouse.release(31, 8)
    await t.renderOnce()

    expect(afterDrag).not.toBe(afterPress)
  })
})