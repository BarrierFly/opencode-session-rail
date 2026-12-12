# opencode-session-rail

A semantic scrollbar and prompt-anchor rail for the OpenCode 2 TUI session transcript.

The rail sits in the transcript's scrollbar gutter and combines three things in one column:

- a scrollbar thumb that tracks the viewport,
- one marker per user prompt (or assistant turn/tool call, configurable),
- a highlighted marker for the prompt at the top of the viewport.

Click a marker to jump to that prompt, drag the thumb to scroll, or click empty track to jump proportionally.

```text
┌─ session ───────────────────────────────────┬─┐
│ you: summarise the plugin layout            │ │
│                                             │▎│  current prompt
│ assistant: there are seven plugins...       │ │
│   ⏺ read package.json                       │▓│  thumb
│   ⏺ grep "export default"                   │ │
│ you: check the security risks               │•│  prompt marker
└─────────────────────────────────────────────┴─┘
```

## Compatibility

| Host | Version checked |
|---|---|
| OpenCode CLI | `2.2.5` (host structure from its bundle) |
| bundled OpenTUI | `0.8.4` (headless render tests) |
| plugin SDK | `@opencode/plugin 2.3.0` (types) |

This plugin reads host internals that OpenCode does not promise to keep stable: the transcript `ScrollBoxRenderable`, row ids (`session-part:<messageID>:<partID>`), the mounted-row window, and the scrollbar setting. It is designed to **disable itself** instead of crashing when the structure changes. `/rail diagnose` reports why.

## Install from source (local build)

Requirements: Node.js 22+ for building, and OpenCode 2.2.x. The render tests need Bun 1.3.14+ because OpenTUI's native FFI is not available on Node 24.

```bash
cd io/plugins/opencode-session-rail
npm install
npm run build
node scripts/install.mjs
```

The script copies the built package to `~/.config/opencode/plugins/opencode-session-rail` (honours `OPENCODE_CONFIG_DIR` and `XDG_CONFIG_HOME`). OpenCode discovers directories under `plugins/` automatically, so `cli.json` needs no entry for the defaults.

Restart OpenCode and run `/rail diagnose` in a session.

For development, link the source tree instead of copying:

```bash
node scripts/install.mjs --link
```

The host loads `dist/tui.js`, so rebuild (`npm run build`) after changing `src/`. `--link` creates a junction on Windows and a directory symlink elsewhere.

To uninstall, remove `~/.config/opencode/plugins/opencode-session-rail`.

### Passing options

