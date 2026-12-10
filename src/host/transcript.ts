import type { Renderable, ScrollBoxRenderable } from "@opentui/core"
import type { MountedRow, TranscriptRect, TranscriptScroll } from "../types.js"

export interface ParsedRowID {
  readonly messageID: string
  readonly partID?: string
}

export function parseRowID(rowID: string): ParsedRowID | undefined {
  if (rowID === "session-navigation-slack") return undefined
  const prefix = "session-part:"
  if (rowID.startsWith(prefix)) {
    const rest = rowID.slice(prefix.length)
    const separator = rest.indexOf(":")
    if (separator === -1) return { messageID: rest }
    return { messageID: rest.slice(0, separator), partID: rest.slice(separator + 1) }
  }
  return { messageID: rowID }
}

/**
 * Adapter over the host transcript ScrollBox. Every read that depends on host
 * internals lives here; callers only see screen coordinates, content offsets and
 * row ids.
 */
export class TranscriptHost {
  readonly box: ScrollBoxRenderable

  constructor(box: ScrollBoxRenderable) {
    this.box = box
  }

  get ready(): boolean {
    try {
      return !this.box.isDestroyed && typeof this.box.scrollTop === "number"
    } catch {
      return false
    }
  }

  rect(): TranscriptRect | undefined {
    try {
      const viewport = this.box.viewport
      const bar = this.box.verticalScrollBar
      const visible = bar.visible
      return {
        screenX: viewport.screenX,
        screenY: viewport.screenY,
        width: Math.max(0, viewport.width),
        height: Math.max(0, viewport.height),
        paddingRight: Math.max(0, viewport.paddingRight),
        scrollBar: {
          visible,
          screenX: bar.screenX,
          width: visible ? Math.max(0, bar.width) : 0,
        },
      }
    } catch {
      return undefined
    }
  }

  scroll(): TranscriptScroll {
    try {
      return {
        top: this.box.scrollTop,
        height: this.box.scrollHeight,
        viewport: this.box.viewport.height,
      }
    } catch {
      return { top: 0, height: 0, viewport: 0 }
    }
  }

  scrollTo(top: number): void {
    try {
      this.box.scrollTo(Math.max(0, top))
    } catch {
      // A destroyed box is a normal race during a session switch.
    }
  }

  scrollBy(delta: number): void {
    if (!Number.isFinite(delta) || delta === 0) return
    try {
      this.box.scrollBy(delta, "step")
    } catch {
      // Ignore a destroyed box.
    }
  }

  scrollChildIntoView(target: string, align: "start" | "nearest"): boolean {
    const node = this.findRow(target)
    if (!node) return false
    try {
      this.box.scrollChildIntoView(node, { align, inset: align === "start" ? 1 : 0 })
      return true
    } catch {
      return false
    }
  }

  sticky(): boolean {
    try {
      return this.box.stickyScroll
    } catch {
      return false
    }
  }

  setSticky(value: boolean): void {
    try {
      this.box.stickyScroll = value
    } catch {
      // Ignore a destroyed box.
    }
  }

  mountedRows(): MountedRow[] {
    let rows: Renderable[] = []
    try {
      rows = this.box.getChildren()
    } catch {
      return []
    }
    if (rows.length === 0) return []

    const viewportY = safeNumber(() => this.box.viewport.screenY, 0)
    const scrollTop = safeNumber(() => this.box.scrollTop, 0)
    const result: MountedRow[] = []

    for (const row of rows) {
      const rowID = safeString(() => row.id)
      if (!rowID) continue
      const parsed = parseRowID(rowID)
      if (!parsed) continue
      const height = safeNumber(() => row.height, 0)
      if (height <= 0) continue
      const screenY = safeNumber(() => row.screenY, Number.NaN)
      if (!Number.isFinite(screenY)) continue
      result.push({
        rowID,
        messageID: parsed.messageID,
        ...(parsed.partID === undefined ? {} : { partID: parsed.partID }),
        screenY,
        height,
        contentY: scrollTop + (screenY - viewportY),
      })
    }

    return result
  }

  findRow(target: string): Renderable | undefined {
    let rows: Renderable[] = []
    try {
      rows = this.box.getChildren()
    } catch {
      return undefined
    }

    for (const row of rows) {
      if (safeString(() => row.id) === target) return row
    }
    for (const row of rows) {
      const parsed = parseRowID(safeString(() => row.id))
      if (parsed?.messageID === target) return row
    }
    return undefined
  }

  /**
   * Resolve once after the next layout pass. `afterLayout` is the only reliable
   * point to read row positions after `scrollTo`, so the jump search depends on
   * this. A timeout keeps a hidden or destroyed box from stalling the search.
   */
  afterLayout(timeoutMs = 160): Promise<void> {
    return new Promise((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(finish, timeoutMs)
      try {
        this.box.afterLayout(finish)
      } catch {
        finish()
      }
    })
  }

  onScroll(callback: () => void): () => void {
    const handler = () => callback()
    try {
      this.box.verticalScrollBar.on("change", handler)
      return () => {
        try {
          this.box.verticalScrollBar.off("change", handler)
        } catch {
          // Ignore.
        }
      }
    } catch {
      return () => {}
    }
  }

  onResize(callback: () => void): () => void {
    const handler = () => callback()
    let viewportOff: (() => void) | undefined
    let boxOff: (() => void) | undefined
    try {
      this.box.viewport.on("resize", handler)
      viewportOff = () => {
        try {
          this.box.viewport.off("resize", handler)
        } catch {
          // Ignore.
        }
      }
    } catch {
      // Ignore.
    }
    try {
      this.box.on("resize", handler)
      boxOff = () => {
        try {
          this.box.off("resize", handler)
        } catch {
          // Ignore.
        }
      }
    } catch {
      // Ignore.
    }
    return () => {
      viewportOff?.()
      boxOff?.()
    }
  }
}

function safeNumber(read: () => number, fallback: number): number {
  try {
    const value = read()
    return typeof value === "number" && Number.isFinite(value) ? value : fallback
  } catch {
    return fallback
  }
}

function safeString(read: () => string): string {
  try {
    const value = read()
    return typeof value === "string" ? value : ""
  } catch {
    return ""
  }
}