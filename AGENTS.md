# flow-mcp

Local MCP server (stdio, TypeScript) that drives Google Flow in a dedicated Chrome profile over CDP
(`playwright-core`, `connectOverCDP` on port `9333`). No extension. Uses subscription credits instead of the API.

## Layout

- `src/chrome.ts` launch/attach Chrome · `src/login.ts` one-time manual sign-in helper
- `src/flow.ts` Flow UI driver · `src/queue.ts` paced job queue
- `src/core.ts` tool logic + zod schemas (`LocalCore`) · `src/remote.ts` `RemoteCore` (when another process owns `8787`)
- `src/server.ts` localhost HTTP API + Studio server · `src/index.ts` MCP tools · `src/studio.ts` standalone panel
- `src/kokoro.ts`, `src/kokoro-worker.ts`, `src/gemini.ts` narration · `src/captions.ts` whisper/VAD + headless-Chrome overlay
- `src/chain.ts`, `src/assemble.ts`, `src/presenter.ts` ffmpeg assembly & presenter compositing
- `src/techniques.ts` presets · `src/playbook.ts` guidance returned by `flow_status` · `src/platform.ts` OS helpers
- `studio/index.html` Studio UI (single file, vanilla JS, mobile-first) · `scripts/e2e.mjs` E2E test runner

## Standing Rules

- **Never guess selectors.** Map them from the live page (`ariaSnapshot`, DOM dump) before writing driver code.
- **Ask before spending credits.** Images (`Nano Banana`, currently `2.1` / `Pro` / `2 Lite`) cost 0 credits at `x1` and exercise the same pipeline.
- **Never enter Google credentials.** The user signs in by hand via `npm run login`.
- **No bot-detection evasion.** Drive only the real UI at human pace (Flow has invisible reCAPTCHA).
- **MCP first, always.** When a new Flow capability or workaround is learned, build it into the MCP, rebuild, then use it for the user's request — do not ask whether to, and do not leave one-off hand-driven paths un-tooled.
- **Never kill Claude Desktop's own `flow-mcp` process** to load new code — the app disconnects and won't restart it. Only restart port `8787` when owned by a standalone `node dist/studio.js`.
- **Never reuse the real `FLOW_MCP_HOME` in tests.** Owning a port writes a fresh `token` that locks real clients out (401).
- **Always check the Flow grid before retrying a missing paid job.** An empty queue does not prove nothing ran (timeouts are not auto-retried).
- **No subtitles in generated video by default** (`core.generate` wraps video prompts unless `on_screen_text: true`). Burn captions afterward with `flow_captions`.
- **Captions workflow:** transcribe first, show the words with likely mishearings fixed, get the user's OK, then burn once.
- **Keys & privacy:** never handle `GEMINI_API_KEY` or `~/.flow-mcp/gemini-key` (Studio's `set_key` writes it, never exposed as MCP). Privacy scans must check both `AIza` and `AQ` key formats.
- **Never try to bypass policy refusals** (e.g., `"prominent people"` on uploaded-photo characters); never retry them.

## Key Runtime Gotchas

- **Force English (`?hl=en`)** on Flow URLs — non-English Google accounts break accessible-name locators.
- **45 s MCP patience limit:** desktop hosts time out at ~60 s. `index.ts` `patient()` returns `still_working` + `task_id` within 45 s; `flow_wait` returns within 40 s (`FLOW_MCP_PATIENCE_MS`).
- **Caller-side execution:** narration (`kokoro` | `gemini`), captions/transcribe, and `story_pitches` run in the calling process (both `LocalCore` and `RemoteCore`) so stale owners don't block them.
- **Multiple MCP processes:** if port `8787` is busy/slow, a losing process retries health checks (~12 s) and defers as a client rather than becoming a second local driver (prevents double-spends).
- **Downloads:** `Browser.setDownloadBehavior` (`allowAndName`) is reset whenever another CDP client attaches; re-assert before every download and watch both `~/.flow-mcp/downloads` and `~/Downloads`. Sniff magic bytes (`extensionOf()`); ZIPs unpack to `string[]`.
- **`mat-sidenav` Escape trap:** blur focus (`leaveSideMenu()`) after left-menu clicks and before Escape, or the menu collapses for the session.
- **I2V vs R2V:** exact first-frame continuation and a separate character/avatar reference are mutually exclusive at the model.
- **Flow Agent mode** must be closed (session/settings panel + grid) and toggled off after agent runs, or subsequent composer jobs fail.

## Build, Test & Dev Server

- Build: `npm run build` (`tsc` → `dist/`)
- E2E test: `node scripts/e2e.mjs <project> '<scenes json>'` (spends credits unless scenes are images)
- Isolated MCP test (without touching Claude's owner process):
  `FLOW_MCP_PORT=8799 FLOW_MCP_HOME=<scratch>` (and `FLOW_MCP_OUTPUT=<scratch>` for Studio tests).
  Symlink `characters.json` into scratch home when looks must persist. Give test MCP clients a 60 s timeout.
- Isolated Studio test: dynamically import `dist/core.js` + `dist/server.js` after setting env vars, stub `core.status`/`characters`/`assets` (so CDP doesn't launch Flow Chrome), then `startServer(core)`. Kill the exact `node` PID afterward.
- Debug timing on stderr: `FLOW_MCP_DEBUG=1`
- Studio panel: `npm run studio` / `node dist/studio.js` on `http://127.0.0.1:8787` (build first; also in `.claude/launch.json` as `studio`). Never rely on opening `studio/index.html` as a static file.
- Stop standalone Studio before running MCP browser tests (two processes on the same Chrome interfere with downloads).

## Detailed Docs (Read On Demand)

- [docs/flow-ui-map.md](./docs/flow-ui-map.md) — read before editing `src/flow.ts` (current verified selectors, `Omni 1.2 Flash` slider, `Flow Agent`, virtualized pickers, downloads, errors/retries, `flow_continue`, characters, trash).
- [docs/media-pipeline.md](./docs/media-pipeline.md) — read before editing narration, `captions.ts`, `assemble.ts`, `chain.ts`, `platform.ts`, or `studio/index.html` (Kokoro/Gemini, whisper/VAD/alignment, trims/crops/loudness/watermark, Studio layout).
- [docs/history.md](./docs/history.md) — archived dated log and past incident post-mortems (reference only, not current rules).
