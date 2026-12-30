# Media Pipeline Notes (Narration, Captions, Assembly, Studio)

Current technical notes and non-obvious traps for `src/kokoro.ts`, `src/kokoro-worker.ts`, `src/gemini.ts`, `src/captions.ts`, `src/assemble.ts`, `src/chain.ts`, `src/platform.ts`, and `studio/index.html`.

> Historical incident logs and superseded notes live in [history.md](./history.md).

## Caller-Side Execution

- Narration (`voicesHere`, `narrateHere`), transcription/captions, and `story_pitches` run **in the calling process** in both `LocalCore` and `RemoteCore` because they never touch Chrome. This avoids stale-owner mismatches when Claude Desktop holds port `8787` on an older build.
- Studio's HTML is read from disk on every request, so after a build the UI updates immediately while its API stays on whichever process owns port `8787`.

## Narration (`flow_narrate`)

- Engines are **`kokoro` (default) | `gemini`**. Flow-based narration and OS `say` / `System.Speech` narration were both removed. (Flow's stock `VOICES` list remains in `core.ts` solely for assigning a voice to a character.)
- **Kokoro (`src/kokoro.ts`, `src/kokoro-worker.ts`)**:
  - Uses `kokoro-js` in a separate worker process (`dist/kokoro-worker.js`) so the 326 MB model and fetch downloads stay out of the panel/MCP host process.
  - Auto-downloads to `~/.flow-mcp/models/kokoro` on first use; runs takes serially.
  - Kokoro silently drops input past 510 phoneme tokens and opens each pass with ~0.45 s silence, so the worker splits sentences into `<=300`-char chunks, trims silence, and joins with a 0.4 s pause.
  - 28 English voices; default `am_michael`; `speed` `0.5–2` (panel slider `0.70–1.30`).
- **Gemini TTS (`src/gemini.ts`)**:
  - Calls `models/<tts>:generateContent` with `responseModalities: ["AUDIO"]` and `prebuiltVoiceConfig`. Returns base64 raw `s16le` PCM whose sample rate is only in `mimeType` (`audio/L16;rate=24000`) — ffmpeg wraps it with `-f s16le -ar <rate>`.
  - Key comes from `GEMINI_API_KEY` or `~/.flow-mcp/gemini-key` (`0600`), written via `core.set_key` (Studio only — deliberately **not** an MCP tool). Send keys via `x-goog-api-key` header.
  - Key validation checks only shape (20–512 non-space chars, no template text) plus Google's models-list check; new AI Studio keys start with `AQ`, not just `AIza`. Privacy scans must check both prefixes.
  - **Keep `style` notes short** (a few words): long style notes make Gemini TTS ramble for minutes. Always sanity-check output duration.
  - On `429`/quota errors, `gemini` falls back to Kokoro and sets `fell_back_from` + a note.
- **User's own voice** ("Me" avatar): only available via a paid Flow video take with `reference_images: ["asset:Me"]` and exact spoken line in prompt, then `flow_transcribe` + `flow_assemble`'s `voice_lines`. Write mixed voice tracks as **PCM WAV** (not AAC `.m4a`, which fails to decode cleanly).

## Captions & Transcription (`src/captions.ts`)

- **Standing workflow**: transcribe first, present words with likely mishearings fixed, get the user's OK, then burn the video once.
- **Rendering**: Homebrew ffmpeg lacks libass/freetype (`ass`, `subtitles`, `drawtext`), so captions render via headless Chrome (`chromium.launch` with a throwaway profile — **never** the Flow profile) as transparent full-frame PNGs, fed as an `ffconcat` image track and `overlay`-ed onto the video (`libx264 veryfast crf 18`, AAC copied).
- **Models** (auto-downloaded via `curl`, never Node `fetch`/undici which can crash on dropped connections; `FLOW_MCP_MODEL_BASE` overrides mirror):
  - `ggml-base.en.bin` (148 MB) for English (best timing).
  - `large-v3-turbo-q5_0` (574 MB) for other languages.
  - `base-q5_1` (60 MB) for `"auto"` language detection (`whisper-cli -dl`, read `"auto-detected language: xx"` from stderr without `-np`).
  - `ggml-silero-v5.1.2.bin` (0.9 MB) for `whisper-vad-speech-segments`.
- **Clean track & speech spans**:
  - `flow_assemble` saves `<film>-voice.wav` alongside the film; `transcribe` prefers it over the mixed film audio.
  - Clean tracks split on `silencedetect -40 dB, >= 0.6 s`; non-clean tracks split with `whisper-vad-speech-segments` (do **not** use `whisper-cli --vad` — its token times are squeezed).
  - Opening stretch within 2 s of start begins 0.2 s before the first loud spike (18 dB over quietest fifth) or VAD onset, whichever is earlier.
  - Note: `whisper-cli` exits 0 without writing JSON on unreadable audio, so always verify JSON output exists.
- **Timing & tokens**:
  - Use `-ojf` and group **tokens** (leading space = new word); `-ml 1 -sow` swallows pauses and `-dtw` runs ~150 ms late.
  - Shift cues early by `LEAD = 0.12 s` (`lead` option `-0.5..0.5`, MCP only) to compensate for whisper's late onset bias and asymmetric AV sync tolerance.
  - Transcripts cache in `~/.flow-mcp/captions` (served by the Studio media route alongside `OUTPUT_ROOT` and uploads).
- **Text alignment & formatting**:
  - `alignText` matches edited text by LCS against heard words. Unmatched corrected words borrow heard-word spans in the same gap (letters/digits tokens only — ignore speaker-change dashes); missing words sit 0.3 s per word before the next word.
  - Compare word-by-word (space-free only for unspaced languages) so splitting a merged word (e.g. `"youriced"` → `"your iced"`) is not treated as a no-op.
  - Unspaced languages (`ja`, `zh`, `yue`, `th`, ...) use `Intl.Segmenter` over a per-character timeline (3× words per caption, no joining space).
  - Set `<html lang>` (for locale-aware casing, e.g. Turkish) and `dir="rtl"` for RTL scripts.
  - `letters`: `as_said` | `capitals` | `lowercase` (CSS `text-transform` only; `.srt` keeps original casing). `capitals`/`lowercase` strip trailing `,`/`.` (keeping `?`/`!`).
  - `namesIn()` preserves capitalization of mid-sentence capitalized words (plus explicit `names`, excluding `"I"`) via `.w.name { text-transform: none }`. When editing the inline page script inside a TS template literal, double-escape regex classes (`\\p{L}`).
  - `position`: `bottom` | `middle` | `top` or `0–100`; `size`: `small` | `medium` | `large` or `40–250` (always defaulted in `burnCaptions`/`previewCaptions`). Bold pop scales the active word by `1.06` with `.07em` word margin.
  - Panel calls `transcribe` with `words: false` to get `word_count`.

## Assembly (`src/assemble.ts`, `src/chain.ts`)

- **Frame chaining**: `flow_generate` accepts `.mp4` for `first_frame` (uses last frame via `extractLastFrame`, or `first_frame_at` via `extractFrameAt`) and `last_frame` (uses first frame via `extractFirstFrame`). Pair with `flow_assemble` `trims` for invisible cuts.
- **Audio/video sync**: AI clips often carry 0.03–0.05 s more audio than video, causing concat frame freezes. Probe **video stream duration** and trim each clip's audio with `atrim=end`.
- **Default clip selection**: `scene-NN` / `clip-NN` / `edit-NN` `.mp4`s (never `narration-*`, never the output file); falls back to remaining `.mp4`s oldest-first. Explicit `clips` overrides folder scan.
- **Key options**:
  - `trims`: per-clip `{ from, to, volume (0–2), fade_in, fade_out, crop { x, y, w, h? }, soften_in }`. Every trimmed edge gets a 15 ms fade. `soften_in` matches crisp continuation starts to softened previous clip ends via decaying `gblur` (better than crossfades/dissolves, which stall or ghost). `crop` accepts fractions down to `0.1` and sizes the output by the kept area; `size` (e.g. `"1080x1920"`) sets the master.
  - `inserts`: B-roll cutaways `{ clip, over, at, seconds, from, volume }` that keep the underlying clip's audio playing.
  - `voice_lines`: places trimmed speech segments (up to `1.25×` `atempo`, per-line loudnorm to -16 LUFS — avoid for Flow-native B-roll cutaways since Flow takes sit near -24 LUFS).
  - `clip_volume` (0–1), `duck_music` (`sidechaincompress`), `music_curve` (`[{ at, volume }]` with `eval=frame`).
  - `loudness` (LUFS `-30..-9`): single `loudnorm` pass followed by measured gain + `alimiter` video-copy remux when >0.3 LU off target.
  - `end_card` (`{ text, seconds }`, rendered by `renderEndCard` over blurred last frame) and `end_hold` (`{ seconds, fade }`).
- **Watermark removal (`remove_watermark: true`, `watermark_margin`)**:
  - Samples frames across all clips (1.5/s), takes 5th-percentile pixels >45 above their 31×31 neighborhood, finds the densest window scaled by the **short side** (not height), paints out a filled astroid/diamond PGM mask with `removelogo`.
  - Long Extend chains thicken the sparkle with a black outline — pass `watermark_margin` (e.g. `10`) to expand into a diamond.
  - Always inspect the corner frame visually afterward; the return message only confirms a mask was built. SynthID remains.

## Prompting Rules for Clean Assembly

- **No subtitles by default**: `core.generate` wraps every video prompt opening and closing with a no-subtitles/no-text clause unless `on_screen_text: true`.
- **Outfit override**: `flow_generate`'s `outfit` field keeps character lock on face/hair/build while swapping clothes.
- **Avoid mentioning excluded objects** (naming a phone to say "never holding the phone" can still draw one); describe camera framing instead.
- **Keep symmetric products oriented consistently** (flipping end-over-end morphs lids/labels) and check motion at ~8 fps, not just first/last frames.
- **Match camera drift on continuations** (pull-back vs push-in across matched frames still reads as a skip).
- **Audio join checks**: check speech token times, 50 ms RMS, and 4 kHz high-pass RMS across cuts to catch clipped tails, room-noise jumps, and stray sibilants.

## Cross-Platform & Studio UI

- OS differences live in `src/platform.ts`: `COMPUTER` / `BIN` labels, `moveToBin`, `extractZip` (`tar` / `unzip`), `openUrl`, `FFMPEG_HINT`, Windows Chrome paths, `path.relative` containment checks (`core.discard`).
- `studio/index.html`: single-file vanilla JS tab workspace (`cast`/`frames`/`shots`/`narrate`/`restyle`/`cut`/`library`), state in `localStorage` key `flow-studio-v2`.
- Keep CSS `[hidden]` rule, `dialog { margin: auto }`, body/input font `>= 16px` (prevents iOS zoom), controls `>= 38–46px` tall, and no horizontal overflow at `375–390px` wide (verify with headless Chrome screenshots at 390 and 1440 px).
- Opening `studio/index.html` as a static file is disconnected; always use `http://127.0.0.1:8787`.
- `GALLERY_KINDS` controls the side gallery per tab (hidden on Voice and Library). Delete labels distinguish local Trash (`BIN`) vs Flow's Trash.
