import type {
  BoxOptions,
  BoxRenderable,
  CliRenderer,
  MouseEvent,
  OptimizedBuffer,
  Renderable,
  TextAttributes,
} from "@opentui/core"
import type { RailControl, RailInteraction } from "../types.js"
import type { RailView } from "./render.js"
import { drawRail } from "./render.js"

export interface RailCore {
  readonly BoxRenderable: new (context: CliRenderer, options: BoxOptions) => BoxRenderable
  readonly TextAttributes: typeof TextAttributes
}

export interface OverlayHandlers {
  readonly onPress: (row: number, event: MouseEvent) => void
  readonly onDrag: (row: number, event: MouseEvent) => void
  readonly onRelease: (event: MouseEvent) => void
  readonly onScroll: (delta: number, event: MouseEvent) => void
  /** `row` is undefined when the pointer leaves the rail. */
  readonly onHover: (row: number | undefined, event?: MouseEvent) => void
}

export interface OverlayGeometry {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export interface OverlayStats {
  readonly renderCalls: number
  readonly lastRenderAt: number
  readonly mounted: boolean
  readonly visible: boolean
  readonly paintFailures: number
}

const NODE_ID = "plugin.session-rail.overlay"

export class RailOverlay {
  private readonly renderer: CliRenderer
  private readonly core: RailCore
  private readonly handlers: OverlayHandlers
  private node: BoxRenderable | undefined
  private view: RailView | undefined
  private geometry: OverlayGeometry | undefined
  private localX = Number.NaN
  private localY = Number.NaN
  private renderCalls = 0
  private lastRenderAt = 0
  private paintFailures = 0
  private pressed = false
  private hoverRow: number | undefined
  private teardown = false

  constructor(renderer: CliRenderer, core: RailCore, handlers: OverlayHandlers) {
    this.renderer = renderer
    this.core = core
    this.handlers = handlers
  }

  /**
   * Attach the rail under `parent` (the transcript's own container when the
   * controller knows it).
   *
   * OpenTUI orders `zIndex` only between siblings inside one stacking context,
   * not globally. A rail added straight to `renderer.root` is a sibling of the
   * host's app root, so its zIndex of 1 paints it above every toast, dialog and
   * completion popup nested inside that root. Sharing the transcript's parent
   * keeps the rail above the transcript but below those host layers, because it
   * now lives in the same stacking context as the transcript.
   */
  mount(parent?: Renderable): boolean {
    const target = parent ?? this.renderer.root
    const existing = this.node
    if (existing && !existing.isDestroyed) {
      if (existing.parent === target && this.isAttached(existing)) return true
      // The transcript can be rebuilt on a route change. Moving the node keeps
      // its listeners and frame buffer and puts it beside the new transcript.
      if (existing.parent && existing.parent !== target) {
        try {
          existing.parent.remove(existing)
          target.add(existing)
          this.requestRender()
          return true
        } catch {
          // Fall through and rebuild under the target.
        }
      }
      try {
        existing.destroy()
      } catch {
        // Ignore.
      }
      this.node = undefined
    }
    try {
      const Box = this.core.BoxRenderable
      const node = new Box(this.renderer, {
        id: NODE_ID,
        position: "absolute",
        left: 0,
        top: 0,
        width: 0,
        height: 0,
        zIndex: 1,
        focusable: false,
        buffered: true,
        shouldFill: true,
        visible: false,
        backgroundColor: "#000000",
      })
      node.selectable = false
      node.renderAfter = (buffer) => this.paint(buffer)
      node.onMouseDown = (event) => {
        this.pressed = true
        this.dispatch(this.handlers.onPress, event)
      }
      node.onMouseMove = (event) => this.hover(event)
      node.onMouseOver = (event) => this.hover(event)
      node.onMouseOut = (event) => this.leave(event)
      node.onMouseDrag = (event) => this.dispatch(this.handlers.onDrag, event)
      node.onMouseUp = (event) => this.release(event)
      node.onMouseDragEnd = (event) => this.release(event)
      node.onMouseScroll = (event) => this.handlers.onScroll(event.scroll?.delta ?? 0, event)
      target.add(node)
      this.node = node
      this.requestRender()
      return true
    } catch {
      this.node = undefined
      return false
    }
  }

  update(view: RailView, geometry: OverlayGeometry, active: boolean): void {
    this.view = view
    const node = this.node
    if (!node || node.isDestroyed) return

    // `geometry` is in screen cells. The node is positioned inside its parent,
    // so translate through the parent's screen origin. That origin can move
    // (sidebar toggles, resize) without the rail rect changing, so it is read on
    // every update instead of only when the rect differs.
    const parent = node.parent
    const localX = geometry.x - Math.trunc(parent?.screenX ?? 0)
    const localY = geometry.y - Math.trunc(parent?.screenY ?? 0)
    if (!this.geometry || !sameGeometry(this.geometry, geometry) || this.localX !== localX || this.localY !== localY) {
      this.geometry = geometry
      this.localX = localX
      this.localY = localY
      try {
        node.left = localX
        node.top = localY
        node.width = geometry.width
        node.height = geometry.height
      } catch {
        return
      }
    }

    const visible = active && geometry.width > 0 && geometry.height > 0
    try {
      if (node.visible !== visible) node.visible = visible
      const background = view.theme.background
      if (!sameColor(node.backgroundColor, background)) node.backgroundColor = background
    } catch {
      return
    }

    // The view carries scroll-dependent state (thumb, current marker, marker
    // rows) that is not part of the geometry, so a new view always needs a
    // repaint. The repaint itself must not be gated on our own dirty flag:
    // BoxRenderable.renderSelf clears the node's frame buffer to its background
    // before renderAfter runs, so a paint that skips writing cells leaves the
    // rail blank for that frame. OpenTUI repaints frames for its own reasons
    // (cursor blink, animations, host layout), which made a dirty-gated paint
    // blink at the host's frame rate.
    this.requestRender()
  }

