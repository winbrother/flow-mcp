# Google Flow UI Map & Driver Gotchas

Current verified selectors, behaviors, and traps for `src/flow.ts`. Read this before modifying Flow UI automation.

> Historical incident logs and superseded notes live in [history.md](./history.md).

## Routes & Language

- Flow lives at `flow.google.com/project/<uuid>`; signed-out redirects to `/about`.
- **Force English (`?hl=en`)**: every driver step matches English accessible names. A non-English Google account breaks the MCP; `Accept-Language` does not override it. Load/reload with `inEnglish(url)` (`?hl=en`), which persists through in-app navigation (grid → `/edit/` → back) but drops on plain reload. `getFlowPage` calls `ensureEnglish` (`<html lang>`).
- **Start generations from project root + `All media`** (`listAssets` / `downloadAsset` also navigate there first). Other views give a wrong "before" tile snapshot or empty scans.
- **Home page & New project**: `flow.google.com` now defaults to `tab "Quick Flows"`; `button "New project"` and `<flow-project-card>` tiles live under `tab "Projects"`. `ensureHomePage` clicks `tab "Projects"` first. Project title is textbox `"Editable text"` (fill + Enter).
- **Account panel**: plan badge (`PRO`/`ULTRA`) moved inside `dialog "Account settings"` alongside `link "<N> Google Flow credits"`. `readAccount` reads both in one pass.

## Composer & Settings Popover

- **Prompt box**: target `flow-base-prompt-box .ProseMirror` (Flow sometimes mounts a second `.ProseMirror` inside `flow-applet-prompt-box`, causing Playwright strict-mode errors). Enter submits.
- **Controls (accessible names)**:
  - Agent toggle: `/^(?:Flow )?Agent$/` (formerly `"Agent"`). Must be **off** for standard composer runs.
  - Settings trigger: `Settings trigger` (click sometimes fails to open — retry).
  - Generate / clear: `Start generation`, `Clear prompt`, `Add ingredients to the prompt box`.
  - Frames mode adds `Start` / `End` pickers and **removes** `Add ingredients to the prompt box` (Frames and Ingredients are mutually exclusive in the composer).
- **Settings popover** (`flow-prompt-box-settings`):
  - Scope `openSettings` and `pickRadio` to `flow-prompt-box-settings` so radios never collide with outer page elements; tolerate Material icon ligature prefixes.
  - Radios: `Image` | `Video` · `Frames` | `Ingredients` (video) · video aspect `16:9` | `9:16` · `Select model family` menu · video `360p` | `720p` · image `1k` | `2k` (`Nano Banana 3`) · `Thinking level` `Low` | `Medium` | `High` (`Nano Banana 3` / `2.1`) · `x1`–`x4`.
  - **Image aspect ratio dropdown**: Image mode (and Agent `Image defaults`) replaced aspect radios with `button "Aspect ratio: <ratio>"` opening a `menu` of 14 `menuitemradio` items (`8:1`, `4:1`, `21:9`, `16:9`, `3:2`, `4:3`, `5:4`, `1:8`, `1:4`, `9:16`, `2:3`, `3:4`, `4:5`, `1:1`; plus `Original` in Image Editor). `pickAspectRatio` handles both the dropdown and Video radios.
  - Closing the model menu with Escape can also close the settings popover — `pickRadio` reopens `openSettings` before failing.
  - **Credit quote**: read only from a link named `"<N> credits"` (low-balance `"Add AI credits"` banners also end in `"credits"`).

### Current Models & Costs (x1)

- **Video**:
  - `Omni 1.2 Flash` (flagship; `Omni 1.1 Flash`, `Veo 3.1 - Fast`, and `Veo 3.1 - Quality` were retired Dec 5).
  - Duration on `Omni 1.2 Flash`: `<flow-duration-slider>` (`input.mdc-slider__input[aria-label="Length"]`, `min="0" max="12" step="1"` mapping linearly to `3 Sec .. 15 Sec` in `.duration-slider-value`). `pickDuration` sets the slider; schema accepts integer `3..15`.
  - `Omni 1.2 Flash` quotes: `360p` = `3..10` (3–10 s), `12/14/16/18/20` (11–15 s); `720p` = 3× `360p` (`9..60` credits).
  - `Veo 3.1 - Lite`: 10 credits, fixed 8 s.
- **Images (0 credits at x1)**: `Nano Banana 2 Lite`, `Nano Banana 2.1`, `Nano Banana 3` (supports `1k`/`2k` resolution and `Thinking level` `Low`/`Medium`/`High`). `newestNanoBanana()` picks `Nano Banana 3` automatically for default / legacy `"Nano Banana"` / `"Nano Banana 2"` requests.

