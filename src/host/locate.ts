import type { CliRenderer, Renderable, ScrollBoxRenderable } from "@opentui/core"
import type { LocatedTranscript } from "../types.js"
import { walk } from "./walk.js"

export interface SnapshotNode {
  readonly id: string
  readonly isScrollBox: boolean
  readonly stickyStart?: string
  readonly children: readonly SnapshotNode[]
  readonly renderable?: Renderable
}

export interface CandidateSummary {
  readonly id: string
  readonly score: number
  readonly reasons: readonly string[]
  readonly stickyStart?: string
}

export interface LocateResult {
  readonly transcript?: LocatedTranscript
  readonly candidates: readonly CandidateSummary[]
  readonly nativeRail: boolean
}

export interface LocateOptions {
  readonly threshold?: number
  readonly budget?: number
  readonly depth?: number
}

const MAX_NODES = 20000
const MAX_DEPTH = 64
const TRANSCRIPT_ID = /^(session-part:|session-navigation-slack$|msg_|prt_)/
const NATIVE_RAIL_ID = /^(session-rail|transcript-rail)(?:\.|$)/

interface Scored {
  readonly node: SnapshotNode
  readonly score: number
  readonly reasons: readonly string[]
  readonly path: readonly string[]
}

export function findTranscript(root: SnapshotNode, options: LocateOptions = {}): Scored | undefined {
  const threshold = options.threshold ?? 9
  const candidates = scoreCandidates(root, options)
  return candidates.find((candidate) => candidate.score >= threshold)
}

export function scoreCandidates(root: SnapshotNode, options: LocateOptions = {}): Scored[] {
  const budget = options.budget ?? MAX_NODES
  const depth = options.depth ?? MAX_DEPTH
  const candidates: Scored[] = []
  const stack: Array<{ node: SnapshotNode; path: string[]; depth: number }> = [{ node: root, path: [], depth: 0 }]
  const seen = new Set<SnapshotNode>()
  let visited = 0

  while (stack.length > 0) {
    const entry = stack.pop()
    if (!entry) continue
    if (seen.has(entry.node)) continue
    seen.add(entry.node)
    if (++visited > budget) break
    if (entry.node.isScrollBox) {
      const evidence = transcriptEvidence(entry.node)
      candidates.push({
        node: entry.node,
        score: evidence.score,
        reasons: evidence.reasons,
        path: [...entry.path, entry.node.id || "<none>"],
      })
    }
    if (entry.depth >= depth) continue
    for (let index = entry.node.children.length - 1; index >= 0; index--) {
      stack.push({
        node: entry.node.children[index] as SnapshotNode,
        path: [...entry.path, entry.node.id || "<none>"],
        depth: entry.depth + 1,
      })
    }
  }

  return candidates.sort((left, right) => right.score - left.score)
}

function transcriptEvidence(node: SnapshotNode): { score: number; reasons: string[] } {
  const reasons: string[] = []
  let score = 3
  reasons.push("isScrollBox")

  if (node.stickyStart === "bottom") {
    score += 2
    reasons.push("stickyStart=bottom")
  }

  const evidence = scan(node)
  if (evidence.sawTranscriptId) {
    score += 4
    reasons.push("contains transcript row ids")
  }
  if (evidence.sawSlack) {
    // The slack row is unique to the transcript, so it is stronger evidence
    // than a `session-part:`/`msg_` id prefix that may change across releases.
    score += 4
    reasons.push("contains navigation slack row")
  }
  return { score, reasons }
}

function scan(root: SnapshotNode): { sawTranscriptId: boolean; sawSlack: boolean } {
  let sawTranscriptId = false
  let sawSlack = false
  const stack = [...root.children]
  const seen = new Set<SnapshotNode>()
  let visited = 0
  while (stack.length > 0 && visited < 4000) {
    const node = stack.pop()
    if (!node || seen.has(node)) continue
    seen.add(node)
    visited++
    if (node.id === "session-navigation-slack") sawSlack = true
    else if (TRANSCRIPT_ID.test(node.id)) sawTranscriptId = true
    for (const child of node.children) stack.push(child)
  }
  return { sawTranscriptId, sawSlack }
}

/** Detect the transcript ScrollBox by capability, not by a class identity that may drift. */
export function isScrollBoxLike(node: unknown): node is ScrollBoxRenderable {
  if (!node || typeof node !== "object") return false
  const candidate = node as Partial<ScrollBoxRenderable> & {
    verticalScrollBar?: { on?: unknown }
    viewport?: { height?: unknown; width?: unknown }
    getChildren?: unknown
  }
  return (
    typeof candidate.scrollTop === "number" &&
    typeof candidate.scrollHeight === "number" &&
    typeof candidate.scrollTo === "function" &&
    typeof candidate.scrollBy === "function" &&
    typeof candidate.scrollChildIntoView === "function" &&
    typeof candidate.afterLayout === "function" &&
    typeof candidate.getChildren === "function" &&
    typeof candidate.verticalScrollBar?.on === "function" &&
    typeof candidate.viewport?.height === "number" &&
    typeof candidate.viewport?.width === "number"
  )
}

export function locateTranscript(renderer: CliRenderer, options: LocateOptions = {}): LocateResult {
  const root = snapshot(renderer.root, options)
  if (!root) return { candidates: [], nativeRail: false }

  const candidates = scoreCandidates(root, options)
  let nativeRail = false
  walk(root, (node) => {
    if (NATIVE_RAIL_ID.test(node.id)) {
      nativeRail = true
      return false
    }
  })
  const best = candidates.find((candidate) => candidate.score >= (options.threshold ?? 9))
  const box = best?.node.renderable
  if (!best || !box || !isScrollBoxLike(box)) {
    return {
      candidates: candidates.map(toSummary),
      nativeRail,
    }
  }

  return {
    transcript: {
      box,
      score: best.score,
      reasons: best.reasons,
    },
    candidates: candidates.map(toSummary),
    nativeRail,
  }
}

function toSummary(candidate: Scored): CandidateSummary {
  return {
    id: candidate.node.id || "<none>",
    score: candidate.score,
    reasons: candidate.reasons,
    stickyStart: candidate.node.stickyStart,
  }
}

function snapshot(root: Renderable, options: LocateOptions): SnapshotNode | undefined {
  const budget = options.budget ?? MAX_NODES
  const maxDepth = options.depth ?? MAX_DEPTH
  const seen = new Set<Renderable>()
  let visited = 0

  const visit = (node: Renderable, depth: number): SnapshotNode => {
    seen.add(node)
    visited++
    const children: SnapshotNode[] = []
    if (visited <= budget && depth < maxDepth && typeof node.getChildren === "function") {
      let raw: Renderable[] = []
      try {
        raw = node.getChildren()
      } catch {
        raw = []
      }
      for (const child of raw) {
        if (!child || seen.has(child)) continue
        if (visited >= budget) break
        children.push(visit(child, depth + 1))
      }
    }
    const stickyStart = readStickyStart(node)
    return {
      id: readId(node),
      isScrollBox: isScrollBoxLike(node),
      ...(stickyStart === undefined ? {} : { stickyStart }),
      children,
      renderable: node,
    }
  }

  try {
    return visit(root, 0)
  } catch {
    return undefined
  }
}

function readId(node: Renderable): string {
  try {
    return typeof node.id === "string" ? node.id : ""
  } catch {
    return ""
  }
}

function readStickyStart(node: Renderable): string | undefined {
  try {
    const value = (node as unknown as { stickyStart?: unknown }).stickyStart
    return typeof value === "string" ? value : undefined
  } catch {
    return undefined
  }
}