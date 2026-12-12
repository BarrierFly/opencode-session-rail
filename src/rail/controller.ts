import type { Context } from "@opencode/plugin/tui/context"
import type { RailView } from "./render.js"
import type { DiagnosticsSnapshot, JumpDiagnostic } from "../diagnose.js"
import type {
  Marker,
  RailConfig,
  RailControl,
  RailInteraction,
  RailMemory,
  RailTick,
  ThumbGeometry,
  TranscriptRect,
  TranscriptScroll,
} from "../types.js"
import { describeConfig } from "../config.js"
import { formatDiagnostics } from "../diagnose.js"
import { locateTranscript, type LocateResult } from "../host/locate.js"
import { TranscriptHost } from "../host/transcript.js"
import { executeJump } from "../jump/execute.js"
import { Calibration } from "./calibration.js"
import { resolveRailRect, type RailRect } from "./geometry.js"
import { controlAtRail, dragThumbTop, hitTestRail, thumbScrollTop, trackGrabOffset } from "./input.js"
import { buildMarkers, type MarkerMessage } from "./markers.js"
import { RailOverlay, type OverlayGeometry, type RailCore } from "./overlay.js"
import { currentMarkerIndex, projectMarkers, projectThumb, rowToContentY } from "./projection.js"
import { mixColor, type RailTheme } from "./render.js"

export interface RailControllerOptions {
  readonly context: Context
  readonly config: RailConfig
  readonly core: RailCore
  readonly calibration: Calibration
  readonly memory: RailMemory
  readonly enabled: () => boolean
  readonly setEnabled: (value: boolean) => void
}

export class RailController {
  private readonly context: Context
  private readonly config: RailConfig
  private readonly core: RailCore
  private readonly setStateEnabled: (value: boolean) => void
  private readonly calibration: Calibration
  private readonly memory: RailMemory
  private readonly overlay: RailOverlay

  private host: TranscriptHost | undefined
  private hostOffs: Array<() => void> = []
  private rendererOffs: Array<() => void> = []
  private tickOff: (() => void) | undefined
  private dataOff: (() => void) | undefined

  private enabledValue = true
  private sessionID: string | undefined
  private messages: MarkerMessage[] = []
  private order = new Map<string, number>()
  private markers: Marker[] = []
  private markersByID = new Map<string, Marker>()
  private ticks: RailTick[] = []
  private thumb: ThumbGeometry = { top: 0, height: 1 }
  private currentIndex = -1
  private lastRect: TranscriptRect | undefined
  private lastRailRect: RailRect | undefined
  private lastScroll: TranscriptScroll | undefined

  private messageSignature = ""
  private lastMessageIDs: string[] = []
  private lastLocateAt = 0
  private lastLocate: LocateResult | undefined
  private syncCount = 0
  private lastSyncAt = 0
  private lastError: string | undefined
  private lastJump: JumpDiagnostic | undefined
  private keymapConflicts: string[] = []
  private autoEnableState = "idle"
  private autoEnableAttempted = false
  private nativeDisabled = false
  private autoEnableRequestedAt = 0
  private autoEnableTimer: ReturnType<typeof setTimeout> | undefined
  private toasted = new Set<string>()
  private syncedSessions = new Set<string>()
  private scheduled = false
  private syncTimer: ReturnType<typeof setTimeout> | undefined
  private disposed = false
  private drag:
    | {
        readonly grabOffset: number
        /** Marker on the pressed row; jumped to if the press never becomes a drag. */
        readonly pendingMarker?: Marker
        moved: boolean
        active: boolean
      }
    | undefined
  private hoverRow: number | undefined
  private pressedControl: RailControl | undefined
  private jumpToken = { cancelled: false }

