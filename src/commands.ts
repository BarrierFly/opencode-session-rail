import type { Context, KeymapCommand } from "@opencode/plugin/tui/context"
import type { RailConfig } from "./types.js"
import type { RailController } from "./rail/controller.js"

/**
 * Register the rail's commands. `context.keymap.layer` owns the layer lifetime:
 * it is removed when the plugin deactivates or reloads.
 */
export function registerCommands(context: Context, controller: RailController, config: RailConfig): void {
  const inSession = (): boolean => {
    try {
      return context.ui.router.current().type === "session"
    } catch {
      return false
    }
  }

  const commands: KeymapCommand[] = [
    {
      id: "rail.toggle",
      title: "Toggle session rail",
      description: "Show or hide the transcript anchor rail",
      group: "Session rail",
      bind: config.keybinds.toggle,
      palette: true,
      enabled: inSession,
      run: () => {
        controller.toggle()
      },
    },
    {
      id: "rail.next",
      title: "Next prompt anchor",
      description: "Jump to the next user prompt on the session rail",
      group: "Session rail",
      bind: config.keybinds.next,
      palette: true,
      enabled: inSession,
      run: () => {
        controller.next()
      },
    },
    {
      id: "rail.previous",
      title: "Previous prompt anchor",
      description: "Jump to the previous user prompt on the session rail",
      group: "Session rail",
      bind: config.keybinds.previous,
      palette: true,
      enabled: inSession,
      run: () => {
        controller.previous()
      },
    },
    {
      id: "rail.outline",
      title: "Session rail outline",
      description: "Pick a user prompt and jump to it",
      group: "Session rail",
      bind: config.keybinds.outline,
      palette: true,
      enabled: inSession,
      run: async () => {
        await controller.outline()
      },
    },
    {
      id: "rail.jumpLatest",
      title: "Jump to latest message",
      description: "Scroll the session transcript to its latest message",
      group: "Session rail",
      palette: true,
      enabled: inSession,
      run: () => {
        controller.jumpLatest()
      },
    },
    {
      id: "rail.diagnose",
      title: "Session rail diagnostics",
      description: "Show transcript lookup, calibration and input diagnostics",
      group: "Session rail",
      palette: true,
      enabled: inSession,
      run: async () => {
        await controller.diagnose()
      },
    },
    {
      id: "rail.command",
      title: "Session rail",
      description: "Run a session rail subcommand",
      group: "Session rail",
      palette: true,
      slash: { name: "rail", arguments: true },
      enabled: inSession,
      run: async (input) => {
        await controller.runCommand(input)
      },
    },
  ]

  context.keymap.layer(() => ({
    mode: "global",
    commands,
  }))
}