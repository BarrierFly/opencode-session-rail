import type { CandidateSummary } from "./host/locate.js"
import type { OverlayStats } from "./rail/overlay.js"
import type { RailRect } from "./rail/geometry.js"
import type { TranscriptRect } from "./types.js"

export interface JumpDiagnostic {
  readonly ok: boolean
  readonly approximate: boolean
  readonly steps: number
  readonly reason?: string
  readonly at: number
}

export interface DiagnosticsSnapshot {
  readonly appVersion: string
  readonly channel: string
  readonly sessionID?: string
  readonly enabled: boolean
  readonly found: boolean
  readonly nativeRail?: boolean
  readonly score?: number
  readonly reasons?: readonly string[]
  readonly rect?: TranscriptRect
  readonly railRect?: RailRect
  readonly candidates: readonly CandidateSummary[]
  readonly mountedRows: number
  readonly messages: number
  readonly markers: number
  readonly calibrated: { anchors: number; messages: number; rows: number; uniqueRows: number }
  readonly overlay: OverlayStats
  readonly keymapConflicts: readonly string[]
  readonly config: string
  readonly autoEnable: string
  readonly lastError?: string
  readonly lastJump?: JumpDiagnostic
  readonly lastSyncAt: number
  readonly syncCount: number
}

export function formatDiagnostics(input: DiagnosticsSnapshot): string {
  const lines: string[] = []
  lines.push(`host: opencode ${input.appVersion} (${input.channel})`)
  lines.push(`session: ${input.sessionID ?? "<none>"}  rail: ${input.enabled ? "enabled" : "disabled"}`)

  if (input.found) {
    const score = input.score ?? 0
    const reasons = input.reasons?.length ? ` [${input.reasons.join(", ")}]` : ""
    lines.push(`transcript: found score=${score}${reasons}`)
  } else if (input.nativeRail) {
    lines.push("transcript: native session rail detected; plugin disabled itself")
  } else {
    lines.push("transcript: not found")
  }

  if (input.rect) {
    const rect = input.rect
    lines.push(
      `viewport: ${rect.screenX},${rect.screenY} ${rect.width}x${rect.height} gutter=${rect.paddingRight} bar=${rect.scrollBar.visible ? "visible" : "hidden"}`,
    )
  }
  if (input.railRect) {
    const rail = input.railRect
    lines.push(
      `rail: ${rail.mode}${rail.fallback ? " (fallback)" : ""} ${rail.x},${rail.y} ${rail.width}x${rail.height}`,
    )
  }

  if (input.candidates.length > 0) {
    lines.push(`candidates: ${input.candidates.length} scrollbox(es)`)
    for (const candidate of input.candidates.slice(0, 4)) {
      const reasons = candidate.reasons.length ? ` [${candidate.reasons.join(", ")}]` : ""
      lines.push(`  - ${candidate.id} score=${candidate.score}${reasons}`)
    }
  }

  lines.push(`rows: ${input.mountedRows} mounted, ${input.messages} known messages, ${input.markers} markers`)
  const calibration = input.calibrated
  lines.push(
    `calibrated: ${calibration.messages} messages, ${calibration.anchors} rows (${calibration.uniqueRows} unique)`,
  )
  lines.push(
    `renderAfter: called ${input.overlay.renderCalls} times${input.overlay.lastRenderAt ? `, last ${Math.max(0, Date.now() - input.overlay.lastRenderAt)}ms ago` : ""}`,
  )
  lines.push(
    `overlay: mounted=${input.overlay.mounted} visible=${input.overlay.visible} paintFailures=${input.overlay.paintFailures}`,
  )
  lines.push(`keymap conflicts: ${input.keymapConflicts.length > 0 ? input.keymapConflicts.join(", ") : "none"}`)
  if (input.config) lines.push(`config: ${input.config}`)
  lines.push(`autoEnableScrollbar: ${input.autoEnable}`)
  if (input.lastJump) {
    const jump = input.lastJump
    lines.push(
      `last jump: ok=${jump.ok} approximate=${jump.approximate} steps=${jump.steps}${jump.reason ? ` reason=${jump.reason}` : ""}`,
    )
  }
  if (input.lastError) lines.push(`last error: ${input.lastError}`)
  lines.push(`sync: ${input.syncCount} runs, last ${Math.max(0, Date.now() - input.lastSyncAt)}ms ago`)
  return lines.join("\n")
}