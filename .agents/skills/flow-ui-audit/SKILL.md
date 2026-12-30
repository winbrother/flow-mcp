---
name: flow-ui-audit
description: >-
  Audit and update flow-mcp whenever a new Google Flow version drops, UI
  selectors break, models change, or the user asks to check all Flow tools and
  adopt new Flow features. Runs 0-credit live DOM/ARIA probes and end-to-end
  tool verification over CDP.
---

# Flow UI Audit & Update Workflow

Use this runbook whenever Google Flow updates or the user asks to verify all `flow-mcp` tools against the live UI.

## Guardrails

- **Never guess selectors.** Always map them from the live page first.
- **0 credits by default.** Never run paid video generations, video edits, or `flow_continue` without explicit user approval. Use `max_credits: 0` for video quote checks and free Nano Banana image runs for full-pipeline verification.
- **Never enter Google credentials** and **never bypass CAPTCHA / policy refusals**.
- **MCP first, always:** build any new Flow capability or workaround into `src/` and rebuild (`npm run build`) rather than leaving ad-hoc scripts.
- **Never kill a desktop host's own `flow-mcp` process** to load new code; run verification scripts directly against `./dist/flow.js` while the MCP is idle, then tell the user to reconnect/restart their MCP host.

## Procedure

### 1. Preflight

1. Ensure the TypeScript build is current:
   ```bash
   npm run build
   ```
2. Verify Chrome CDP is reachable on `http://127.0.0.1:9333/json/version`. If not running, call `flow_status` (or `node -e 'import("./dist/chrome.js").then(m => m.getFlowPage())'`) to launch the dedicated Flow profile. If signed out, ask the user to sign in via `npm run login` and stop.

### 2. Probe the Live Flow UI (Read-Only, 0 Credits)

Run the bundled read-only UI probe:

```bash
node .agents/skills/flow-ui-audit/scripts/probe-ui.mjs
```

It connects over CDP (`127.0.0.1:9333`), leaves the browser cleanly back on the project grid with Agent mode off, and reports:
- **Home page**: promotional banners (new feature announcements!), tabs (`Quick Flows` / `Projects`), `New project` button, `<flow-project-card>` structure.
- **Project page**: `Media filters` bar, `Project navigation` rail, `Account details` dialog (plan & credits).
- **Composer & Settings popover**:
  - Image mode: aspect ratio control & options, model menu, resolution (`1k`/`2k`), thinking level, credit quote.
  - Video mode: `Frames`/`Ingredients`, aspect ratios, model menu, resolutions, duration slider/radios, credit quote.
- **Flow Agent mode**: `Agent settings`, `Image defaults`, `Video defaults`.
- **Menus & Pickers**: `Add media menu`, `Add ingredients to the prompt box`, image & video tile right-click + download submenus.
- **Editors & Views**: Image Editor (`/edit/<uuid>` → `Edit` composer & settings), Video Editor (`/edit/<uuid>` → `Skip to next clip` readiness & composer), `New character` (`/character`), and `Tools` (`/tools`).

### 3. Diff Against Driver & Docs

Compare the probe output against:
- [docs/flow-ui-map.md](../../../docs/flow-ui-map.md) — expected selectors, models, and gotchas.
- [src/flow.ts](../../../src/flow.ts) — UI automation driver.
- [src/core.ts](../../../src/core.ts), [src/queue.ts](../../../src/queue.ts), [src/remote.ts](../../../src/remote.ts), [src/index.ts](../../../src/index.ts), [src/playbook.ts](../../../src/playbook.ts) — tool schemas, model descriptions, and playbook.

Look specifically for:
- Renamed buttons, moved navigation/filter bars, or changed control types (e.g., radios → dropdown menus).
- Added or retired models (update `playbook.ts`, `core.ts`, `index.ts`).
- New Flow features announced in home banners, settings popovers, editors, or `/tools` that fit `flow-mcp`.

### 4. Implement Fixes & Rebuild

1. Patch `src/flow.ts` (and `core.ts` / `queue.ts` / `remote.ts` / `index.ts` / `playbook.ts` if schemas or tools changed).
2. Run `npm run build` and confirm 0 TypeScript errors.

### 5. Verify Tools End to End (0 Credits)

Run the 0-credit verification suite against the freshly built `dist/flow.js`:

- **Fast check (read-only + video quote guards, ~30 s, 0 credits):**
  ```bash
  node .agents/skills/flow-ui-audit/scripts/verify-tools.mjs
  ```
- **Full 0-credit pipeline check (adds free Nano Banana image generate → in-place `runImageEdit` → `trashAsset` cleanup + credit-unchanged assertion, ~2–3 min, 0 credits):**
  ```bash
  node .agents/skills/flow-ui-audit/scripts/verify-tools.mjs --full
  ```

Optional flags:
- `--project "<title>"` — open a specific project (defaults to the currently open project, or the first project in `listProjects()`).

### 6. Update Docs & Report

1. Update [docs/flow-ui-map.md](../../../docs/flow-ui-map.md) with any changed selectors, models, or behaviors discovered.
2. Summarize:
   - Breaking changes found & fixed.
   - New Flow features added (or noted for future consideration).
   - Verification results and credit balance before/after (confirming 0 spent).
   - Remind the user to restart/reconnect their MCP host to load the updated `dist/` and any newly registered tools.
