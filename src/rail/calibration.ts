import type { ContentAnchor, MountedRow } from "../types.js"

/**
 * Content-space calibration gathered from rows the host currently has mounted.
 *
 * `contentY` is stable while messages append below the anchor, even though the
 * content height grows. A resize that rewraps earlier rows, a compaction, a
 * fork or a revert invalidates the table and it is rebuilt on the next sync.
 */
export class Calibration {
  private readonly anchors = new Map<string, ContentAnchor>()
  private readonly messageStarts = new Map<string, number>()
  private signature = ""
  private contentWidth = -1
  private observedRows = 0
  private readonly observedRowIDs = new Set<string>()

  observe(rows: readonly MountedRow[], signature: string, contentWidth: number): boolean {
    let cleared = false
    if (signature !== this.signature || contentWidth !== this.contentWidth) {
      this.reset()
      this.signature = signature
      this.contentWidth = contentWidth
      cleared = true
    }

    for (const row of rows) {
      const known = this.anchors.get(row.rowID)
      // A different content y for the same row means older content moved:
      // history was prepended, or layout reflowed. Restart from this frame.
      if (known && Math.abs(known.contentY - row.contentY) > 2) {
        const currentSignature = this.signature
        const currentWidth = this.contentWidth
        this.reset()
        this.signature = currentSignature
        this.contentWidth = currentWidth
        cleared = true
      }
      this.anchors.set(row.rowID, { contentY: row.contentY, height: row.height })
      this.observedRowIDs.add(row.rowID)
      this.observedRows++

      const previous = this.messageStarts.get(row.messageID)
      if (previous === undefined || row.contentY < previous) {
        this.messageStarts.set(row.messageID, row.contentY)
      }
    }

    if (this.anchors.size > 6000) {
      const signatureNow = this.signature
      const widthNow = this.contentWidth
      this.reset()
      this.signature = signatureNow
      this.contentWidth = widthNow
      cleared = true
    }
    return cleared
  }

  reset(): void {
    this.anchors.clear()
    this.messageStarts.clear()
    this.observedRows = 0
    this.observedRowIDs.clear()
  }

  messageStart(messageID: string): number | undefined {
    return this.messageStarts.get(messageID)
  }

  partAnchor(rowID: string): ContentAnchor | undefined {
    return this.anchors.get(rowID)
  }

  stats(): { anchors: number; messages: number; rows: number; uniqueRows: number } {
    return {
      anchors: this.anchors.size,
      messages: this.messageStarts.size,
      rows: this.observedRows,
      uniqueRows: this.observedRowIDs.size,
    }
  }
}