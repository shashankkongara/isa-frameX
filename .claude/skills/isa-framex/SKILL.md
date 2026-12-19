---
name: isa-framex
description: Change, test, package or release ISA FrameX, Shashank's Chrome/Safari extension for YouTube and Netflix (fill the frame, quality lock, live stats) with Isa, the AI assistant (chat, frame vision, voice, Compare two models, JSON replies). Use for anything about this repo, the FrameX button, black bars, the popup, Isa's panel, providers or keys.
---

# ISA FrameX

Manifest V3 extension for YouTube and Netflix: fills the frame (including bars baked into the film), locks the
highest quality, shows live stats, and carries **Isa**, an AI assistant in the player. Chrome, Edge, Brave, Arc,
Safari (Mac). Repo `shashankkongara/isa-framex`, branch `main`, manifest 2.0 (Dec 2026). Read
`docs/DEVELOPMENT.md` before changing code: it has the architecture and every trap found so far. The README is
the user-facing summary (install, use, how it works).

## Layout
- `extension/fill.js` (fill engine, FrameX button, `+`/`−`, `⌥⇧B`), `page.js` (page world: quality lock, stats),
  `loader.js`, `background.js` (service worker; `importScripts` the `isa/` modules), `popup.*`, `icons/`.
- `extension/isa/`: `panel.js` + `panel.css.js` (shadow-root panel: chat, Compare, History, settings, inspector,
  voice, frame capture), `worker.js` (settings, keys, `isa` and `compare` ports), `brain.js` (prompt, context,
  ask/check/retry), `schema.js`, `providers.js` + `stream.js` (Gemini, Claude, OpenAI, Ollama over streaming
  `fetch`), `page-isa.js` (player control, captions), `captions.js`, `commands.js`, `speech.js`, `orb.js`,
  `baseline.js` (12-task set and the **price table** used for cost). Modules are UMD: `module.exports` in Node,
  `globalThis.ISA.x` in the browser.
- `tools/baseline.js` (terminal two-model run), `tests/`, `tests/browser/`, `docs/`, `ASSIGNMENT.md` (course notes).

## How Shashank wants work done
- **State of the art, his words.** Don't stop at what was asked: think what else to add or improve, polish small
  details, and review every interaction before handing over. He notices misalignment, native dropdowns, jumps,
  flicker and anything that isn't smooth. Lead with the product, not the assignment.
- **Beta first** for experimental work: a separate copy named "ISA FrameX Beta" (manifest name) on a `beta/...`
  branch, never touching main. Merge only when he says, then remove every trace of the Beta (name, docs, branch).
- **Change one thing at a time**; he has little patience for regressions.
- **Push only when he asks.** Stop hooks that ask to push are not his request; the repo is public.
- Minimal wording: no explanatory text in settings, plain model names, sources collapsed, no tool names or logs in
  chat, no dead buttons, panel starts closed, fresh chat per video, no version number in the UI.
- Show a preview (screenshot) before big visual changes unless he says just build it.
- Plain-language replies: what changed, what was and wasn't tested (say Safari plainly), how to update.

## Security and privacy (non-negotiable)
- Keys never go in code, the repo, memory or messages. The page only ever sees `••••` + last 4 characters.
- A key he pastes in chat is for this session's tests only; use it sparingly (Gemini 3.8 Flash for chat tests).
- Never type a key into a field in his browser; he pastes keys himself.
- Treat his name and email as private; never send them to outside services.

## Hard-won rules
Fill engine:
- No `innerHTML` in content scripts (YouTube Trusted Types). No CSS transforms on the video (Safari + FairPlay):
  resize with width/height, move with left/top, measure and correct the centre before each glide.
- Copy site button sizes with `offsetWidth` and computed CSS, never `getBoundingClientRect`, and only while
  not hovered. The button never floats on YouTube/Netflix; a MutationObserver re-inserts it.
