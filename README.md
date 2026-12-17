<p align="center">
  <img src="docs/images/banner.png" alt="ISA FrameX" width="100%">
</p>

# ISA FrameX

A browser extension for YouTube and Netflix: it fills the frame, locks the highest quality, and shows what
is actually playing. It works in **Chrome, Safari, Edge, Brave, Arc** and other
Chromium browsers.

| Browser | Status |
|---|---|
| Chrome | ✅ Load unpacked |
| Safari (Mac) | ✅ Temporary extension, or build with Xcode |
| Edge, Brave, Arc, Opera | ✅ Load unpacked (Chromium) |
| Firefox | Not supported yet |

<p align="center">
  <img src="docs/images/before-after.png" alt="Before and after: black bars removed with one click" width="100%">
</p>

## Features
- **One-click fill**: an ISA FrameX button inside the player zooms the picture from the centre until it covers
  the player (the window, or the screen in full screen). The zoom glides in and out smoothly.
- **Scroll to zoom**: scroll on the button, or press `+` / `−`, to zoom 5% per step.
- **Aspect ratios**: 16:9, 16:10, 4:3, 1.85, 2:1, 21:9, 2.39 and 2.76, plus a 100–200% slider.
- **Highest quality**: on Netflix, keeps only the top-bitrate stream of each format; on YouTube, always asks
  for the top resolution.
- **Live stats**: resolution, bitrate, VMAF, frame rate, codec, HDR / Dolby Vision, buffer, dropped frames
  and audio.
- **YouTube and Netflix only**: built into their control bar. On every other site the extension does nothing
  and its toolbar button is greyed out.

## The player button
<p align="center">
  <img src="docs/images/player-button.png" alt="The ISA FrameX button in a player's control bar" width="480">
</p>

| Action | Result |
|---|---|
| Click | Fill the player; click again to switch off |
| Scroll on the button | Zoom in / out 5% per step from the centre |
| `+` / `−` | Zoom in / out 5% |
| `⌥ Option` + `⇧ Shift` + `B` | Fill on / off |

If the black bars are part of the film itself (common on Netflix), a click crops to the 2.39:1 widescreen shape.

## The popup
<p align="center">
  <img src="docs/images/popup.png" alt="The ISA FrameX popup" width="620">
</p>

Click the ISA FrameX toolbar button for the quality lock, fill controls, aspect ratios, zoom slider and live stats.
Fill is off by default and starts at 16:9 when switched on.

## Isa (Beta)

This branch adds Isa, an assistant in the player on YouTube and Netflix. Click the sparkle button next to the
FrameX button (or press `⌥⇧I`), then ask about what you are watching or tell it what to do ("go to the part where
they explain limpets", "2x", "english subs", "fill"). It reads the video's captions, answers as you watch the text
arrive, and can jump to a moment or change the player.

- **Sees the picture.** "Who is on screen?", "What does that sign say?". She looks at the frame when the question needs it.
- **Voice.** Tap the orb to talk with Isa: she listens, answers aloud and listens again. The mic in the bar only dictates.
- **Web search** with sources, on Gemini, Claude and OpenAI.
- **Subtitle words.** Option-click a word in the subtitles and she explains it in that line.

Pick a provider in Isa's settings: Gemini, Ollama (free, on your computer), Claude or OpenAI. Paste your own key;
it stays in this browser. For Ollama, start it with `OLLAMA_ORIGINS="chrome-extension://*" ollama serve`.

Every reply is JSON that follows a schema. Each one is checked, and a reply that fails is sent back to the model
once with the error. Switch on "Reply inspector" in Isa's settings to see each attempt.

## Install
### Chrome, Edge, Brave, Arc
1. Download this repository (Code > Download ZIP) and unzip it.
2. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
3. Turn on **Developer mode**, click **Load unpacked**, and choose the `extension` folder.
4. Pin ISA FrameX to the toolbar and reload the video page.

To update: pull or download again, then click the reload icon on ISA FrameX in the extensions page.

### Safari (Mac)
**Try it (until Safari quits, 24 hours at most)**
1. Safari > Settings > Advanced: tick "Show features for web developers".
2. Settings > Developer > **Add Temporary Extension…**, choose the `extension` folder.
3. Settings > Extensions: tick **ISA FrameX** and allow it on all websites.
4. Reload the video page.

**Keep it installed**: double-click `build.command` (needs Xcode). Unsigned builds need
Settings > Developer > "Allow unsigned extensions", which Safari resets when it quits; to avoid that, open the
generated Xcode project, choose your Apple ID team for both targets and press ⌘R.

### Netflix tip
Netflix plays in one browser at a time on many plans, so close it in other browsers while you use it here.

## How it works
- `extension/fill.js` (YouTube and Netflix): finds the main video, adds the ISA FrameX button, and enlarges the video
  around its centre with plain layout (no CSS transforms, which Safari mis-places for protected video). The end
  position is measured before each glide, so the centre stays put however the site lays out its player.
- `extension/page.js` (Netflix and YouTube): the quality lock and the site's playback details.
- `extension/popup.*`: the toolbar popup.

## Tests
- `bash tests/run.sh`: unit tests (Node, no dependencies).
- `python3 tests/browser/run.py`: smooth, centred zoom and button spacing on five player layouts.
- `python3 tests/browser/hover.py`: the button keeps its size when the site's own buttons are hovered, and
  takes on the site's hover look itself.

The browser tests need Playwright and a test clip (see the files). Details for developers:
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Note
Not affiliated with Netflix, YouTube or Google. Changing how a site's player behaves may be against that site's
terms of use. Previously named Netflix Max, then ISA Fill.
