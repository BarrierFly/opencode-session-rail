/**
 * Cycle-safe, budgeted depth-first walk over the OpenTUI renderable tree.
 *
 * The host tree is deep and may contain repeated references. The plugin needs a
 * walk it controls rather than relying on which node happened to be the root of
 * a lookup.
 */

export interface WalkNode {
  readonly id?: string
  readonly children?: readonly WalkNode[]
}

export interface FindResult<Node extends WalkNode> {
  readonly node: Node
  readonly depth: number
}

export interface WalkOptions {
  readonly budget?: number
  readonly depth?: number
}

const DEFAULT_BUDGET = 20000
const DEFAULT_DEPTH = 64

export function findFirst<Node extends WalkNode>(
  root: Node,
  predicate: (node: Node) => boolean,
  options: WalkOptions = {},
): FindResult<Node> | undefined {
  const budget = options.budget ?? DEFAULT_BUDGET
  const maxDepth = options.depth ?? DEFAULT_DEPTH
  const seen = new Set<WalkNode>()
  const stack: Array<{ node: Node; depth: number }> = [{ node: root, depth: 0 }]
  let visited = 0

  while (stack.length > 0) {
    const entry = stack.pop()
    if (!entry) continue
    if (seen.has(entry.node)) continue
    seen.add(entry.node)
    if (++visited > budget) break
    if (predicate(entry.node)) return entry
    if (entry.depth >= maxDepth) continue
    const children = entry.node.children ?? []
    for (let index = children.length - 1; index >= 0; index--) {
      stack.push({ node: children[index] as Node, depth: entry.depth + 1 })
    }
  }
  return undefined
}

/** Collect every non-empty id in the tree, in depth-first order. */
export function collectIds(root: WalkNode, options: WalkOptions = {}): string[] {
  const budget = options.budget ?? DEFAULT_BUDGET
  const ids: string[] = []
  const seen = new Set<WalkNode>()
  const stack: WalkNode[] = [root]
  let visited = 0
  while (stack.length > 0 && visited < budget) {
    const node = stack.pop()
    if (!node || seen.has(node)) continue
    seen.add(node)
    visited++
    if (typeof node.id === "string" && node.id.length > 0) ids.push(node.id)
    for (const child of node.children ?? []) stack.push(child)
  }
  return ids
}

/** Visit nodes in document order, stopping when `visit` returns false. */
export function walk<Node extends WalkNode>(
  root: Node,
  visit: (node: Node, depth: number) => boolean | void,
  options: WalkOptions = {},
): void {
  const budget = options.budget ?? DEFAULT_BUDGET
  const maxDepth = options.depth ?? DEFAULT_DEPTH
  const seen = new Set<WalkNode>()
  const stack: Array<{ node: Node; depth: number }> = [{ node: root, depth: 0 }]
  let visited = 0

  while (stack.length > 0) {
    const entry = stack.pop()
    if (!entry) continue
    if (seen.has(entry.node)) continue
    seen.add(entry.node)
    if (++visited > budget) break
    if (visit(entry.node, entry.depth) === false) return
    if (entry.depth >= maxDepth) continue
    const children = entry.node.children ?? []
    for (let index = children.length - 1; index >= 0; index--) {
      stack.push({ node: children[index] as Node, depth: entry.depth + 1 })
    }
  }
}