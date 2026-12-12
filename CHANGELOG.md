# Changelog

## 0.1.3 — 2026-12-12

Keep the rail below host popups.

- Mount the overlay inside the transcript's own parent instead of directly under `renderer.root`. OpenTUI's `zIndex` only orders siblings within one stacking context, so a root-level sibling at zIndex 1 painted the rail above every toast, dialog, menu and completion popup nested under the app root, clipping their right edge. Sharing the transcript's parent keeps the rail above the transcript and below those host layers.
- Translate screen cells to the parent's local coordinates on every update and move the node when the transcript is reparented, so the rail follows layout and route changes without drifting.
- Test: a headless render test with a host overlay above the transcript's stacking context verifies the overlay wins where they overlap while the rail still paints above the transcript.

## 0.1.2 — 2026-12-10

Make the thumb always usable and give the rail pointer feedback.

- The thumb is clamped to the rail and painted as one complete bar above the markers, so it is never clipped at the bottom and can be grabbed on every row it covers. A marker on the same row still jumps on a plain click; only a pointer move turns the press into a drag.
- A thumb is hidden when the content fits the viewport: a full-height bar could not move and would cover every marker.
- Clicking empty track now starts a drag as well. The press jumps proportionally and stays active, so holding the button and moving keeps scrubbing without a second click.
- Hovering the thumb or a marker lights the control in place. The thumb brightens along its whole length; a marker thickens into a bar spanning the rail's full width, limited to its own row. The hit area is that rail row, so a press anywhere across the thickened bar selects the marker. Markers rest in a dim colour and the hover colour is derived to stay clearly apart from both the rail background and the accent. Pressing darkens the control in place and thickens markers the same way. Pointer moves repaint through the overlay instead of re-running the controller sync.
- Track-drag mapping now uses the same proportional mapping as the click, so a press does not snap the thumb on the first drag frame.
- Tests: a render-level test for clipping, hover, and press painting; overlay tests for hover in/out, a track press continuing as a drag, and interaction-only repaints; an integration test for hovering and dragging from empty track.

## 0.1.1 — 2026-12-10

Fix the rail blinking.

- The rail stopped repainting whenever the controller had not synced, even though OpenTUI still asked it to paint. `BoxRenderable.renderSelf` clears a buffered node's frame buffer to its background before `renderAfter`, so a skipped paint blanked the whole column for that frame; the result was a rail that flickered at the host's frame rate. The paint is no longer gated on the overlay's own dirty flag, and every frame the node paints rewrites every cell.
- Regression test: an idle render frame (no `update`) keeps all rail cells.

## 0.1.0 — 2026-12-10

Initial implementation of the rail described in `io/plans/opencode-session-rail/PLAN.md`.

- Transcript locator scores `ScrollBoxRenderable` candidates instead of taking the first scrollbox.
- Absolute, buffered rail node painted from `renderAfter`, aligned to the host scrollbar gutter.
- Prompt/turn/tool markers with in-memory calibration and ordinal interpolation.
- Click a marker to jump, click track to scroll proportionally, drag the thumb to scroll.
- Wheel events over the rail are forwarded to the transcript.
- Bounded `scrollTop` binary search for unmounted messages; approximate fallback is reported.
- Commands: `rail.toggle`, `rail.next`, `rail.previous`, `rail.outline`, `rail.jumpLatest`, `rail.diagnose`, plus `/rail` slash subcommands.
- Persistent enabled state, option validation, one-shot auto-enable of the host scrollbar, and diagnostics.
- Targets OpenCode `2.2.5` host structure; headless tests run on OpenTUI `0.8.4`.
- Calibration and the last message signature live in `storage.memory`, so they survive a plugin hot reload.

Known limits:

- Depends on host-internal ScrollBox/row-id/scroll state; the plugin disables itself when detection fails.
- `autoEnableScrollbar` changes the user's `session.scrollbar` setting through the host command, exactly as the host's Settings row does.
- `placement: "overlay"` can cover the last character of a full-width line.
- Very distant jumps may land approximately when the host has not mounted the message or the plugin's message cache is behind.