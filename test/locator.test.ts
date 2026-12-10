import { describe, expect, test } from "bun:test"
import { findTranscript, scoreCandidates, type SnapshotNode } from "../src/host/locate.ts"

function node(id: string, children: SnapshotNode[] = [], extra: Partial<SnapshotNode> = {}): SnapshotNode {
  return { id, isScrollBox: false, children, ...extra }
}

function box(id: string, children: SnapshotNode[] = [], extra: Partial<SnapshotNode> = {}): SnapshotNode {
  return { id, isScrollBox: false, children, ...extra }
}

function scrollbox(id: string, children: SnapshotNode[] = [], extra: Partial<SnapshotNode> = {}): SnapshotNode {
  return { id, isScrollBox: true, children, ...extra }
}

describe("transcript locator", () => {
  test("picks the real transcript over the sidebar", () => {
    const transcript = scrollbox("unnamed", [
      node("session-part:msg_1:prt_a"),
      node("msg_2"),
      node("session-navigation-slack"),
    ], { stickyStart: "bottom" })
    const tree = box("__root__", [
      box("sidebar", [scrollbox("sidebar-scroll", [node("file-a"), node("file-b")])]),
      box("session-pane", [box("relative", [transcript])]),
    ])
    const found = findTranscript(tree)
    expect(found?.node).toBe(transcript)
    expect(found?.score).toBeGreaterThanOrEqual(9)
    expect(found?.reasons).toContain("contains transcript row ids")
  })

  test("refuses an ambiguous empty transcript", () => {
    const tree = box("__root__", [
      box("sidebar", [scrollbox("sidebar-scroll", [node("file-a")])]),
      scrollbox("empty", [], { stickyStart: "bottom" }),
    ])
    expect(findTranscript(tree)).toBeUndefined()
  })

  test("finds an otherwise empty transcript from its navigation slack row", () => {
    const tree = box("__root__", [
      box("sidebar", [scrollbox("sidebar-scroll", [node("file-a")])]),
      scrollbox("empty", [node("session-navigation-slack")], { stickyStart: "bottom" }),
    ])
    const found = findTranscript(tree)
    expect(found?.node.id).toBe("empty")
    expect(found?.reasons).toContain("contains navigation slack row")
  })

  test("prefers a real transcript over a sticky dialog", () => {
    const tree = box("__root__", [
      scrollbox("dialog-scroll", [node("line-1")], { stickyStart: "bottom" }),
      box("session", [scrollbox("t", [node("session-part:msg_9:prt_b")], { stickyStart: "bottom" })]),
    ])
    expect(findTranscript(tree)?.node.id).toBe("t")
  })

  test("survives a cyclic tree", () => {
    const loop = box("loop")
    const withCycle = box("loop", [loop, scrollbox("t", [node("session-part:m:p")], { stickyStart: "bottom" })])
    expect(findTranscript(withCycle)?.node.id).toBe("t")
  })

  test("honours the score threshold", () => {
    const weak = box("__root__", [scrollbox("maybe", [], { stickyStart: "bottom" })])
    expect(findTranscript(weak)).toBeUndefined()
    expect(findTranscript(weak, { threshold: 5 })?.node.id).toBe("maybe")
  })

  test("reports every candidate with its reasons", () => {
    const tree = box("__root__", [
      scrollbox("sidebar", [node("file")]),
      scrollbox("transcript", [node("msg_1")], { stickyStart: "bottom" }),
    ])
    const candidates = scoreCandidates(tree)
    expect(candidates).toHaveLength(2)
    expect(candidates[0]!.node.id).toBe("transcript")
    expect(candidates[1]!.node.id).toBe("sidebar")
  })
})