import { describe, expect, test } from "bun:test"
import { contentHeight, mountAt, type JumpTranscript } from "../src/jump/search.ts"
import { executeJump } from "../src/jump/execute.ts"
import type { MountedRow } from "../src/types.ts"
import type { TranscriptHost } from "../src/host/transcript.ts"

function transcript(count: number, seed = 7): JumpTranscript {
  let state = seed
  const random = () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
  const messageIDs: string[] = []
  const heights: number[] = []
  for (let index = 0; index < count; index++) {
    messageIDs.push(`msg_${index}`)
    heights.push(index % 10 === 0 ? 1 : 1 + Math.floor(random() * 8))
  }
  return { messageIDs, heights, viewportHeight: 20, windowRows: 60 }
}

class FakeHost {
  readonly transcript: JumpTranscript
  readonly order: Map<string, number>
  top = 0
  stickyValue = true
  revealed: string | undefined
  scrollCalls = 0

  constructor(transcript: JumpTranscript) {
    this.transcript = transcript
    this.order = new Map(transcript.messageIDs.map((id, index) => [id, index]))
  }

  get ready(): boolean {
    return true
  }

  scroll() {
    return {
      top: this.top,
      height: contentHeight(this.transcript),
      viewport: this.transcript.viewportHeight,
    }
  }

  scrollTo(top: number): void {
    this.scrollCalls++
    this.top = Math.min(Math.max(0, top), Math.max(0, contentHeight(this.transcript) - this.transcript.viewportHeight))
  }

  async afterLayout(): Promise<void> {}

  mountedRows(): MountedRow[] {
    return mountAt(this.transcript, this.top).map((id) => ({
      rowID: id,
      messageID: id,
      screenY: 0,
      height: 1,
      contentY: 0,
    }))
  }

  scrollChildIntoView(target: string): boolean {
    const rows = mountAt(this.transcript, this.top)
    if (!rows.includes(target)) return false
    this.revealed = target
    return true
  }

  setSticky(value: boolean): void {
    this.stickyValue = value
  }

  sticky(): boolean {
    return this.stickyValue
  }
}

function run(host: FakeHost, target: string, extra: Partial<Parameters<typeof executeJump>[0]> = {}) {
  return executeJump({
    host: host as unknown as TranscriptHost,
    order: host.order,
    targetMessageID: target,
    align: "start",
    ...extra,
  })
}

describe("live jump execution", () => {
  test("reveals a mounted target without scrolling", async () => {
    const host = new FakeHost(transcript(50))
    const result = await run(host, "msg_0")
    expect(result.ok).toBe(true)
    expect(result.steps).toBe(0)
    expect(host.revealed).toBe("msg_0")
    expect(host.scrollCalls).toBe(0)
  })

  test("binary-searches unmounted targets", async () => {
    for (const target of ["msg_0", "msg_200", "msg_399"]) {
      const host = new FakeHost(transcript(400))
      const result = await run(host, target)
      expect(result.ok).toBe(true)
      expect(host.revealed).toBe(target)
      expect(result.steps).toBeLessThanOrEqual(48)
      // Only the last message restores the sticky state that was active before
      // the jump; an earlier target leaves it off.
      expect(host.stickyValue).toBe(target === "msg_399")
    }
  })

  test("unknown targets fail without scrolling", async () => {
    const host = new FakeHost(transcript(50))
    const result = await run(host, "msg_nope")
    expect(result.ok).toBe(false)
    expect(result.reason).toBe("unknown-target")
    expect(host.scrollCalls).toBe(0)
  })

  test("respects cancellation", async () => {
    const host = new FakeHost(transcript(400))
    const result = await run(host, "msg_200", {
      isCancelled: () => true,
    })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe("cancelled")
  })
})