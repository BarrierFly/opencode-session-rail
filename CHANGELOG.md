# Changelog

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