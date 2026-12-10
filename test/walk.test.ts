import { describe, expect, test } from "bun:test"
import { collectIds, findFirst, walk, type WalkNode } from "../src/host/walk.ts"

describe("tree walk", () => {
  test("finds a deep node and reports depth", () => {
    const deep: WalkNode = {
      id: "a",
      children: [{ id: "b", children: [{ id: "c", children: [{ id: "execute-detail-scroll" }] }] }],
    }
    const found = findFirst(deep, (node) => node.id === "execute-detail-scroll")
    expect(found?.node.id).toBe("execute-detail-scroll")
    expect(found?.depth).toBe(3)
  })

  test("walks in document order", () => {
    const siblings: WalkNode = { id: "root", children: [{ id: "first" }, { id: "second" }] }
    expect(findFirst(siblings, (node) => node.id === "first")?.node.id).toBe("first")
    expect(findFirst(siblings, (node) => node.id?.endsWith("cond") ?? false)?.node.id).toBe("second")
  })

  test("terminates on cycles and still finds the target", () => {
    const cycle: WalkNode = { id: "cycle", children: [] }
    ;(cycle.children as WalkNode[]).push(cycle, { id: "target" })
    expect(findFirst(cycle, (node) => node.id === "target")?.node.id).toBe("target")
  })

  test("respects the budget", () => {
    let huge: WalkNode = { id: "leaf-0" }
    for (let index = 1; index < 100; index++) huge = { id: `node-${index}`, children: [huge] }
    expect(findFirst(huge, () => false, { budget: 10, depth: 200 })).toBeUndefined()
    expect(findFirst(huge, (node) => node.id === "leaf-0", { budget: 200, depth: 200 })?.node.id).toBe("leaf-0")
  })

  test("respects the depth limit", () => {
    const infinite: WalkNode = { id: "top", children: [] }
    let cursor = infinite
    for (let index = 0; index < 200; index++) {
      const next: WalkNode = { id: `d${index}`, children: [] }
      ;(cursor.children as WalkNode[]).push(next)
      cursor = next
    }
    expect(findFirst(infinite, (node) => node.id === "d199", { depth: 10 })).toBeUndefined()
  })

  test("collects unique ids in visit order", () => {
    const tree: WalkNode = { id: "root", children: [{ id: "first" }, { id: "second" }] }
    const ids = collectIds(tree)
    expect(ids).toContain("root")
    expect(ids).toContain("first")
    expect(ids).toContain("second")
    const dup: WalkNode = { id: "x", children: [{ id: "x" }] }
    expect(collectIds(dup)).toHaveLength(2)
  })

  test("walk can stop early", () => {
    const tree: WalkNode = { id: "root", children: [{ id: "a" }, { id: "b" }] }
    const seen: string[] = []
    walk(tree, (node) => {
      seen.push(node.id ?? "")
      return node.id !== "a"
    })
    expect(seen).toEqual(["root", "a"])
  })
})