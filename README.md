<p align="center">
  <img src="docs/images/banner.png" alt="ISA FrameX" width="100%">
</p>

# ISA FrameX GPT Beta

This branch contains the GPT development build. In Chrome, turn off the original ISA FrameX before enabling this copy, then reload the video page. Each installation has its own settings and keys. GPT identifies the build. Your selected provider still answers questions.

### Find a moment without losing your place

- Click the **CC time** in Isa, type a phrase, then select a caption to jump there. **Return** takes you back to the previous position. Caption search runs locally and requires no model key.
- Choose **Last 60s**, **So far** or **Full video** in chat or Compare. Full video is the default and uses available captions within the transcript budget. The shorter ranges omit future cues, descriptions, chapters, chat history and web search. They reduce spoilers, but models can still know the story. Frames and voice still work as before.
- Scroll up while an answer streams. **Latest** returns you to the end. Copy an answer from its footer or edit a failed question without retyping it.
- Try Fill while paused on a dark, widescreen scene. The detector now checks for near-black borders separately from dim picture detail.

The illustrations below show the original 2.0 interface.

A browser extension for YouTube and Netflix. It fills the frame, locks the highest quality, shows what is
really playing, and adds **Isa**, an AI assistant that knows what you're watching.
Works in Chrome, Edge, Brave, Arc and Safari (Mac). Firefox is not supported.

<p align="center">
  <img src="docs/images/before-after.png" alt="Before and after: black bars removed with one click" width="100%">
</p>

## Install
**Chrome, Edge, Brave, Arc**
1. Download this repository (Code > Download ZIP) and unzip it.
2. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, choose the `extension` folder.
3. Pin ISA FrameX to the toolbar and reload the video page.

To update: download again, click the reload icon on ISA FrameX in `chrome://extensions`, then reload the page.

**Safari (Mac)**: Settings > Advanced > "Show features for web developers", then Developer >
**Add Temporary Extension…** and choose `extension` (lasts until Safari quits). To keep it, double-click
`build.command` (needs Xcode).

Netflix plays in one browser at a time on many plans: close it elsewhere first.

## Fill the frame
<img src="docs/images/player-button.png" alt="The ISA FrameX button in the player" width="420">

| Do | Result |
|---|---|
| Click the FrameX button in the player | Zoom from the centre until the picture covers the player (or the screen in full screen), including black bars baked into the film |
| Scroll on the button, or `+` / `−` | Zoom 5% per step |
| `⌥ Option` `⇧ Shift` `B` | Fill on / off |

## The popup
<img src="docs/images/popup.png" alt="The ISA FrameX popup" width="620">

Quality lock (Netflix keeps only the top-bitrate streams, YouTube always asks for the top resolution), fill,
eight aspect ratios, a 100–200% zoom slider and live stats (resolution, bitrate, VMAF, fps, codec, HDR / Dolby
Vision, buffer, dropped frames, audio). The bar at the top asks Isa; "In player" shows or hides Isa's button.

## Isa, the assistant
Click the sparkle button next to the FrameX button (or `⌥ Option` `⇧ Shift` `I`). In Isa's settings (sliders
icon) pick a provider and paste your key: **Gemini**, **Claude**, **OpenAI**, or **Ollama** (free, on your
computer; start it with `OLLAMA_ORIGINS="chrome-extension://*" ollama serve`). Keys stay in this browser.

<img src="docs/images/isa-chat.png" alt="Isa answering in the player" width="380">

- **Ask anything about the video.** She reads the captions, answers as the text streams in, and gives moments you
  can click to jump to.
- **She sees the frame.** "Who is on screen?", "What does that sign say?" (protected video is read from the tab).
- **She controls the player.** "Go to the part about limpets", "2x", "English subtitles", "fill", "pause".
  Short commands run instantly without a model.
- **Voice.** Tap the orb to talk: she listens, answers aloud, and listens again. The mic only dictates.
- **Web search** with sources (Gemini, Claude, OpenAI). **Option-click a subtitle word** to have it explained.
- **History** of chats by day, with search, delete and Clear all. Each new video starts a fresh chat.

### Compare two models
The two-column button widens the panel. Pick model A and B, ask once (the frame on screen goes too), and see
both answers side by side with time to first text, total time, tokens, cost and the JSON check. Dictate with the
mic, hear an answer aloud, copy it, or click "Use in chat" to make that model Isa's own.

<img src="docs/images/isa-compare.png" alt="Two models answering the same question side by side" width="760">

### Structured replies
Every reply is JSON that follows a schema (`answer`, `moments`, `actions`, `follow_ups`). It is validated; a reply
that fails is sent back once with the exact error, never a third time. With **Reply inspector** on (settings),
each answer has a tag (`JSON ✓ valid`, `valid after 1 retry`, `✗ rejected twice`) that opens the full request
(system prompt and every earlier message) and the reply, each with Copy. The `{ }` view lists recent replies and
can break the next one on purpose to show the retry.

## How it works
| Part | Job |
|---|---|
| `extension/fill.js` | Finds the main video, adds the FrameX button, resizes the video around its centre with plain layout (no CSS transforms, which Safari mis-places for protected video), and measures bars inside the picture. |
| `extension/page.js` | Runs in the page: the quality lock and the site's playback details. |
| `extension/popup.*` | The toolbar popup. |
| `extension/isa/panel.js` | Isa's panel (sealed in a shadow root): chat, Compare, History, settings, voice, frame capture. |
| `extension/isa/worker.js` | Background worker: settings and keys (the page only ever sees the last 4 characters), model calls, the `isa` and `compare` ports. |
| `extension/isa/brain.js`, `schema.js` | System prompt and video context, schema check and the single retry. |
| `extension/isa/providers.js`, `stream.js` | Gemini, Claude, OpenAI and Ollama over streaming `fetch`, structured output, token usage. |
| `extension/isa/page-isa.js`, `captions.js` | Player control and captions for YouTube and Netflix. |
| `extension/isa/speech.js`, `orb.js` | Listening, Gemini voice (Mac voice as fallback), the WebGL orb. |
| `tools/baseline.js` | Terminal: runs a fixed 12-task set on two models and prints a results table. |

## Tests
`bash tests/run.sh` (unit). Browser tests with the real extension in Chromium against a stand-in model server:
`node tests/browser/isa.js`, `compare.js`, `popup.js`, `fullscreen.js`, `bars.js`, and
`python3 tests/browser/run.py`, `hover.py`. Developer notes: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Note
Not affiliated with Netflix, YouTube or Google. Changing how a site's player behaves may be against its terms of
use. Previously named Netflix Max, then ISA Fill.
