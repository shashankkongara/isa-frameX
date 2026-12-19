# ISA FrameX: developer guide

Everything needed to work on ISA FrameX: how it is built, why it is built that way, how to test it, and the
traps already found.

## History
Netflix Max (Netflix only: quality lock + black-bar removal, from the earlier NoBars extension)
→ ISA Fill (any site, in-player button, YouTube support) → **ISA FrameX** (rename, Chevron X logo).
Repository: `shashankkongara/isa-frameX` (was `netflix-max-mac`; GitHub redirects the old name).

## Files
| File | Runs in | Job |
|---|---|---|
| `extension/manifest.json` | – | MV3. `page.js` in the page's own world on Netflix and YouTube, `loader.js` as a fallback, `fill.js` in the top frame. All three only on YouTube and Netflix (also the `host_permissions`) |
| `extension/fill.js` | YouTube and Netflix, top frame (isolated world) | finds the main video, the fill/zoom engine, the in-player button, `+`/`−` and `⌥⇧B` keys, the bridge to the popup |
| `extension/page.js` | Netflix and YouTube pages (main world) | quality lock and the site's playback details |
| `extension/loader.js` | Netflix and YouTube | adds `page.js` as a page script if the browser did not run it in the main world |
| `extension/background.js` | service worker | the toolbar badge (ON); greys out the toolbar button (`action.disable`) on every tab that isn't YouTube or Netflix |
| `extension/popup.*` | toolbar popup | wide two-column layout: Now playing (left), controls (right) |
| `extension/icons/` | – | Chevron X logo at 16, 32, 48, 128 and 512 px |
| `build.command` | Mac | wraps `extension/` into a Safari app with Xcode (`ISAFrameX`, `com.shashankkongara.ISAFrameX`) |
| `tests/` | Node | unit tests: `bash tests/run.sh` |
| `tests/browser/` | Playwright + Chrome | layout, smooth-zoom and hover tests |
| `docs/images/` | – | README images and the 1024 px logo |

## Fill engine (`fill.js`)
- **Which video**: the largest `<video>` at least 200 × 100 px.
- **Player box**: walks up to 10 parents and keeps the largest one that is centred on the video and no bigger
  than the window. That box is what gets filled, and it is set to `overflow: hidden` while zoomed so the
  overflow stays inside the player (restored afterwards). Without such a box, `clip-path` on the video is used.