  constructor(options: RailControllerOptions) {
    this.context = options.context
    this.config = options.config
    this.core = options.core
    this.setStateEnabled = options.setEnabled
    this.calibration = options.calibration
    this.memory = options.memory
    this.sessionID = options.memory.sessionID()
    this.messageSignature = options.memory.messageSignature()
    this.lastMessageIDs = [...options.memory.lastMessageIDs()]
    this.enabledValue = options.enabled()
    this.overlay = new RailOverlay(options.context.renderer, options.core, {
      onPress: (row) => this.onPress(row),
      onDrag: (row) => this.onDrag(row),
      onRelease: () => this.onRelease(),
      onScroll: (delta) => this.onScroll(delta),
      onHover: (row) => this.onHover(row),
    })
  }

  start(): void {
    this.overlay.mount()
    this.computeKeymapConflicts()
    this.sync()

    const renderer = this.context.renderer
    const onResize = () => {
      this.drag = undefined
      this.resetPointer()
      this.calibration.reset()
      this.scheduleSync()
    }
    const onTheme = () => this.scheduleSync()
    try {
      renderer.on("resize", onResize)
      this.rendererOffs.push(() => renderer.off("resize", onResize))
    } catch {
      // Ignore.
    }
    try {
      renderer.on("theme_mode", onTheme)
      this.rendererOffs.push(() => renderer.off("theme_mode", onTheme))
    } catch {
      // Ignore.
    }

    try {
      this.tickOff = renderer.onAnimationTick(2, () => this.scheduleSync())
    } catch {
      this.tickOff = undefined
    }

    try {
      this.dataOff = this.context.data.listen(({ details }) => {
        // Streaming emits many session events. Batch them instead of rebuilding
        // markers and repainting on every single one.
        if (details.type.startsWith("session.") || details.type.startsWith("plugin.")) this.scheduleSync(80)
      })
    } catch {
      this.dataOff = undefined
    }

    if (this.config.debug) {
      const summary = describeConfig(this.config)
      console.debug("[session-rail] started", { placement: this.config.placement, width: this.config.width, ...(summary ? { config: summary } : {}) })
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.jumpToken.cancelled = true
    if (this.autoEnableTimer !== undefined) {
      clearTimeout(this.autoEnableTimer)
      this.autoEnableTimer = undefined
    }
    if (this.syncTimer !== undefined) {
      clearTimeout(this.syncTimer)
      this.syncTimer = undefined
    }
    this.dropHost()
    for (const off of this.rendererOffs.splice(0)) off()
    this.tickOff?.()
    this.tickOff = undefined
    this.dataOff?.()
    this.dataOff = undefined
    this.overlay.destroy()
  }

  scheduleSync(delayMs = 0): void {
    if (this.disposed) return
    if (delayMs > 0) {
      if (this.syncTimer !== undefined) return
      this.syncTimer = setTimeout(() => {
        this.syncTimer = undefined
        this.sync()
      }, delayMs)
      return
    }
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      this.sync()
    })
  }

  toggle(): void {
    this.setEnabled(!this.enabledValue)
  }

  setEnabled(value: boolean): void {
    if (this.enabledValue === value) return
    this.enabledValue = value
    this.setStateEnabled(value)
    if (value) {
      this.scheduleSync()
      this.toast("Session rail shown", "success")
    } else {
      this.overlay.hide()
      this.toast("Session rail hidden", "info")
    }
  }

  next(): void {
    const host = this.host
    if (!host || !this.enabledValue) return this.notReady()
    if (this.markers.length === 0) return this.toast("No prompt markers in this session yet", "info")
    const current = this.current()
    const target = current < 0 ? 0 : current + 1
    if (target >= this.markers.length) return this.toast("Already at the last prompt", "info")
    this.jumpToMarker(this.markers[target]!)
  }

  previous(): void {
    const host = this.host
    if (!host || !this.enabledValue) return this.notReady()
    if (this.markers.length === 0) return this.toast("No prompt markers in this session yet", "info")
    const current = this.current()
    if (current <= 0) return this.toast("Already at the first prompt", "info")
    this.jumpToMarker(this.markers[current - 1]!)
  }

  async outline(): Promise<void> {
    if (!this.host || !this.enabledValue) return this.notReady()
    const prompts = this.markers.filter((marker) => marker.kind === "user")
    if (prompts.length === 0) {
      this.toast("No user prompts in this session yet", "info")
      return
    }
    const current = this.current()
    const currentMarker = current >= 0 ? this.markers[current] : undefined
    const options = prompts.map((marker, index) => ({
      title: marker.title || `Prompt ${index + 1}`,
      value: marker.id,
      description: `#${index + 1}`,
    }))
    let selected: string | undefined
    try {
      selected = await this.context.ui.dialog.select({
        title: "Session rail — jump to prompt",
        placeholder: "Search prompts",
        options,
        current: currentMarker?.kind === "user" ? currentMarker.id : undefined,
        search: (query, filtered) =>
          query.trim().length === 0
            ? filtered
            : filtered.filter((option) => option.title.toLowerCase().includes(query.trim().toLowerCase())),
      })
    } catch {
      return
    }
    if (!selected) return
    const marker = this.markersByID.get(selected)
    if (marker) this.jumpToMarker(marker)
  }

  jumpLatest(): void {
    if (!this.host) return this.notReady()
    if (this.canDispatch("session.last")) {
      try {
        this.context.keymap.dispatch("session.last")
        this.scheduleSync()
        return
      } catch {
        // Fall through to the direct scroll.
      }
    }
    const host = this.host
    host.setSticky(true)
    host.scrollTo(host.scroll().height)
    this.scheduleSync()
  }

  async diagnose(): Promise<void> {
    this.computeKeymapConflicts()
    const snapshot = this.snapshot()
    const message = formatDiagnostics(snapshot)
    if (this.config.debug) console.debug("[session-rail] diagnostics\n" + message)
    try {
      await this.context.ui.dialog.alert({ title: "Session rail", message })
    } catch {
      this.toast(message.split("\n").slice(0, 3).join(" · "), "info")
    }
  }

  async runCommand(input: string | undefined): Promise<void> {
    const command = (input ?? "").trim().split(/\s+/)[0]?.toLowerCase() ?? ""
    switch (command) {
      case "toggle":
        this.toggle()
        return
      case "on":
        this.setEnabled(true)
        return
      case "off":
        this.setEnabled(false)
        return
      case "outline":
        await this.outline()
        return
      case "next":
        this.next()
        return
      case "prev":
      case "previous":
        this.previous()
        return
      case "latest":
        this.jumpLatest()
        return
      case "diagnose":
        await this.diagnose()
        return
      default:
        this.toast("Usage: /rail toggle|outline|next|prev|latest|diagnose", "info")
    }
  }

  private sync(): void {
    if (this.disposed) return
    this.syncCount++
    this.lastSyncAt = Date.now()
    try {
      this.syncInner()
      this.lastError = undefined
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      this.overlay.hide()
    }
  }

  private syncInner(): void {
    const route = this.context.ui.router.current()
    if (route.type !== "session") {
      this.leaveSession()
      this.overlay.hide()
      return
    }

    if (this.sessionID !== route.sessionID) this.changeSession(route.sessionID)
    if (!this.enabledValue) {
      this.overlay.hide()
      return
    }

    // The renderer root normally persists, but a hot reload or host route
    // rebuild can destroy our node. Re-create it if needed before drawing.
    this.ensureHost()
    // Mount beside the transcript, inside its stacking context, so host popups
    // (toasts, dialogs, completion) that live above that context also paint
    // above the rail. A node attached directly to renderer.root would win over
    // them because OpenTUI zIndex is scoped to siblings.
    this.mountOverlay()
    const host = this.host
    if (!host) {
      this.overlay.hide()
      return
    }

    const rect = host.rect()
    if (!rect) {
      this.dropHost()
      this.overlay.hide()
      return
    }

    this.lastRect = rect
    const railRect = resolveRailRect(rect, this.config.placement, this.config.width)
    this.lastRailRect = railRect
    this.maybeAutoEnable(rect, railRect)

    const scroll = host.scroll()
    this.lastScroll = scroll
    const rows = host.mountedRows()
    this.refreshMessages(route.sessionID)

    this.calibration.observe(rows, this.messageSignature, rect.width)
    this.markers = buildMarkers({
      messages: this.messages,
      calibration: this.calibration,
      contentHeight: scroll.height,
      mode: this.config.markers,
    })
    this.markersByID = new Map(this.markers.map((marker) => [marker.id, marker]))
    this.ticks = projectMarkers({
      height: railRect.height,
      contentHeight: scroll.height,
      markers: this.markers,
    })
    this.currentIndex = currentMarkerIndex({ markers: this.markers, scrollTop: scroll.top })
    this.thumb = projectThumb({
      height: railRect.height,
      contentHeight: scroll.height,
      viewportHeight: scroll.viewport,
      scrollTop: scroll.top,
    })
    // A thumb on content that fits would be a full-height bar covering every
    // marker, so it is hidden until there is something to scroll. Rendering,
    // hit testing and dragging all read the same value through thumbShown().
    const showThumb = this.thumbShown()

    const view: RailView = {
      width: railRect.width,
      height: railRect.height,
      ticks: this.ticks,
      currentIndex: this.currentIndex,
      thumb: this.thumb,
      showThumb,
      glyphs: this.config.glyphs,
      theme: this.theme(),
      bold: this.core.TextAttributes.BOLD,
      interaction: this.interaction(railRect),
    }
    const geometry: OverlayGeometry = {
      x: railRect.x,
      y: railRect.y,
      width: railRect.width,
      height: railRect.height,
    }
    this.overlay.update(view, geometry, true)

    if (this.config.debug) {
      console.debug("[session-rail] sync", {
        rows: rows.length,
        messages: this.messages.length,
        markers: this.markers.length,
        mode: railRect.mode,
        fallback: railRect.fallback,
      })
    }
  }

  private ensureHost(): void {
    if (this.nativeDisabled) return
    if (this.host?.ready) return
    this.dropHost()

    const now = Date.now()
    if (now - this.lastLocateAt < 750 && this.lastLocate) return
    this.lastLocateAt = now

    const result = locateTranscript(this.context.renderer)
    this.lastLocate = result

    if (this.config.disableWhenNativePresent && result.nativeRail) {
      this.nativeDisabled = true
      this.toastOnce("native-rail", "A native session rail is present; opencode-session-rail disabled itself", "warning")
      return
    }

    if (!result.transcript) {
      this.toastOnce(
        "not-found",
        "Session rail could not find the transcript on this screen; it will retry automatically",
        "warning",
      )
      return
    }

    const host = new TranscriptHost(result.transcript.box)
    this.host = host
    this.autoEnableRequestedAt = 0
    this.autoEnableState = "idle"
    this.hostOffs.push(host.onScroll(() => this.scheduleSync()))
    this.hostOffs.push(
      host.onResize(() => {
        this.drag = undefined
        this.resetPointer()
        this.scheduleSync()
      }),
    )
  }

  private dropHost(): void {
    for (const off of this.hostOffs.splice(0)) off()
    this.host = undefined
  }

  /** Keep the overlay beside the current transcript, falling back to the root. */
  private mountOverlay(): void {
    try {
      this.overlay.mount(this.host?.box.parent ?? undefined)
    } catch {
      this.overlay.mount()
    }
  }

  private changeSession(sessionID: string): void {
    this.sessionID = sessionID
    this.memory.rememberSession(sessionID)
    this.jumpToken.cancelled = true
    this.dropHost()
    this.calibration.reset()
    this.messages = []
    this.order = new Map()
    this.markers = []
    this.markersByID = new Map()
    this.ticks = []
    this.currentIndex = -1
    this.thumb = { top: 0, height: 1 }
    this.lastRect = undefined
    this.lastRailRect = undefined
    this.lastScroll = undefined
    this.messageSignature = ""
    this.lastMessageIDs = []
    this.memory.rememberMessages("", [])
    this.lastLocateAt = 0
    this.lastLocate = undefined
    this.autoEnableRequestedAt = 0
    this.autoEnableState = "idle"
    this.toasted.clear()
    this.drag = undefined
    this.resetPointer()
  }

  private leaveSession(): void {
    if (this.sessionID === undefined) return
    this.sessionID = undefined
    this.memory.rememberSession(undefined)
    this.memory.rememberMessages("", [])
    this.jumpToken.cancelled = true
    this.dropHost()
    this.messages = []
    this.markers = []
    this.markersByID = new Map()
    this.ticks = []
    this.currentIndex = -1
    this.thumb = { top: 0, height: 1 }
    this.lastRect = undefined
    this.lastRailRect = undefined
    this.lastScroll = undefined
    this.lastMessageIDs = []
    this.messageSignature = ""
    this.lastLocate = undefined
    this.lastLocateAt = 0
    this.calibration.reset()
    this.drag = undefined
    this.resetPointer()
  }

  private refreshMessages(sessionID: string): void {
    let list: MarkerMessage[] = []
    try {
      list = (this.context.data.session.message.list(sessionID) ?? []) as unknown as MarkerMessage[]
    } catch {
      list = []
    }
    list = list.filter((message) => message && typeof message.id === "string" && message.id.length > 0)
    this.messages = list

    const ids = list.map((message) => message.id)
    const appendOnly =
      this.lastMessageIDs.length > 0 &&
      ids.length >= this.lastMessageIDs.length &&
      this.lastMessageIDs.every((id, index) => ids[index] === id)
    if (!appendOnly) this.messageSignature = ids.join("\u0001")
    this.lastMessageIDs = ids
    this.memory.rememberMessages(this.messageSignature, ids)
    this.order = new Map(ids.map((id, index) => [id, index]))

    if (list.length === 0 && !this.syncedSessions.has(sessionID)) {
      this.syncedSessions.add(sessionID)
      this.context.data.session.message
        .sync(sessionID)
        .then(() => this.scheduleSync())
        .catch(() => {
          // A slow or offline session simply leaves the rail without markers.
        })
    }
  }

  private maybeAutoEnable(rect: TranscriptRect, railRect: RailRect): void {
    if (railRect.height <= 0) {
      this.autoEnableState = "inactive"
      return
    }
    if (!this.config.autoEnableScrollbar || this.config.placement !== "gutter") {
      this.autoEnableState = "disabled"
      return
    }
    if (!railRect.fallback || rect.scrollBar.visible || rect.paddingRight >= this.config.width) {
      if (this.autoEnableRequestedAt !== 0) {
        this.autoEnableRequestedAt = 0
        this.toastOnce(
          "auto-enable-on",
          "Session scrollbar enabled for the rail gutter. Turn off autoEnableScrollbar to keep it off.",
          "info",
        )
      }
      this.autoEnableState = "available"
      return
    }

    if (!this.autoEnableAttempted) {
      this.autoEnableAttempted = true
      if (!this.canDispatch("session.toggle.scrollbar")) {
        this.autoEnableState = "unavailable"
        this.toastOnce(
          "auto-enable-unavailable",
          "No scrollbar gutter and the host toggle is unreachable; the rail falls back to the last column",
          "warning",
        )
        return
      }
      this.autoEnableState = "requesting"
      this.autoEnableRequestedAt = Date.now()
      try {
        this.context.keymap.dispatch("session.toggle.scrollbar")
      } catch {
        this.autoEnableState = "unavailable"
        this.autoEnableRequestedAt = 0
      }
      if (this.autoEnableTimer !== undefined) clearTimeout(this.autoEnableTimer)
      this.autoEnableTimer = setTimeout(() => {
        this.autoEnableTimer = undefined
        this.scheduleSync()
      }, 450)
      return
    }

    if (this.autoEnableRequestedAt !== 0) {
      if (Date.now() - this.autoEnableRequestedAt > 700) {
        this.autoEnableRequestedAt = 0
        this.autoEnableState = "unavailable"
        this.toastOnce(
          "auto-enable-failed",
          "The host did not open a scrollbar gutter; the rail is drawn over the last column",
          "warning",
        )
      } else {
        this.autoEnableState = "requesting"
      }
      return
    }
    this.autoEnableState = "unavailable"
  }

  private onPress(row: number): void {
    if (!this.config.clickToJump || !this.host) return
    if (!this.lastRailRect) return
    const hit = hitTestRail({
      row,
      height: this.lastRailRect.height,
      ticks: this.ticks,
      thumb: this.thumb,
      showThumb: this.thumbShown(),
    })
    if (!hit) {
      this.pressedControl = undefined
      return
    }
    // Freeze the pressed control at press time. A thumb or track press becomes a
    // thumb drag, so it highlights the thumb even when the pointer leaves the
    // rail; a marker press keeps its own highlight until release.
    this.pressedControl = hit.type === "marker" ? { kind: "marker", id: hit.tick.id } : { kind: "thumb" }
    this.overlay.setInteraction(this.interaction(this.lastRailRect))

    if (hit.type === "thumb") {
      // A marker on this row still jumps on a plain click. Moving the pointer
      // turns the press into a thumb drag instead, so the bar is both complete
      // and grabbable without losing the marker.
      const marker = hit.marker ? this.markersByID.get(hit.marker.tick.id) : undefined
      this.drag = {
        grabOffset: hit.grabOffset,
        ...(marker === undefined ? {} : { pendingMarker: marker }),
        moved: false,
        active: true,
      }
      this.host.setSticky(false)
      this.scheduleSync()
      return
    }
    if (hit.type === "marker") {
      const marker = this.markersByID.get(hit.tick.id)
      if (marker) void this.jumpToMarker(marker)
      return
    }

    // Track press: jump proportionally to the pressed row, then keep the press
    // alive as a drag so the user can hold the button and keep scrubbing.
    const height = this.lastRailRect.height
    const contentHeight = this.lastScroll?.height ?? 0
    const viewportHeight = this.lastScroll?.viewport ?? 0
    this.drag = {
      grabOffset: trackGrabOffset({ row: hit.row, height, contentHeight, viewportHeight }),
      moved: true,
      active: true,
    }
    this.host.setSticky(false)
    this.host.scrollTo(rowToContentY({ height, contentHeight, row: hit.row }))
    this.settleSticky()
    this.scheduleSync()
  }

  private onDrag(row: number): void {
    const drag = this.drag
    if (!drag?.active || !this.host || !this.lastRailRect) return
    drag.moved = true
    if (!this.lastScroll) return
    const newTop = dragThumbTop({
      row,
      grabOffset: drag.grabOffset,
      height: this.lastRailRect.height,
      thumbHeight: this.thumb.height,
    })
    const top = thumbScrollTop({
      newTop,
      height: this.lastRailRect.height,
      thumbHeight: this.thumb.height,
      contentHeight: this.lastScroll.height,
      viewportHeight: this.lastScroll.viewport,
    })
    this.host.setSticky(false)
    this.host.scrollTo(top)
    this.overlay.setInteraction(this.interaction(this.lastRailRect))
    this.scheduleSync()
  }

  private onRelease(): void {
    const drag = this.drag
    this.drag = undefined
    this.pressedControl = undefined
    this.overlay.setInteraction(this.interaction(this.lastRailRect))
    if (!drag?.active) return
    if (!drag.moved && drag.pendingMarker) {
      // Plain click on a marker drawn under the thumb.
      void this.jumpToMarker(drag.pendingMarker)
      return
    }
    if (!this.host) return
    this.settleSticky()
    this.scheduleSync()
  }

  private onHover(row: number | undefined): void {
    this.hoverRow = row
    // Pointer state only changes the paint. Repaint through the overlay instead
    // of syncing, which would re-run the locator, calibration and message scan.
    this.overlay.setInteraction(this.interaction(this.lastRailRect))
  }

  private interaction(railRect: RailRect | undefined): RailInteraction {
    if (!railRect) return {}
    const control = (row: number | undefined): RailControl | undefined => {
      if (row === undefined || row < 0 || row >= railRect.height) return undefined
      return controlAtRail({
        row,
        height: railRect.height,
        ticks: this.ticks,
        thumb: this.thumb,
        showThumb: this.thumbShown(),
      })
    }
    const hover = control(this.hoverRow)
    const pressed = this.pressedControl
    return {
      ...(hover === undefined ? {} : { hover }),
      ...(pressed === undefined ? {} : { pressed }),
    }
  }

  private resetPointer(): void {
    this.hoverRow = undefined
    this.pressedControl = undefined
  }

  private onScroll(delta: number): void {
    const host = this.host
    if (!host) return
    const scroll = host.scroll()
    const atBottom = scroll.top + scroll.viewport >= scroll.height - 1
    if (delta < 0 || !atBottom) host.setSticky(false)
    host.scrollBy(delta)
    this.settleSticky()
    this.scheduleSync()
  }

  /** Mirror the host's own rule: sticky only at the bottom, checked after layout. */
  private settleSticky(): void {
    const host = this.host
    if (!host) return
    void host.afterLayout().then(() => {
      if (this.host !== host || !host.ready) return
      const scroll = host.scroll()
      host.setSticky(scroll.top + scroll.viewport >= scroll.height - 1)
    })
  }

  private async jumpToMarker(marker: Marker): Promise<void> {
    const host = this.host
    if (!host) return this.notReady()
    this.jumpToken.cancelled = true
    const token = { cancelled: false }
    this.jumpToken = token
    host.setSticky(false)

    try {
      const targetRowID =
        marker.partID !== undefined
          ? `session-part:${marker.messageID}:${marker.partID}`
          : marker.kind === "user"
            ? marker.messageID
            : undefined

      const result = await executeJump({
        host,
        order: this.order,
        targetMessageID: marker.messageID,
        ...(targetRowID === undefined ? {} : { targetRowID }),
        align: this.config.jumpAlign,
        fallbackContentY: marker.contentY,
        isCancelled: () => token.cancelled || this.disposed,
      })

      this.lastJump = {
        ok: result.ok,
        approximate: result.approximate,
        steps: result.steps,
        ...(result.reason === undefined ? {} : { reason: result.reason }),
        at: Date.now(),
      }

      if (result.reason === "cancelled") return
      if (!result.ok) {
        const message =
          result.reason === "unknown-target"
            ? "That message is not in the synced session data"
            : result.reason === "reveal-failed"
              ? "The target row could not be revealed"
              : result.reason === "not-ready" || result.reason === "empty-transcript"
                ? "The transcript is not ready to jump yet"
                : "Jumped approximately; the exact message is not mounted yet"
        this.toastOnce(`jump-${result.reason ?? "failed"}`, message, result.approximate ? "warning" : "error")
      }
      this.scheduleSync()
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error)
      this.toastOnce("jump-failed", "The jump failed; the transcript may have changed", "warning")
      this.scheduleSync()
    }
  }

  private current(): number {
    if (!this.host) return -1
    return currentMarkerIndex({ markers: this.markers, scrollTop: this.host.scroll().top })
  }

  /**
   * The thumb is meaningful only when the content is taller than the viewport.
   * On a session that fits, a full-height bar would cover every marker without
   * being able to move, so the rail shows the markers alone.
   */
  private thumbShown(): boolean {
    if (!this.config.showThumb) return false
    const scroll = this.lastScroll
    if (!scroll) return false
    return scroll.height > scroll.viewport
  }

  private theme(): RailTheme {
    const theme = this.context.theme
    const background = theme.background.base
    const scrollbar = theme.scrollbar.base
    const action = theme.text.action.primary.base
    // The current marker rests in the accent colour, so a glow equal to the
    // accent would be invisible on it. Prefer the theme's own hovered accent and
    // otherwise derive one that is clearly apart from both the accent and the
    // dim resting marker colour.
    const glow = theme.text.action.primary.hovered ?? mixColor(action, theme.text.base, 0.45)
    return {
      background,
      textBase: theme.text.base,
      textMuted: theme.text.muted,
      // Markers sit one step below the muted text so a hovered marker's glow is
      // clearly brighter than its resting state.
      markerMuted: mixColor(theme.text.muted, background, 0.35),
      textFaint: theme.text.faint,
      actionPrimary: action,
      scrollbar,
      glow,
      // The thumb is a wide solid glyph, so its whole bar can take the accent.
      thumbGlow: mixColor(scrollbar, glow, 0.55),
      pressed: mixColor(scrollbar, background, 0.35),
    }
  }

  private canDispatch(id: string): boolean {
    try {
      return this.context.keymap.commands().some((command) => {
        if (command.id !== id) return false
        if (command.enabled === undefined) return true
        if (typeof command.enabled === "boolean") return command.enabled
        try {
          return command.enabled()
        } catch {
          return false
        }
      })
    } catch {
      return false
    }
  }

  private computeKeymapConflicts(): void {
    const bindings = new Map<string, string>()
    for (const [name, binding] of Object.entries(this.config.keybinds)) {
      bindings.set(normalizeBinding(binding), name)
    }
    const conflicts: string[] = []
    try {
      for (const command of this.context.keymap.commands()) {
        if (!command.id || command.id.startsWith("rail.")) continue
        let shortcuts: readonly string[] = []
        try {
          shortcuts = this.context.keymap.shortcuts(command.id)
        } catch {
          shortcuts = []
        }
        for (const shortcut of shortcuts) {
          const name = bindings.get(normalizeBinding(shortcut))
          if (name) conflicts.push(`${command.id} uses ${name}=${shortcut}`)
        }
      }
    } catch {
      // The keymap may not be ready during early setup.
    }
    this.keymapConflicts = conflicts
  }

  private snapshot(): DiagnosticsSnapshot {
    const route = this.context.ui.router.current()
    const locate = this.lastLocate
    const overlay = this.overlay.stats()
    return {
      appVersion: this.context.app.version,
      channel: this.context.app.channel,
      ...(route.type === "session" ? { sessionID: route.sessionID } : {}),
      enabled: this.enabledValue,
      found: Boolean(this.host && locate?.transcript),
      ...(this.nativeDisabled ? { nativeRail: true } : {}),
      ...(locate?.transcript ? { score: locate.transcript.score, reasons: locate.transcript.reasons } : {}),
      ...(this.lastRect === undefined ? {} : { rect: this.lastRect }),
      ...(this.lastRailRect === undefined ? {} : { railRect: this.lastRailRect }),
      candidates: locate?.candidates ?? [],
      mountedRows: this.host?.mountedRows().length ?? 0,
      messages: this.messages.length,
      markers: this.markers.length,
      calibrated: this.calibration.stats(),
      overlay,
      keymapConflicts: this.keymapConflicts,
      config: describeConfig(this.config),
      autoEnable: this.autoEnableState,
      ...(this.lastError === undefined ? {} : { lastError: this.lastError }),
      ...(this.lastJump === undefined ? {} : { lastJump: this.lastJump }),
      lastSyncAt: this.lastSyncAt,
      syncCount: this.syncCount,
    }
  }

  private notReady(): void {
    this.toastOnce("not-ready", "Session rail is not active on this screen", "info")
  }

  private toast(message: string, variant: "info" | "success" | "warning" | "error"): void {
    try {
      this.context.ui.toast.show({ title: "Session rail", message, variant })
    } catch {
      // Ignore a closing TUI.
    }
  }

  private toastOnce(key: string, message: string, variant: "info" | "success" | "warning" | "error"): void {
    if (this.toasted.has(key)) return
    this.toasted.add(key)
    this.toast(message, variant)
  }
}

function normalizeBinding(value: string): string {
  return value.replace(/\s+/g, "").toLowerCase()
}