## Uploads & Asset Pickers

- **Upload**: `Add media menu` → `Upload` triggers filechooser. Asset name equals filename, so upload as `fm-<jobid>-<label>.ext`. `uploadAsset` waits for its tile until it carries `data-media-id`.
- **Frame pickers (`Start` / `End`)**: clicking an option in listbox `Asset list` attaches it immediately.
- **Ingredients picker (`Add ingredients to the prompt box`)**:
  - Tabs: `All` / `Images` / `Videos` / `Voices` / `Characters` / `Avatars` / `Uploads`. Always switch to `All` (it reopens on the last-used tab).
  - Options are named `"<name> Image|Video|Avatar"`. Clicking only previews (videos show trim sliders); click `Add to prompt` to attach.
  - Opening the picker occasionally does nothing — `attachAsset` retries 3× with Escape between attempts.
  - Note: `getByRole("button", { name: "Ingredient" })` also matches a hidden button outside the composer.
- **Virtualized `Asset list`**: `cdk-virtual-scroll-viewport` mounts only ~15 options at once. When an option is not mounted, `attachAsset` and `createCharacter` filter via `getByRole("textbox", { name: "Search assets" })`.

## Media Filter Bar & Left Navigation Menu

- **Top `group "Media filters"`** (Dec 2026): `All media`, `Images`, `Videos`, `Characters`, `Scenes`, `Uploads` moved from the left rail into `group "Media filters"` in the top bar (alongside `Search` and `Advanced filters`). `clickProjectNav()` checks `group "Media filters"` first (after `scrollToTop()`), then falls back to `navigation "Project navigation"`.
- **Left `navigation "Project navigation"` (`mat-sidenav`)**: now holds project root, `Tools` (`/tools`), `Trash` (`/trash`), and collapse toggle.
- **Escape closes the menu**: clicking an item leaves keyboard focus inside `mat-sidenav`; any subsequent Escape collapses it for the session (persisted in `localStorage` key `flow-sidenav-collapsed`). Always call `leaveSideMenu()` to blur focus after menu clicks and before `dismissOverlays` Escape.
- **Stray backdrops**: menus like the agent model menu can ignore Escape and leave `cdk-overlay-backdrop settings-menu-backdrop` over the page. `dismissOverlays` clicks visible backdrops away.
- **Snackbar toasts over `flow-agent-panel` `Back`**: floating `mat-mdc-snack-bar-label` toasts can intercept pointer events on `flow-agent-panel`'s `Back` button; click `Back` with `{ force: true }`.

## Grid, Tiles, & Identity

- Container: `flow-grid-tile-container` (`aria-label` = title), virtual-scrolled inside `.page-container`. Top bar becomes `visibility:hidden` when scrolled, so `scrollToTop()` before starting steps — **except** after `scanGrid` finds a tile far down the list (scrolling to top unmounts it and breaks subsequent locators).
- **Tile kinds**: `flow-image-tile` (`image`), `flow-video-tile` (`video`), `flow-scene-tile` (`scene`, with `flow-multi-clip-video-player` + `flow-clip-filmstrip`).
- **Tile identity (`TILE_ID_JS`)**:
  1. `data-media-id` (images)
  2. UUID in media `src`
  3. Signed URL `https://flow.google.com/asb/...` itself
  4. `title:<Flow's title>` fallback (video tiles at rest have only `img[alt="Generated video thumbnail"]`; `<video>` mounts on hover).
- **Freshness & busy detection (`freshMedia`)**:
  - Ignore `fm-` upload tiles, tiles still showing `"NN%"`, and wrong-kind tiles (video/edit/continue ignore images & `"Save frame"` stills).
  - A freshly queued video tile spends a few seconds titled with the full prompt, **no thumbnail and no `"NN%"` yet**, before switching to Flow's short title + `"0%"`. Treat video tiles without thumbnail/`<video>` as busy; require title-tracked tiles to match on two consecutive polls.
- **Auto-rename**: Flow reuses generated titles, so `runGeneration` renames finished tiles to `<project>-<file_stem>` via tile menu `Rename` (`renameTile`, best effort). Track the tile handle across the rename so `downloadMedia` looks up the new title for id-less videos.
- **Tile menus**: carry Material icon ligatures in text (`"downloadDownload"`), but accessible names compute cleanly (`getByRole(..., { exact: true })`). Prefer the toolbar's `More options` button over right-clicking (right-click on `<video>` can raise Chrome's native context menu).
- **Hover**: Playwright's `.hover()` does not reveal the tile toolbar — `hoverTile` moves the real pointer with `page.mouse.move` to the tile center.

