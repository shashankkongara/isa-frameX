<p align="center">
  <img src="docs/images/banner.png" alt="ISA FrameX" width="100%">
</p>

# ISA FrameX

A Safari extension for the Mac that fills the frame on any video player, locks the highest quality on
Netflix and YouTube, and shows what is actually playing.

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
- **Any player**: built into the control bar on Netflix and YouTube, floating over the video everywhere else.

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

## Install
**Try it (until Safari quits, 24 hours at most)**
1. Safari > Settings > Advanced: tick "Show features for web developers".
2. Settings > Developer > **Add Temporary Extension…**, choose the `extension` folder.
3. Settings > Extensions: tick **ISA FrameX** and allow it on all websites.
4. Reload the video page.

**Keep it installed**: double-click `build.command` (needs Xcode). Unsigned builds need
Settings > Developer > "Allow unsigned extensions", which Safari resets when it quits; to avoid that, open the
generated Xcode project, choose your Apple ID team for both targets and press ⌘R.

## How it works
- `extension/fill.js` (every site): finds the main video, adds the ISA FrameX button, and enlarges the video
  around its centre with plain layout (no CSS transforms, which Safari mis-places for protected video). The end
  position is measured before each glide, so the centre stays put however the site lays out its player.
- `extension/page.js` (Netflix and YouTube): the quality lock and the site's playback details.
- `extension/popup.*`: the toolbar popup.

## Tests
- `bash tests/run.sh`: unit tests (Node, no dependencies).
- `python3 tests/browser/run.py`: layout test for smooth, centred zoom and button spacing (needs Playwright and
  a test clip; see the file).

## Note
Not affiliated with Netflix, YouTube or Google. Changing how a site's player behaves may be against that site's
terms of use. Previously named Netflix Max, then ISA Fill.
