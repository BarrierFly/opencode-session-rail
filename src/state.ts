import type { Context } from "@opencode/plugin/tui/context"
import type { Store } from "solid-js/store"
import { Calibration } from "./rail/calibration.js"
import type { RailMemory } from "./types.js"

export interface PersistedState {
  enabled: boolean
}

interface SharedMemory {
  calibration: Calibration
  sessionID: string | undefined
  messageSignature: string
  lastMessageIDs: string[]
}

export class PluginState implements RailMemory {
  readonly calibration: Calibration
  private readonly store: Store<PersistedState>
  private readonly update: (mutation: (draft: PersistedState) => void) => Promise<void>
  private readonly memory: Store<SharedMemory>
  private readonly updateMemory: (mutation: (draft: SharedMemory) => void) => void

  constructor(context: Context) {
    const [store, update] = context.storage.store<PersistedState>("state", {
      initial: { enabled: true },
    })
    this.store = store
    this.update = update

    // The memory store is shared by plugin generations, so calibration and the
    // last session signature survive a hot reload without being written to disk.
    const [memory, updateMemory] = context.storage.memory<SharedMemory>("calibration", {
      initial: { calibration: new Calibration(), sessionID: undefined, messageSignature: "", lastMessageIDs: [] },
    })
    this.memory = memory
    this.updateMemory = updateMemory
    this.calibration = memory.calibration
  }

  enabled(): boolean {
    try {
      const value = this.store.enabled
      return typeof value === "boolean" ? value : true
    } catch {
      return true
    }
  }

  setEnabled(value: boolean): void {
    this.update((draft) => {
      draft.enabled = value
    }).catch(() => {
      // Storage failures must not break the rail.
    })
  }

  toggle(): boolean {
    const next = !this.enabled()
    this.setEnabled(next)
    return next
  }

  sessionID(): string | undefined {
    try {
      const value = this.memory.sessionID
      return typeof value === "string" && value.length > 0 ? value : undefined
    } catch {
      return undefined
    }
  }

  messageSignature(): string {
    try {
      return typeof this.memory.messageSignature === "string" ? this.memory.messageSignature : ""
    } catch {
      return ""
    }
  }

  lastMessageIDs(): readonly string[] {
    try {
      return Array.isArray(this.memory.lastMessageIDs) ? [...this.memory.lastMessageIDs] : []
    } catch {
      return []
    }
  }

  rememberSession(sessionID: string | undefined): void {
    if (this.sessionID() === sessionID) return
    try {
      this.updateMemory((draft) => {
        draft.sessionID = sessionID
      })
    } catch {
      // Memory storage is an optimization; losing it only costs calibration.
    }
  }

  rememberMessages(signature: string, messageIDs: readonly string[]): void {
    if (this.messageSignature() === signature && sameIDs(this.lastMessageIDs(), messageIDs)) return
    try {
      this.updateMemory((draft) => {
        draft.messageSignature = signature
        draft.lastMessageIDs = [...messageIDs]
      })
    } catch {
      // Memory storage is an optimization; losing it only costs calibration.
    }
  }
}

function sameIDs(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index++) if (left[index] !== right[index]) return false
  return true
}