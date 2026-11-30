# ISA Fill

A Safari extension that fills the screen on any video player, locks the highest quality on Netflix
and YouTube, and shows live playback details.

## The ISA Fill button
A button appears inside the video player itself:
- **YouTube and Netflix**: in the player's own control bar, next to full screen.
- **Any other site**: floating over the video's top-right corner while the mouse moves over it.

| Action | Result |
|---|---|
| Click | Auto fill: zooms from the centre until the picture covers the player (the window, or the screen in full screen). If the bars are part of the film itself (Netflix), it crops to 2.39:1. Click again to switch off. |
| Scroll on the button | Zoom in / out 5% per step from the centre |
| `+` / `−` | Zoom in / out 5% |
| `⌥ Option` + `⇧ Shift` + `B` | Fill on / off |

## The popup (toolbar button)
- **Highest quality** (Netflix and YouTube): Netflix keeps only the top-bitrate stream of each format;
  YouTube is always asked for its top resolution.
- **Fill the screen**: off by default; 16:9 when switched on; other aspect ratios; a 100–200% zoom slider.
- **Now playing**: resolution, bitrate, VMAF (Netflix), frame rate, codec, HDR/Dolby Vision, buffer,
  dropped frames, audio, and the site's quality or stream count. Other sites show what the video element reports.

## Install
**Try it (until Safari quits, 24 hours at most)**
1. Safari > Settings > Advanced: tick "Show features for web developers".
2. Settings > Developer > **Add Temporary Extension…**, choose the `extension` folder.
3. Settings > Extensions: tick **ISA Fill** and allow it on all websites.
4. Reload the video page.

**Keep it installed**: double-click `build.command` (needs Xcode).

## How it works
- `extension/fill.js` (every site): finds the main video, adds the ISA Fill button, and enlarges the
  video element around its centre with plain layout (no CSS transforms, which Safari mis-places for
  protected video), clipping the overflow to the player.
- `extension/page.js` (Netflix and YouTube pages): the quality lock and the site's playback details.
- `extension/popup.*`: the toolbar popup.

## Tests
`bash tests/run.sh` (Node, no dependencies).

## Note
Not affiliated with Netflix, YouTube or Google. Changing how a site's player behaves may be against
that site's terms of use.

Browser test (layouts, smooth zoom, button spacing): `python3 tests/browser/run.py` (needs Playwright and a test clip; see the file).