## Downloads

- **CDP download folder**: `Browser.setDownloadBehavior` (`allowAndName`) is browser-wide and gets reset whenever another CDP client attaches. Re-assert it before **every** download and watch both `~/.flow-mcp/downloads` and `~/Downloads`.
- `waitForDownloadedFile` polls every 250 ms for a new non-`.crdownload` file whose size has stabilized, then renames it onto the target. Bulk downloads hold a random 4–4.4 s pace (`downloadPace`).
- `allowAndName` saves files with bare UUIDs and no extension — `extensionOf()` sniffs magic bytes (JPEG/PNG/WEBP/GIF/ftyp/ZIP). Unknown types get `.bin`, never `.mp4`.
- **ZIP downloads**: multi-take tiles (`x2`–`x4`) and scene tile-menu `Download` return ZIPs (`PK\x03\x04`). `download*` functions return `string[]` and unpack takes as `<stem>.mp4`, `<stem>-v2.mp4` (keeping `-takes.zip`).
- **Image sizes**: `1K Original size`, `2K Upscaled`.
- **Video sizes**: `270p Animated GIF`, `720p Original size`, `1080p Upscaled` (4K disabled on Pro). Note: `1080p Upscaled` renders on demand and can hang indefinitely; prefer downloading `720p Original size` and upscaling locally with ffmpeg `lanczos`.
- **Scene export**: tile menu `Download` returns a ZIP of loose clips. For one stitched MP4, open `/project/<id>/scene/<uuid>` and click `Download scene` (`"Exporting your scene..."`). Do **not** press Escape while exporting (it cancels the export).
- Never download into `os.tmpdir()` — artifacts can be swept mid-save. Save under `<output>/_cast` etc.
- `flow_download` continues numbering `clip-NN` from the highest existing file in the folder (never overwrites from 1).

## Errors, Retries, & Policy Refusals

- **Manual failed tile**: `flow-grid-tile-container` (empty `aria-label`) → `flow-image-tile` → `flow-error-tile` (`.error-title`, `.error-message-text`, `.disclaimer-message`) with buttons `Retry`, `Reuse prompt`, `Delete`. Pressing `Retry` removes the error tile and starts a new tile at the top. `newErrorTiles` only counts error tiles above the first already-known tile.
- **Agent-mode failed tile**: `flow-error-tile` offers **only `Delete`** (no `Retry`, no `Reuse prompt`). Recovery asks the agent again for just the missing scene numbers (up to 2 rounds), then falls back to one-by-one `runGeneration`.
- **Policy refusals** (e.g. `"prominent people"` on uploaded-photo characters): read `.error-message-text` (`errorReason`), never retry, and surface Flow's wording (suggest drawing the character from description instead). Never try to bypass the filter.
- **Partial batch retry**: batches finishing with failed scenes store `job.failed_scenes`; `flow_retry` queues a new agent batch with `agent_numbers` for just those indices and transfers the list.
- **Timeouts are never auto-retried** (they may have spent credits). Always check `flow_assets` / the grid before re-running a missing paid job.

## Agent Mode & `flow_continue`

- **Agent settings**: toggle button matches `/^(?:Flow )?Agent$/`. Prompt-box settings button matches `/^(?:Agent )?Settings$/i` (scoped to `flow-base-prompt-box` because the top bar also has a gear `Settings` button).
- **`flow-agent-panel`**: no `Save` button; splits image defaults into an `Image defaults` sub-panel (`heading "Image defaults"`, `Back`, `radiogroup "Model"` with `label.radio-option` items). Changes auto-save on `Back`. `setAgentSettings`, `pickAgentImageModel`, and `closeAgentSettings` handle both levels.
- **Closing panels**: Escape does not close `flow-agent-panel`; click `Back`. `Reuse prompt` on an agent tile opens the agent session panel (`Start new session`, `Close`) which hides the composer — call `closeAgentSession`.
- **Cleanup**: always close the session/settings panel and return to the grid **before** toggling Agent off, and verify the toggle actually flipped (`setAgentMode`). Leaving Agent on breaks subsequent composer jobs (e.g. `flow_character`).
- **Agent image batches (`flow_agent_images`)**: set confirm=`Never`, restore confirm=`Always` and Agent=off afterwards. Tiles finish in arbitrary order with reworded prompts; match tiles to scenes by word overlap (`matchScenes`, ≥50%) via `Reuse prompt` text. Freshness must be judged by media ID, not title (agents reuse titles). Never let a retry error throw away already-downloaded tiles; only mark `done.add(i)` after a successful download.
- **Test hooks**: `FLOW_MCP_SIMULATE_MISSING=n` drops scene `n` from agent rounds; `FLOW_MCP_SIMULATE_FAILED=n` skips its one-by-one rerun.
- **`flow_continue` flow**: open video tile → `/edit/<uuid>` → `Skip to next clip` (no `<video>` element in edit view) → `Save frame` → back to grid → newest tile `"Saved frame from <title>"` (`.first()`) → tile menu `Animate` (image-only; automatically enables Agent mode and attaches the frame). No credit quote is shown, so `acknowledge_cost` is required; `flow_continue` also checks `listAssets` for existing continuations unless `force: true`.
- **I2V vs R2V constraint**: exact first-frame continuation (I2V) and a separate character/avatar likeness reference (R2V) are mutually exclusive **at the model**. Attaching both makes Agent mode stop and ask which to honor. `flow_continue` takes `mode: "exact"` (I2V, default) or `"likeness"` (R2V), names the tool explicitly in the prompt, and auto-answers if the agent still asks.

