import { describe, expect, test } from "bun:test"
import { contentHeight, jumpToMessage, mountAt, type JumpTranscript } from "../src/jump/search.ts"

function makeTranscript(count: number, seed: number, viewportHeight = 20, windowRows = 60): JumpTranscript {
  let state = seed
  const random = () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
  const messageIDs: string[] = []
  const heights: number[] = []
  for (let index = 0; index < count; index++) {
    messageIDs.push(`msg_${index}`)
    heights.push(index % 10 === 0 ? 1 : 1 + Math.floor(random() * 12))
  }
  return { messageIDs, heights, viewportHeight, windowRows }
}

describe("anchored jump search", () => {
  test("reaches every tested message in 200, 8000 and 300 row transcripts", () => {
    for (const [count, seed] of [
      [200, 7],
      [8000, 11],
      [300, 99],
    ] as const) {
      const transcript = makeTranscript(count, seed)
      const order = new Map(transcript.messageIDs.map((id, index) => [id, index]))
      for (const target of [
        transcript.messageIDs[0]!,
        transcript.messageIDs[Math.floor(count / 2)]!,
        transcript.messageIDs[count - 1]!,
        transcript.messageIDs[Math.floor(count / 3)]!,
      ]) {
        let revealed: { top: number; id: string; mounted: string[] } | undefined
        const result = jumpToMessage({
          ...transcript,
          order,
          target,
          reveal: (top, id) => {
            revealed = { top, id, mounted: mountAt(transcript, top) }
          },
        })
        expect(result.ok).toBe(true)
        expect(revealed?.id).toBe(target)
        expect(revealed?.mounted).toContain(target)
        expect(result.steps).toBeLessThanOrEqual(48)
      }
    }
  })

  test("unknown ids fail without scrolling", () => {
    const transcript = makeTranscript(50, 3)
    const order = new Map(transcript.messageIDs.map((id, index) => [id, index]))
    let moved = false
    const result = jumpToMessage({
      ...transcript,
      order,
      target: "msg_nope",
      reveal: () => {
        moved = true
      },
    })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe("unknown-target")
    expect(moved).toBe(false)
  })

  test("an already visible target is not scrolled away from", () => {
    const transcript = makeTranscript(50, 3)
    const order = new Map(transcript.messageIDs.map((id, index) => [id, index]))
    let calls = 0
    const result = jumpToMessage({
      ...transcript,
      order,
      target: transcript.messageIDs[49]!,
      reveal: () => {
        calls++
      },
    })
    expect(result.ok).toBe(true)
    expect(result.steps).toBe(0)
    expect(calls).toBe(1)
  })

  test("a single-row transcript still works", () => {
    const transcript: JumpTranscript = {
      messageIDs: ["only"],
      heights: [1],
      viewportHeight: 20,
      windowRows: 60,
    }
    const result = jumpToMessage({
      ...transcript,
      order: new Map([["only", 0]]),
      target: "only",
      reveal: () => {},
    })
    expect(result.ok).toBe(true)
  })

  test("reports budget exhaustion instead of looping", () => {
    const transcript = makeTranscript(8000, 5)
    const order = new Map(transcript.messageIDs.map((id, index) => [id, index]))
    const result = jumpToMessage({
      ...transcript,
      order,
      target: transcript.messageIDs[4000]!,
      reveal: () => {},
      maxSteps: 2,
    })
    expect(result.ok).toBe(false)
    expect(result.reason).toBe("window-not-reached")
  })

  test("binary search stays cheap for 8000 rows", () => {
    const transcript = makeTranscript(8000, 5)
    const order = new Map(transcript.messageIDs.map((id, index) => [id, index]))
    const result = jumpToMessage({
      ...transcript,
      order,
      target: transcript.messageIDs[4000]!,
      reveal: () => {},
    })
    expect(result.ok).toBe(true)
    expect(result.steps).toBeLessThanOrEqual(16)
  })

  test("starts from the reader's current offset when asked", () => {
    const transcript = makeTranscript(400, 9)
    const order = new Map(transcript.messageIDs.map((id, index) => [id, index]))
    const result = jumpToMessage({
      ...transcript,
      order,
      target: transcript.messageIDs[0]!,
      startScrollTop: 0,
      reveal: () => {},
    })
    expect(result.ok).toBe(true)
    expect(result.steps).toBe(0)
    expect(contentHeight(transcript)).toBeGreaterThan(0)
  })
})