  hide(): void {
    this.pressed = false
    this.clearHover()
    try {
      if (this.node && !this.node.isDestroyed) {
        this.node.visible = false
        this.node.requestRender()
      }
    } catch {
      // Ignore a destroyed node.
    }
  }

  requestRender(): void {
    try {
      this.node?.requestRender()
    } catch {
      // Ignore a destroyed node.
    }
  }

  /**
   * Update only the hover/press state and repaint. Pointer movement must not
   * re-run the controller sync (locator, calibration, message scan); it changes
   * nothing but the paint.
   */
  setInteraction(interaction: RailInteraction): void {
    const view = this.view
    if (!view) return
    if (sameInteraction(view.interaction, interaction)) return
    this.view = { ...view, interaction }
    this.requestRender()
  }

  stats(): OverlayStats {
    return {
      renderCalls: this.renderCalls,
      lastRenderAt: this.lastRenderAt,
      mounted: Boolean(this.node && !this.node.isDestroyed),
      visible: Boolean(this.node && !this.node.isDestroyed && this.node.visible),
      paintFailures: this.paintFailures,
    }
  }

  nodeID(): string {
    return NODE_ID
  }

  destroy(): void {
    const node = this.node
    this.pressed = false
    this.teardown = true
    this.clearHover()
    this.node = undefined
    this.view = undefined
    this.geometry = undefined
    if (!node) return
    try {
      node.destroy()
    } catch {
      // A node destroyed by the host is already gone.
    }
  }

  private isAttached(node: Renderable): boolean {
    let cursor: Renderable | null = node
    let depth = 0
    while (cursor && depth < 64) {
      if (cursor === this.renderer.root) return true
      cursor = cursor.parent
      depth++
    }
    return false
  }

  private dispatch(handler: (row: number, event: MouseEvent) => void, event: MouseEvent): void {
    const node = this.node
    if (!node || node.isDestroyed || !node.visible) return
    const row = Math.floor(event.y - node.screenY)
    handler(row, event)
  }

  private hover(event: MouseEvent): void {
    const node = this.node
    if (!node || node.isDestroyed || !node.visible) return
    const row = Math.floor(event.y - node.screenY)
    if (row === this.hoverRow) return
    this.hoverRow = row
    this.handlers.onHover(row, event)
  }

  private leave(event?: MouseEvent): void {
    if (this.hoverRow === undefined) return
    this.hoverRow = undefined
    this.handlers.onHover(undefined, event)
  }

  private clearHover(): void {
    if (this.hoverRow === undefined) return
    this.hoverRow = undefined
    // During teardown the controller is being disposed too; do not call back.
    if (!this.teardown) this.handlers.onHover(undefined)
  }

  private release(event: MouseEvent): void {
    if (!this.pressed) return
    this.pressed = false
    this.handlers.onRelease(event)
  }

  private paint(buffer: OptimizedBuffer): void {
    const node = this.node
    const view = this.view
    if (!node || !view) return
    const frameBuffer = (node as unknown as { frameBuffer?: unknown }).frameBuffer
    const local = frameBuffer !== undefined && frameBuffer === buffer
    const offsetX = local ? 0 : Math.trunc(node.screenX)
    const offsetY = local ? 0 : Math.trunc(node.screenY)

    try {
      drawRail(buffer, { ...view, bold: this.core.TextAttributes.BOLD }, offsetX, offsetY)
      this.renderCalls++
      this.lastRenderAt = Date.now()
      this.paintFailures = 0
    } catch {
      // A single failed paint must not affect the host. Three in a row hides the
      // rail so a broken theme/token cannot keep throwing every frame.
      this.paintFailures++
      if (this.paintFailures >= 3) this.hide()
    }
  }
}

function sameGeometry(left: OverlayGeometry, right: OverlayGeometry): boolean {
  return (
    left.x === right.x && left.y === right.y && left.width === right.width && left.height === right.height
  )
}

function sameControl(left: RailControl | undefined, right: RailControl | undefined): boolean {
  if (left === undefined || right === undefined) return left === right
  if (left.kind !== right.kind) return false
  if (left.kind === "thumb" || right.kind === "thumb") return left.kind === right.kind
  return left.id === right.id
}

function sameInteraction(left: RailInteraction | undefined, right: RailInteraction): boolean {
  if (left === undefined) return right.hover === undefined && right.pressed === undefined
  return sameControl(left.hover, right.hover) && sameControl(left.pressed, right.pressed)
}

function sameColor(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (!left || !right || typeof left !== "object" || typeof right !== "object") return false
  const a = left as { toInts?: () => number[] }
  const b = right as { toInts?: () => number[] }
  if (typeof a.toInts !== "function" || typeof b.toInts !== "function") return false
  const leftInts = a.toInts()
  const rightInts = b.toInts()
  return leftInts.every((value, index) => value === rightInts[index])
}
