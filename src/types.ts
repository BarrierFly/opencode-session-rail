import type { ScrollBoxRenderable } from "@opentui/core"

export type Placement = "gutter" | "overlay"
export type MarkerMode = "user" | "turn" | "all"
export type JumpAlign = "start" | "nearest"

export interface Glyphs {
  readonly marker: string
  readonly markerCurrent: string
  readonly thumb: string
  readonly overflowUp: string
  readonly overflowDown: string
}

export interface Keybinds {
  readonly toggle: string
  readonly next: string
  readonly previous: string
  readonly outline: string
}

export interface RailConfig {
  readonly placement: Placement
  readonly width: number
  readonly markers: MarkerMode
  readonly showThumb: boolean
  readonly autoEnableScrollbar: boolean
  readonly clickToJump: boolean
  readonly jumpAlign: JumpAlign
  readonly glyphs: Glyphs
  readonly keybinds: Keybinds
  readonly debug: boolean
  readonly disableWhenNativePresent: boolean
  readonly ignoredOptions: readonly string[]
  readonly invalidOptions: readonly string[]
}

/** A message-level or part-level anchor in transcript content space. */
export interface ContentAnchor {
  readonly contentY: number
  readonly height: number
}

/** One row currently mounted by the host's transcript ScrollBox. */
export interface MountedRow {
  readonly rowID: string
  readonly messageID: string
  readonly partID?: string
  readonly screenY: number
  readonly height: number
  readonly contentY: number
}

export type MarkerKind = "user" | "turn" | "tool"

/** A clickable semantic marker. */
export interface Marker {
  readonly id: string
  readonly messageID: string
  readonly partID?: string
  readonly kind: MarkerKind
  readonly ordinal: number
  readonly contentY: number
  readonly title: string
}

export interface RailTick {
  readonly id: string
  readonly row: number
  readonly offscreen: "none" | "above" | "below"
}

export interface ThumbGeometry {
  readonly top: number
  readonly height: number
}

/** A control the pointer can hover or press on the rail. */
export type RailControl =
  | { readonly kind: "thumb" }
  | { readonly kind: "marker"; readonly id: string }

export interface RailInteraction {
  readonly hover?: RailControl
  readonly pressed?: RailControl
}

export interface RailViewport {
  readonly screenX: number
  readonly screenY: number
  readonly width: number
  readonly height: number
  readonly paddingRight: number
}

export interface RailScrollBar {
  readonly visible: boolean
  readonly screenX: number
  readonly width: number
}

export interface TranscriptRect extends RailViewport {
  readonly scrollBar: RailScrollBar
}

export interface TranscriptScroll {
  readonly top: number
  readonly height: number
  readonly viewport: number
}

export interface LocatedTranscript {
  readonly box: ScrollBoxRenderable
  readonly score: number
  readonly reasons: readonly string[]
}

/** Ephemeral state shared across plugin hot reloads through `storage.memory`. */
export interface RailMemory {
  sessionID(): string | undefined
  messageSignature(): string
  lastMessageIDs(): readonly string[]
  rememberSession(sessionID: string | undefined): void
  rememberMessages(signature: string, messageIDs: readonly string[]): void
}