- **No CSS transforms on the video**: Safari draws protected video (Netflix, FairPlay) on a separate layer that
  mis-places transforms. The video element itself is made larger with `width`/`height` and moved with
  `left`/`top` (made `position: relative` if it was static; margins compensated so page layout doesn't move).
- **Exact centring on any layout**: sites centre video with offsets (YouTube), `inset: 0; margin: auto`
  (Netflix), flexbox or `translate(-50%, -50%)`. Pinning the size breaks some of these, so:
  1. pin the current size and position with no transition, measure the centre, correct `left`/`top`;
  2. for each target size, try it out with no transition, measure where the centre lands, correct, put the
     current values back, then start the transition to the corrected end. Nothing is painted in between.
- **Smooth**: `width, height, left, top, margin-right, margin-bottom` transition over `.42s
  cubic-bezier(.22,.61,.36,1)`. Turning off glides back to the pinned spot, then every inline style is restored
  exactly as the site had it. Zoom steps glide from the current size (the measured base is reused while the
  layout key — video size, window size, parent size, full screen — is unchanged).
- **Modes** (`state.mode`):
  - `fill` (player button): cover the player box. If the frame already matches and the picture can't be read
    (protected video), the bars must be in the film, so crop to 2.39:1.
  - `ratio` (popup toggle and ratio buttons): crop to the chosen aspect ratio; toggling on always starts at 16:9.
  - `zoom` (slider, scroll, `+`/`−`): fixed 100–200%. A full screen change switches back to `fill`.
- **Bars in the picture**: where frames are readable, 12 sampled frames find dark rows top and bottom and the
  real picture shape is used. Protected video is unreadable or black, so it falls back to the chosen shape.
- **Defaults**: every page load starts off, mode `ratio`, 16:9, zoom 100%. Nothing from earlier is restored.
- **Zoom stays put** (1.3): once applied, the zoom only changes when the user changes it or the layout changes
  (window size, full screen, player box size). Three things used to move it on YouTube:
  1. YouTube's player rewrites the video's inline `width/height/left/top` on hovers, clicks and control changes.
     A plain `style.width = …` assignment replaces even an `!important` value, so the zoom snapped back and
     glided up again. Now a `MutationObserver` on the video's `style` (`guard`) puts our values straight back
     before paint (values kept in `want`, as the browser reads them back), and stores the player's new values
     as the ones to restore when fill is switched off.
  2. The centre was remembered in window coordinates, so after the watch page scrolled a re-apply moved the
     picture. It is now kept relative to the player box (`home()`).
  3. The player button's auto-fill zoom was recomputed whenever the video changed. Clicking another video
     (YouTube keeps the same player) jumped it from 107% to 135%: the new video wasn't sampled yet, so the 2.39
     guess for protected video kicked in. The zoom is now worked out once per window size / full screen /
     player size (`fillLock`), and the 2.39 guess is never used on YouTube (its video is readable).
  4. `slot()` found our own button as `.ytp-fullscreen-button` (ours copies its classes), so the button's
     class list grew every second. It now skips `.isa-framex-btn` and drops `isa-` classes when copying.
  5. (1.4) Leaving full screen moved the picture up: YouTube's `#movie_player` is `overflow: hidden`, but such a box
     can still be scrolled by focus / `scrollIntoView` / script, and with the enlarged video spilling out it got
     scrolled (seen live: `scrollTop` 141 px). `measureBase` records the scroll position of every box from the
     video up to the player box (`b.scrolls`), and `keepScroll()` puts it back on any scroll event and each apply.
  6. (1.5) Full screen in/out was jumpy: each layout change restored the page's size and glided up from 100%,
     and the window `resize` event came a few frames late. Now a `ResizeObserver` on the player box re-measures
     in the same frame, a layout-only change (`relayout`: not a user action) jumps straight to the new size, and
     if the site hasn't fitted the video into the new box yet (YouTube does it ~60 ms later), `measureBase` uses
     the previous box and measures the video as fitted and centred. The `guard` also re-measures when the site
     writes genuinely new values (its new layout), not just re-writes the same ones.
  Test: `tests/browser/youtube.py` (a YouTube-style page that rewrites the video's styles; hovers, clicks, scrolls).

## In-player button
- **YouTube**: inside `.ytp-right-controls-right` (or `.ytp-right-controls`), before `.ytp-fullscreen-button`,
  class `ytp-button`.
- **Netflix**: before the box around `[data-uia="control-fullscreen-enter|exit"]`, copying that box's class and
  the empty spacer element Netflix puts between buttons, so the row stays evenly spaced.
- **Other sites**: since 1.3 the extension only runs on YouTube and Netflix (owner's choice). The floating-button
  code in `fill.js` is still there, unused, in case other sites come back.
- **Matching the site's button**: box size from the full-screen button's `offsetWidth`/`offsetHeight` (layout
  size: hover scaling doesn't change it) and the icon size from its computed CSS width/height (not
  `getBoundingClientRect`, which includes the site's icon scaling). Copied only while the full-screen button is
  at rest (not hovered or pressed), otherwise the enlarged hover state gets copied.
- **Hover look**: classes the site adds to its full-screen button on hover are learned and given to ours on
  hover. Plain `:hover` CSS rules reach ours anyway because ours carries the same classes.
- **Never floats on Netflix or YouTube**: they remove their control bar while the controls are hidden; a
  `MutationObserver` puts the button back the moment the bar returns, before it is painted.
- **Icon**: a screen frame whose inner picture scales up to fill it when on. Built with DOM APIs, never
  `innerHTML`: YouTube's Trusted Types policy rejects HTML strings and the button would silently not appear.
- **Click**: fill on / off. **Scroll on it**: 5% per step (large mouse flicks up to 4 steps; trackpad deltas are
  grouped). A tooltip shows "ISA FrameX", the zoom, and Click / Scroll hints.

## Page script (`page.js`)
- **Netflix quality lock**: hooks `JSON.parse` on netflix.com only. When a decoded message contains
  `videoTracks`/`audioTracks` (camelCase now; old snake_case handled), each track keeps only the highest-bitrate
  stream per `contentProfile`. Adds nothing, fakes nothing, leaves DRM alone. Must run before Netflix decodes
  its stream list, so a page reload may be needed after installing.
- **Netflix stats**: playing codec from `MediaSource.addSourceBuffer` (e.g. `dvhe.05.01` = Dolby Vision).
  Bitrate, VMAF, frame rate and audio come from Netflix's own stats panel (`Control+Option+Shift+D`): while the
  popup is open, `page.js` opens it with a synthetic key press, hides it (visibility hidden), reads it, and
  closes it 4 s after the popup stops asking. This works even when the stream list was missed.
- **YouTube**: the `#movie_player` API. `getStatsForNerds()` gives codecs with itags, resolution@fps and color;
  `getPlayerResponse().streamingData.adaptiveFormats` gives per-itag bitrates; the lock calls
  `setPlaybackQualityRange(best, best)` every 1.5 s when the playing quality isn't the top one listed.
  With the lock on, `page.js` also writes YouTube's own quality setting (`localStorage['yt-player-quality']`,
  quality 4320 = highest available) at document_start, so each video starts at its best. The popup's YouTube
  quality is what is being decoded (`getStatsForNerds().resolution`, named by 16:9 height: 3840x1608 = 2160p,
  plus fps over 30 and HDR), matching YouTube's own menu label ("2160p60 HDR"). Unit test: `tests/youtube.test.js`.
  The lock is a per-site setting (`localStorage.isaFrameXQuality`); on 14 Dec it had been left `off` on YouTube
  in the owner's Chrome, which looked like the lock not working.
- **Bridge**: `fill.js` asks with `postMessage('isa-ask:<id>')`, `page.js` answers `isa-reply:<id>:<json>`.
- Quality setting: `localStorage.isaFrameXQuality` (`off` disables). Fill state key: `isaframex:<host>`.

## Popup
620 px wide, two columns that end at the same height. Left: tier badge (4K UHD / Full HD …), Dolby Vision /
HDR10 chip, resolution, bitrate, VMAF (Netflix) or quality (YouTube), fps; then codec, buffer, dropped frames,
audio and a site cell (Streams kept on Netflix, Best offered on YouTube, the site name elsewhere). Right:
Highest quality (Netflix and YouTube only), Fill the screen, eight aspect ratios (16:9 first), and the zoom slider
(100–200%, 1% steps, marks every 5%, labels every 25%). `+`/`−` move the slider while the popup is open.

## Isa, the assistant

Isa is the chat assistant from ISA Player, brought to the extension. It lives in `extension/isa/` (in main since 2.0).

| File | Runs in | Job |
|---|---|---|
| `schema.js` | worker | The reply schema (`answer`, `moments`, `actions`, `follow_ups`), the allowed actions, and `check(text, {duration})`, which parses and validates a reply and returns one plain sentence saying what is wrong. |
| `stream.js` | worker | SSE and NDJSON readers, and `partialAnswer(raw)`, which reads the `answer` string out of JSON that is still arriving so the text can be shown while it streams. |
| `providers.js` | worker, panel | Gemini, Ollama, Claude and OpenAI over plain `fetch` (no SDK: the extension has no build step). Each sends the schema in the provider's own structured-output field and streams. `displayName` turns a model id into the plain name shown in the UI. |
| `brain.js` | worker | The system prompt, the context text, and `ask()`: ask, check, and when the check fails ask once more with the rejected reply and the error sentence. Never a third request. `BREAK_MODES` damages the first reply on purpose for the Reply inspector. |
| `worker.js` | worker | Settings (`storage.local.isaSettings`), the `isa` port (ask, stop, deltas), and a relay to `fill.js` for fill and zoom. Keys never leave the worker: the panel only gets the last four characters. |
| `page-isa.js` | page (MAIN) | Player adapters. YouTube: `#movie_player` methods and `captionTracks`. Netflix: `netflix.appContext...videoPlayer` (seek in milliseconds through its API, never `video.currentTime`), captions caught by a `JSON.parse` hook. |
| `captions.js` | worker, panel | json3, TTML and WebVTT parsers, and `transcript()`, which packs the captions into 20 second lines with a marker where the viewer is. |
| `orb.js` | panel | The WebGL orb (one fragment shader; states cross-fade; draws only while the panel is open). The CSS orb stays underneath as the fallback. |
| `speech.js` | panel | Listening (the browser's speech recognition, ends after a pause) and speaking (PCM from Gemini's speech model, else the computer's voice). |
| `commands.js` | panel | Quick commands ("pause", "2x", "go to 12:30", "fill") that are done at once with no model request. |
| `panel.css.js`, `panel.js` | isolated | The panel (open shadow root, built with `createElement` only), the Isa button, history (`storage.local.isaChats`), settings and the Reply inspector. |

Rules that hold it together:

- Every reply is JSON that follows `REPLY_SCHEMA`. The provider is asked to enforce it, and `schema.check` checks
  it again, including things a schema cannot say (a time past the end of the video, an action that needs a value).
- Nothing a reply asks for is done until the reply has passed the check. A rejected reply never moves the player.
- The panel never shows raw JSON, tool names or errors from the check. Those are only in the Reply inspector,
  which is off until switched on in Isa's settings.
- A key guard on `window` (capture, registered at `document_start`) stops keys typed in the panel from reaching
  the site's shortcuts and `fill.js`'s `+` / `-`. `⌥⇧I` opens and closes the panel.
- The Isa button copies the FrameX button's classes (never the site's full screen class), so it gets the same
  box, spacing and hover. `fill.js` publishes the learned hover classes as `data-isa-hover` on its button.
- Ollama needs `OLLAMA_ORIGINS="chrome-extension://*"` or it answers 403.
- Gemini cannot always combine Google Search with a JSON schema: on HTTP 400 the request is repeated without
  search and that is remembered for the model.

Tests: `tests/isa-*.test.js` (run by `tests/run.sh`), `tests/isa-stub.js` (a stand-in for all four providers),
and `node tests/browser/isa.js` (the real extension in Chrome on the YouTube test page, with the stand-in
server). Animated elements such as the orb are never "stable" for Playwright: click them with `force`.

Seeing the picture: `grabFrame()` in `panel.js` draws the `<video>` to a canvas (1024 px wide JPEG). When that
is blank or refused (protected video, as on Netflix) it asks the worker for `tabs.captureVisibleTab`, with the
panel at opacity 0 for that frame, and cuts the picture down to the video. `captureVisibleTab` needs
`<all_urls>` in `host_permissions`; a site's own host permission is not enough. Plainly visual questions (the
`VISUAL` pattern) send the frame with the first request; otherwise the model asks with the `look` action, which
`brain.ask` answers by fetching the frame and asking again. `look` never reaches the player and is not a failed
reply. Pictures are kept for follow-ups in the open chat only, never in History.

More traps:
- Hide the panel for a tab picture with `opacity`, not `visibility`: the panel sets its own visibility.
- Text Claude writes before a web search is not the reply: the client starts over at `server_tool_use`.
- Speech recognition and audio run in the page's origin, so the microphone prompt is the site's.
- The orb is animated, so Playwright never sees it as stable: click it with `force`.
- To test code in the extension's own script world (stand-ins for speech recognition), find the isolated
  context over CDP (`Runtime.executionContextCreated`, `auxData.type === 'isolated'`) and evaluate there.

Popup: an Isa bar above the two columns (`popup.html`, `popup.js`). A question typed there is sent to the tab
(`{isaPanel:'ask'}`), which opens the panel and asks; the popup closes. "In player" is `isaSettings.button`.
`fill.js` ignores `isa` and `isaPanel` messages, otherwise it would answer them with its own state first.

Voice has two separate ways in, and they never mix:
- The mic in the bar is dictation: the words go into the chat as text and the answer is text. Send while it
  listens only finishes the listening (`hearing.finish()`), it never sends a second time.
- A tap on the orb is voice mode (`voiceMode` in `panel.js`): listen, answer aloud, listen again, until the orb
  is tapped again, Escape, or the panel closes. Only voice mode ever speaks.

The microphone is recorded next to the browser's recognition (16 kHz mono WAV). With Gemini the recording goes
with the question in the same request (`VOICE_SCHEMA`: the reply starts with `heard`, the words as the model
heard them, which replace the browser's guess in the chat). Other providers get the words from
`providers.transcribe` first. The spoken answer is streamed (`providers.speakStream`, worker `say` / `hush`,
`speech.player`): 24 kHz PCM pieces are played without gaps as they arrive, and a piece can end on half a
sample, so the odd byte is carried over. Send only the words to the speech model: an instruction in the text
is read aloud. Measured with a real key: first sound in under a second, a spoken question answered in 2 to 4 s.

In voice mode nothing is typed into the chat bar: the bar and the chips fold away, the words show under the orb
(`.vcap`) and rise into it when they are sent (`caption('', true)`). Voice mode hands over after one second of
quiet, dictation after 1.6 s (`quiet` in `speech.listen`, measured from the recording's loudness).

The recording is made with MediaRecorder and decoded to PCM when listening ends (`recorder().stop()` is a
promise); loudness comes from an AnalyserNode read 20 times a second. No ScriptProcessorNode: Chrome logs it as
deprecated and the warning lands in the extension's Errors list. The orb's drawing size only follows its shown
size once that has settled, and loudness is eased, or the orb shivers.

- Bars that are part of the picture (`sampleBars`, `captureBars` in `fill.js`): the player button zooms until
  the picture itself, not its frame, reaches every edge. Readable video is sampled from the frame, also while
  paused. Protected video reads as black, so it is measured from a picture of the tab (`{isa:'shot'}`), the
  middle 40% of the width, row by row: two frames with matching bars must agree, or four frames must agree on
  the upper bar when subtitles or controls sit in the lower one. The fill zoom is worked out once per layout,
  but moves on once when the bars are found after the button was pressed (`mk` in `apply`). A frame whose two
  bars differ is skipped, never counted as "no bars". Test: `node tests/browser/bars.js` (needs `bars.mp4`).
- The fill engine in full screen: the box to cover is the full screen element. YouTube wraps its player in
  boxes of the same size, and those keep their window size while the player is full screen; measuring against
  one left the picture at its window size. `tests/browser/fullscreen.js` wraps the test player the same way.
- A closing panel must keep `visibility` until its fade has finished (`visibility 0s linear .38s`).
- A click on the video with the panel open closes the panel and is not passed on to the player.

Not built: suggestions that appear over the video by themselves.

## Testing
- **Unit**: `bash tests/run.sh` (stream trimming, Dolby Vision details, zoom, keys, defaults, auto fill).
- **Browser**: `CHROME=/path/to/chrome python3 tests/browser/run.py`, `.../hover.py` and `.../youtube.py`. Pages are served
  under `https://www.netflix.com/...` through Playwright routing so the extension treats them as Netflix. Make
  the test clip with `ffmpeg -f lavfi -i testsrc2=size=1280x720:rate=24 -t 20 -pix_fmt yuv420p clip.mp4`.
- **Live**: in a real browser, paste `fill.js` (minified, with a stub `browser` object) into the page, or load
  the folder unpacked. Netflix allows one stream at a time on many plans: a second browser shows error M7020.
- **Safari**: cannot be driven by automation here; verify by hand after loading the temporary extension.

## Traps already hit
- `innerHTML` throws on YouTube (Trusted Types) → build nodes with `createElement`/`createElementNS`.
- Inserting a node before itself throws → insert before the site's full-screen button, not before our own node.
- `getBoundingClientRect` includes transforms → use `offsetWidth` and computed styles to copy sizes.
- Netflix removes its control bar when idle → no floating fallback on known sites, re-insert on DOM changes.
- `overflow: hidden` boxes can still be scrolled (focus, scrollIntoView) → pin their scroll while zoomed.
- YouTube rewrites the video's inline size on hovers/clicks → guard the styles with a MutationObserver; compare
  against values as the browser reads them back (`1.00px` → `1px`, `calc()` and easing get rewritten).
- Pinning the video size broke `margin: auto` centring → measure and correct (see Fill engine).
- Browsers require `version` in the manifest and show it on their extensions pages; it can't be hidden.
- Changing Netflix's player may be against its terms of use; say so in the README.


## Compare, History clean-up (1.15 to 2.0)

- Compare (header button with two columns): `show('compare')` adds `.wide` to the panel and `place()` sizes it up to
  820 px, keeping its right edge, so the width and left glide (`.panel.open` transitions `width` and `left`). Leaving
  Compare adds `.narrowing` for 700 ms so the next view fades in only once the panel is narrow again (no reflowing text).
- The panel opens a `compare` port; the worker runs `brain.ask` for both models in parallel with the same context and
  frame (`look` answers with that frame), search off, and posts `delta` / `retry` / `done` per side. Nothing is done to
  the player; moments can still be clicked. Cost uses `ISA.baseline.price()` (the price table lives in baseline.js).
- Model menus list every provider with a key, minus models that can't chat (`NOT_CHAT`: image, TTS, transcribe, live,
  robotics...). Picks and the Frame switch are kept in `isaCompare` in storage.
- 1.16: answer and numbers are separate rows of one grid (model / answer / First text, Total, Tokens, Cost), so the
  numbers line up whatever the answer length; a JSON opens in a full-width row under both columns. Model menus are
  our own (`modelMenu`, `.cmenu`): arrow keys must be handled in `onKey`, because the window key guard stops key
  events before they reach elements in the panel (a menu's own keydown never fires, and the page scrolled).
- Netflix moves focus to its player while you type: the input's blur handler puts focus back unless the mouse
  went down outside the panel, and a key that lands outside within 1.5 s of typing is put into the input.
- The JSON view shows each request as sent (`attempt.request`: system, every message so far, pictures named) and
  the reply, each with Copy. In Compare, a model that asks to look gets one frame from the panel (`lookOnce`).
- Compare has dictation (mic; Gemini writes the recording out again) and Read aloud per answer.
- History rows have a delete button; "Clear all" needs a second tap. The Reply inspector has "Clear replies".
- Views fade up when switched (`.view.on` animation). The old Baseline page and its `bench` port are gone; the
  terminal tool `tools/baseline.js` remains.

### Traps found on Netflix (1.14)
- JSON tag: when the Reply inspector is on, every answer gets a "JSON ✓ valid" / "valid after 1 retry" / "✗ rejected twice" tag that opens the raw reply and the check result. The raw copies are not saved in History.
- Netflix stats overlay: Isa asks fill.js for the fill state before each question. That used to call `askPage()`, which opens Netflix's hidden stats panel with a synthetic Ctrl+Alt+Shift+D; the closing key went to Isa's focused host and Isa's key guard swallowed it, so the panel stayed open. Fixes: Isa's query sends `light: true` (no page stats), page.js never targets `isa-ask-host`, and Isa's key guard ignores untrusted (synthetic) key events.
- Chrome autofill: a password field next to a text field looks like a sign-in form, and on sites with a saved login Chrome filled the site's email and password into Isa's key field and History search. Re-rendering after the save rebuilt the field, Chrome filled it again, and it flickered. The key field is now a text field masked with `-webkit-text-security`, History search is `type=search`, both carry unique names and password-manager ignore attributes, and a value that matches `:autofill` is never saved.

## GPT Beta 2.1.0

- Keep this installation separate from 2.0. Both inject into the same YouTube and Netflix controls. Enable one at a time.
- The scope picker is page-local. Filter cue starts before grouping, without mutating the cached transcript. Short ranges omit history, chapters, descriptions and web search. The model still receives title, player metadata, the question and any requested frame or audio. The existing one-retry validator also checks the range for moments and absolute seeks. Local commands remain independent of model scope.
- Caption search runs in the panel with at most 50 rows at once. Seek and Return use the existing page adapters. Changing videos clears the return target, cancels chat and Compare, and invalidates pending reader results. Stop also cancels preparation before the model port connects.
- The dark-scene detector checks symmetrical near-black rows before using the original threshold. Fresh clicks resample. Paused unreadable video can take the existing bounded tab fallback. The worker checks the sender against the active tab before and after capture. These checks reduce races but are not an atomic browser operation.
- Run node tests/gpt-framex.test.js for the sampler, tab switches, context filtering and retry. For a browser check, use a paused 2.39:1 scene inside 16:9, compare both edges, then toggle off and compare the original rectangle. Search for a caption, jump and return. Check a narrow player, a laptop and a large display.
- Tested in macOS Chrome on YouTube and a synthetic letterboxed test pattern. Provider tests used simulated responses. Live providers, Netflix, microphone and Safari still need device verification.
