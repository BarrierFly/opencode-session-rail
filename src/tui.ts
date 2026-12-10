import { Plugin } from "@opencode/plugin/tui"
import type { Context } from "@opencode/plugin/tui/context"
import { registerCommands } from "./commands.js"
import { parseConfig } from "./config.js"
import { RailController } from "./rail/controller.js"
import type { RailCore } from "./rail/overlay.js"
import { PluginState } from "./state.js"

export default Plugin.define({
  id: "session-rail.tui",
  async setup(context: Context) {
    const config = parseConfig(context.options as Readonly<Record<string, unknown>>)

    if (config.ignoredOptions.length > 0) {
      console.warn(`[session-rail] ignoring unknown options: ${config.ignoredOptions.join(", ")}`)
    }
    if (config.invalidOptions.length > 0) {
      console.warn(`[session-rail] invalid options fell back to defaults: ${config.invalidOptions.join(", ")}`)
    }

    let core: RailCore
    try {
      const module = await import("@opentui/core")
      core = module as unknown as RailCore
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error("[session-rail] cannot import @opentui/core from the host:", error)
      try {
        context.ui.toast.show({
          title: "Session rail",
          message: `OpenTUI core is unavailable (${message}); the rail is disabled`,
          variant: "error",
          duration: 6000,
        })
      } catch {
        // Ignore a closing TUI.
      }
      return () => {}
    }

    if (typeof core.BoxRenderable !== "function" || typeof core.TextAttributes?.BOLD !== "number") {
      try {
        context.ui.toast.show({
          title: "Session rail",
          message: "The host did not expose BoxRenderable; the rail is disabled",
          variant: "error",
          duration: 6000,
        })
      } catch {
        // Ignore.
      }
      return () => {}
    }

    let state: PluginState
    let controller: RailController
    try {
      state = new PluginState(context)
      controller = new RailController({
        context,
        config,
        core,
        calibration: state.calibration,
        memory: state,
        enabled: () => state.enabled(),
        setEnabled: (value) => state.setEnabled(value),
      })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error("[session-rail] setup failed:", error)
      try {
        context.ui.toast.show({
          title: "Session rail",
          message: `Setup failed (${message}); the rail is disabled`,
          variant: "error",
          duration: 6000,
        })
      } catch {
        // Ignore.
      }
      return () => {}
    }

    try {
      registerCommands(context, controller, config)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.error("[session-rail] failed to register commands:", error)
      try {
        context.ui.toast.show({
          title: "Session rail",
          message: `Commands are unavailable (${message}); the rail itself still works`,
          variant: "warning",
          duration: 6000,
        })
      } catch {
        // Ignore.
      }
    }
    controller.start()

    return () => {
      controller.dispose()
    }
  },
})