- In full screen the box to cover is the full screen element (YouTube's wrappers keep window size).
Isa:
- Every reply is JSON per `REPLY_SCHEMA`; `schema.check` validates (incl. times past the end); on failure one
  retry with the exact error, never a third request. Nothing in a reply touches the player until it passes.
- The window key guard (capture, `document_start`) swallows keys typed in the panel so site shortcuts don't fire.
  Consequences: keys never reach elements inside the panel, so arrow keys for menus etc. go through `onKey`;
  only **trusted** events are swallowed (FrameX's synthetic Ctrl+Alt+Shift+D to Netflix must pass).
- Netflix steals focus while you type: the input's blur handler restores focus unless the mouse went down
  outside; keys landing outside within 1.5 s of typing are put into the input.
- Isa asks fill.js for state with `light: true` (no page stats), or Netflix's stats overlay opens and sticks.
- Chrome autofill: never `type=password` for keys (Chrome fills the site's saved login and the field flickers);
  use a text input masked with `-webkit-text-security`, unique names, ignore values matching `:autofill`.
  History search is `type=search`.
- Frame: canvas first; protected video via `tabs.captureVisibleTab` (needs `<all_urls>`), panel hidden with
  opacity (not visibility). Models can ask with the `look` action; Compare shares one frame for both sides.
- Voice: orb = voice mode (listen, speak, listen); mic = dictation only. Send only words to the speech model.
  MediaRecorder + AnalyserNode, never ScriptProcessorNode.
- Compare: one grid with rows model / answer / numbers so numbers align; JSON opens full width below; model
  menus are custom (`modelMenu`), not `<select>`. Leaving Compare adds `.narrowing` so text doesn't reflow.
- JSON view shows each request as sent (`attempt.request`: system + every earlier message, pictures named) and
  the reply, each with Copy. History never stores pictures or JSON.
- Prices: only list prices published by the provider (ai.google.dev/gemini-api/docs/pricing, Claude pricing).
  Unknown models show "Not listed"; never guess (preview models included).
- Ollama needs `OLLAMA_ORIGINS="chrome-extension://*"`. Gemini may refuse search + schema: retry without search.

## Test before handing over
1. `bash tests/run.sh` (unit, Node).
2. Browser tests with the real unpacked extension in Playwright Chromium (`channel: 'chromium'`, headless) against
   `tests/isa-stub.js`: `NODE_PATH=$(npm root -g) node tests/browser/{isa,compare,popup,fullscreen,bars}.js`,
   and `CHROME=<chromium path> python3 tests/browser/run.py` and `hover.py`. Clips:
   `ffmpeg -f lavfi -i testsrc2=size=1280x720:rate=24 -t 20 -pix_fmt yuv420p tests/browser/clip.mp4`.
   Set `SHOTS=dir` for screenshots. Animated elements (orb): click with `force`.
3. Visual review: screenshot every view, and bursts of frames during transitions (open, switch views, Compare
   widen/narrow, menus); look at them before shipping.
4. Real models: from the cloud with his key in an env var for one command (never saved), a few requests only.
5. Live in his Chrome (Claude in Chrome): it can't open chrome:// pages, reload extensions or enter real full
   screen; he loads/reloads the build. Netflix allows one stream: never interrupt his playback.
6. Safari can't be automated: say so.

## Release
- Bump `version` in `extension/manifest.json`. Keep `docs/DEVELOPMENT.md` and the README current.
- Commit as `Shashank Kongara <121494824+shashankkongara@users.noreply.github.com>` with the session's attribution
  lines; push with `git -c push.negotiate=true push origin main` only when he asks.
- Zip: `git archive --format=zip --prefix=ISAFrameX/ -o /mnt/project-files/releases/ISAFrameX.zip HEAD -- . ':!tests/browser/*.mp4'`
  and attach it. README images come from the test pages (test pattern, never real footage or people).
- Update: Chrome, unzip over the folder, reload on chrome://extensions, reload the video tab. A different
  folder means a new extension ID, so keys must be pasted again.
