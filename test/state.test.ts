import { describe, expect, test } from "bun:test"
import type { Context } from "@opencode/plugin/tui/context"
import { PluginState } from "../src/state.ts"
import type { MountedRow } from "../src/types.ts"

function fakeStorage() {
  const durable = { enabled: true }
  const memory = {
    calibration: undefined as unknown,
    sessionID: undefined as string | undefined,
    messageSignature: "",
    lastMessageIDs: [] as string[],
  }
  let initialized = false
  return {
    durable,
    memory,
    api: {
      store: (_key: string, options: { initial: object }) => {
        if (!initialized) {
          Object.assign(durable, options.initial)
          initialized = true
        }
        return [durable, async (mutation: (draft: object) => void) => mutation(durable)]
      },
      memory: (_key: string, options: { initial: object }) => {
        if (memory.calibration === undefined) Object.assign(memory, options.initial)
        return [memory, (mutation: (draft: object) => void) => mutation(memory)]
      },
    },
  }
}

function context(storage: ReturnType<typeof fakeStorage>): Context {
  return { storage: storage.api } as unknown as Context
}

function row(): MountedRow {
  return { rowID: "msg_1", messageID: "msg_1", screenY: 0, height: 1, contentY: 0 }
}

describe("plugin state", () => {
  test("persists the enabled flag", () => {
    const storage = fakeStorage()
    const state = new PluginState(context(storage))
    expect(state.enabled()).toBe(true)
    state.setEnabled(false)
    expect(storage.durable.enabled).toBe(false)
    expect(new PluginState(context(storage)).enabled()).toBe(false)
  })

  test("shares calibration and message signature across generations", () => {
    const storage = fakeStorage()
    const first = new PluginState(context(storage))
    first.rememberSession("ses_1")
    first.rememberMessages("m1", ["m1"])
    first.calibration.observe([row()], "m1", 80)
    expect(first.calibration.messageStart("msg_1")).toBe(0)

    const second = new PluginState(context(storage))
    expect(second.calibration).toBe(first.calibration)
    expect(second.sessionID()).toBe("ses_1")
    expect(second.messageSignature()).toBe("m1")
    expect(second.lastMessageIDs()).toEqual(["m1"])
    expect(second.calibration.messageStart("msg_1")).toBe(0)

    second.rememberSession(undefined)
    second.rememberMessages("", [])
    expect(second.sessionID()).toBeUndefined()
    expect(second.messageSignature()).toBe("")
    expect(second.lastMessageIDs()).toEqual([])
  })
})