## Edit Views (`/project/<id>/edit/<uuid>`)

- **Video Editor** (clicking a video tile):
  - Contains the edit composer (`"Describe how to edit this video…"`, last `.ProseMirror`, `Start generation`), scene timeline (`Add clip`, `Save frame`, `Download media`), history strip, `Done editing scene`, and `Back button to go to previous page`.
  - `Skip to next clip` stays disabled for ~4 s while the clip loads — `runContinue` waits for it to enable before clicking.
  - Shows **no credit quote** beforehand (`acknowledge_cost` required; `max_credits` cannot be enforced).
  - Progress shows as `"NN% <prompt>"`; URL does not change; output appears as a new video tile at the top of the grid with the same title as the source.
- **Image Editor** (clicking an image tile, Dec 2026 — `flow_image_edit`, 0 credits):
  - Opens `/project/<id>/edit/<uuid>` with `Select`, `Crop`, `group "Image stage actions"` (`Edit`, `Animate`), `region "History"`, `Download media`, and `Done editing`.
  - Clicking `Edit` opens `flow-base-prompt-box` (`"What do you want to change?"`, `Add ingredients to the prompt box`, `Settings trigger` with `Original` + 14 ratios, `Nano Banana 3`, `1k`/`2k`, `Thinking level` `Low`/`Medium`/`High`, `0 credits`, `Start generation`).
  - Generating creates a new version (`V2`, `V3`…) in place in `region "History"` and can be downloaded immediately via `Download media`.

## Characters (`/character` & `/character/<uuid>`)

- Characters are **per project**, not account-wide.
- Tiles are `<flow-character-tile>` (not buttons); innerText includes Material icon ligatures (`accessibility_new`, `person`) which `listCharacters` strips. Template chooser shown when empty is not a character.
- Creating: left nav `Characters` → `describe` (generates free portrait into `<output>/_cast`), `Upload`, or `Add from project` → dialog `Select media` → `Add media`. Finish button is `"Done editing"` or `"Done"`.
- Voice picker: `Select a voice` → listbox `"<Name> <description>"` → `Add to character`. Stock voices only (filling `"Customize performance"` switches to creating a custom voice).
- **Character editor**:
  - `flow_character` with `image` takes optional `look`; without it, `forgetCharacter` clears any stale `characters.json` description under the same name.
  - Portrait toolbar (`Download image`, `Delete image`) is `div.top-actions.hidden` until a real pointer moves over `img.preview-image`.
  - Editor **always draws 16:9** (`1376×768`) regardless of portrait orientation — `editCharacter` appends `"Exactly one <name> in the picture: never add copies..."`.
  - In the editor prompt box (last `.ProseMirror`), Ctrl/Cmd+A + Delete does nothing; use Backspace.
  - `Format` replaces the prompt with a stock template (not an aspect setting).
  - Wait for `img[alt="Generated character image"]` `src` to change with no `"%"` on the page before downloading.

## Trash

- Tile menu `Move to trash` removes the tile **immediately** with no confirmation dialog.
- Left-nav `Trash` offers `Restore` and `Delete permanently`.
- `trashAsset` / `flow_trash` only ever **move to Trash** (never permanently delete), require exact title match, and refuse duplicates using `countTitled()` (by media ID for images, visible count for id-less videos — `scanGrid` deduplicates titles).