Discovered plugins use defaults. To pass options, reference the installed directory from `cli.json` with the path form and keep using the same directory:

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/opencode-session-rail",
      "options": {
        "placement": "gutter",
        "width": 1,
        "markers": "user",
        "autoEnableScrollbar": true
      }
    }
  ]
}
```

## Options

| Option | Type | Default | Meaning |
|---|---|---|---|
| `placement` | `"gutter" \| "overlay"` | `"gutter"` | `gutter` covers the host scrollbar column. `overlay` always uses the transcript's last column and may cover the last character of a full-width line. |
| `width` | `1..4` | `1` | Rail width in cells. Widths above 1 extend left over the host's padding/scrollbar and may cover the last text columns when the host reserves less space; `1` is always content-safe. |
| `markers` | `"user" \| "turn" \| "all"` | `"user"` | `user`: each user prompt. `turn`: each assistant turn. `all`: user prompts plus tool calls. |
| `showThumb` | `boolean` | `true` | Draw the viewport thumb. |
| `autoEnableScrollbar` | `boolean` | `true` | If there is no gutter, ask the host to enable `session.scrollbar` once. This persists in the user's `cli.json`, as the host command does. |
| `clickToJump` | `boolean` | `true` | `false` makes the rail read-only. |
| `jumpAlign` | `"start" \| "nearest"` | `"start"` | Where a jumped-to row lands. |
| `glyphs` | object | see below | Single-cell glyphs. Wide or multi-grapheme glyphs fall back to defaults. |
| `keybinds` | object | see below | Bindings for the rail commands. Host bindings win on conflicts; conflicts are listed in diagnostics. |
| `debug` | `boolean` | `false` | Log sync measurements to the OpenCode log. |
| `disableWhenNativePresent` | `boolean` | `true` | Disable the plugin if the host exposes its own `session-rail`/`transcript-rail` node. |

Default glyphs: `marker: "•"`, `markerCurrent: "▎"`, `thumb: "█"`, `overflowUp: "▴"`, `overflowDown: "▾"`.

Default keybinds: `toggle: "alt+r"`, `next: "alt+]"`, `previous: "alt+["`, `outline: "alt+o"`.

Unknown options are ignored with a warning; invalid values fall back to their defaults. A typo cannot stop the plugin from loading.

## Commands

| Command | Default key | Action |
|---|---|---|
| `rail.toggle` | `alt+r` | Show/hide the rail. The choice persists. |
| `rail.next` | `alt+]` | Jump to the next prompt marker. |
| `rail.previous` | `alt+[` | Jump to the previous prompt marker. |
| `rail.outline` | `alt+o` | Pick a prompt from a searchable dialog. |
| `rail.jumpLatest` | — | Scroll to the latest message. |
| `rail.diagnose` | — | Show lookup, calibration, render and keymap diagnostics. |

Slash command: `/rail toggle|outline|next|prev|latest|diagnose|on|off`.

All commands are enabled only on the session screen and appear in the command palette.

## Interaction details

- **Click a marker**: scrolls the target message into view. Distant rows are found with a bounded binary search over `scrollTop` (up to 48 frames); rows that the host has not mounted are reported as an approximate jump instead of failing silently.
- **Click empty track**: scrolls proportionally, without snapping to a message. The press is not ended by the click, so you can keep the button down and drag on from there to scrub.
- **Drag the thumb**: continuous scrolling; the rail stops claiming sticky-bottom during the gesture. The thumb is drawn as one complete bar and owns every row it covers, so it can be grabbed anywhere along its length; a marker on the same row still jumps on a plain click and only gives way to a drag when the pointer actually moves. When the content fits the viewport the thumb is hidden, because a full-height bar would cover every marker without being able to move.
- **Hover**: the control under the pointer lights up in place. The thumb brightens along its whole length; a marker thickens into a bar that spans the rail's full width and only occupies its own row — on a one-column rail that is one solid cell, on a wider rail every column. The hit area is the rail row, so a press anywhere across the thickened bar selects that marker. Markers rest in a dim colour and the hover colour is derived to stay clearly apart from both the rail background and the accent. Moving the pointer repaints the rail directly and does not re-run the controller sync.
- **Press**: the pressed control darkens in place; a pressed marker thickens like a hovered one.
- **Mouse wheel over the rail**: forwarded to the transcript. This is required because the rail covers the gutter and OpenTUI sends wheel events to the hit node only.
- **Keyboard/scrollpad scrolling**: the rail follows `verticalScrollBar` changes and a 2 Hz fallback tick.

Markers are calibrated from mounted rows (`contentY = scrollTop + row.screenY - viewport.screenY`). Unseen messages are interpolated between calibrated neighbours; with no calibration they are spread by ordinal. Calibration lives in `storage.memory`, survives plugin hot reloads, and is cleared on compaction/revert, message-id changes, terminal width changes, or a detected content shift. It is dropped when the TUI exits.

## Verification notes

The repository tests include a headless OpenTUI 0.8.4 renderer that verifies painting over the native scrollbar column, screen-coordinate mouse handling, thumb dragging, wheel forwarding, hover/press painting, a track press that continues as a drag, host overlay stacking, and a fake-context integration test that loads the plugin and runs its commands.

Not verified on a live OpenCode TUI in this environment:

- `context.keymap.dispatch("session.toggle.scrollbar")` and `session.last` reachability (the plugin falls back safely; `/rail diagnose` shows the auto-enable state).
- `alt+[` / `alt+]` recognition in terminals that encode Alt as an ESC prefix.
- Drag feel in Windows Terminal and tmux.
- Host row ids in every session kind (empty, compacted, reverted, forked); the locator and marker builder degrade to ordinal estimates if they differ.

## Failure behavior

| Situation | Behavior |
|---|---|
| Transcript not found | Rail hidden; log + one warning toast; retries every 750 ms. |
| Host scrollbar off and no gutter | With `autoEnableScrollbar`, dispatch `session.toggle.scrollbar`. If unreachable or ineffective, fall back to `overlay` and warn once. |
| `@opentui/core` not exposed by the host | Setup stops, one error toast; the TUI is unaffected. |
| A paint throws | That frame is skipped; the next sync retries. |
| Message data not synced yet | Rail still draws from mounted rows; markers appear as `session.message.sync` completes. |
| Native rail detected | Disabled when `disableWhenNativePresent` is true. |
| Plugin hot reload | The cleanup removes the node and listeners; storage state survives. |

## Diagnostics

`/rail diagnose` prints the selected transcript, its score and reasons, candidate scrollboxes, viewport and rail rects, mounted row count, message/marker counts, calibration coverage, render counts, keymap conflicts, config warnings, auto-enable state, and the last jump result.

Example:

```text
host: opencode 2.2.5 (stable)
session: ses_...  rail: enabled
transcript: found score=10 [isScrollBox, stickyStart=bottom, contains transcript row ids, contains navigation slack row]
viewport: 0,4 88x32 gutter=1 bar=visible
rail: gutter 88,4 1x32
rows: 43 mounted, 128 known messages, 31 markers
calibrated: 43 messages, 128 rows (61 unique)
renderAfter: called 1284 times, last 12ms ago
keymap conflicts: none
```

## How it works

- Finds the transcript `ScrollBoxRenderable` by scoring candidates (sticky bottom, transcript row ids, navigation slack), not by taking the first scrollbox.
- Adds one absolute, buffered `BoxRenderable` beside the transcript inside its parent at zIndex 1, so it is above the transcript and below completion/input/toast/dialog layers. OpenTUI's `zIndex` only orders siblings inside one stacking context: mounting the node directly under `renderer.root` made it paint above every host popup nested under the app root, clipping their right edge. It falls back to `renderer.root` when the transcript's parent is unavailable.
- Paints every cell of the rail in `renderAfter`; the node is buffered so coordinates are local, with a full-frame fallback. Position is translated from screen cells through the parent's screen origin, so the rail follows the transcript when the layout moves or the host reparents it.

  Every frame the node paints rewrites the whole column. `BoxRenderable.renderSelf` clears the node's frame buffer to its background before `renderAfter`, so a paint that skipped cells would blank the rail for that frame (visible as flicker, because OpenTUI repaints for its own reasons — cursor blink, animations, host layout — between controller syncs).
- Never inserts JSX between messages, never replaces host components, and only writes host state when `autoEnableScrollbar` explicitly forwards the host's own scrollbar command.

## Development

```bash
npm install
npm run typecheck
npm run build
npx bun test          # or: ./node_modules/.bin/bun test
```

Tests cover pure projection, geometry, locator scoring, jump search, tree walking, calibration/marker interpolation, input mapping, a headless OpenTUI render/mouse test, and a fake-context integration test that loads the plugin and drives its commands.

`npm run check` runs the typecheck and the Bun test suite. OpenTUI native FFI requires Bun 1.3.14+ (or Node 26.4+); Node 24 can typecheck but cannot run the render tests.

## License

MIT