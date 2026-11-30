# Netflix Max for Mac

A Safari extension for Netflix on the Mac. One popup to:

- **Lock the highest quality**: keeps only the top-bitrate stream of each format Netflix offers,
  so playback doesn't drop to a lower quality. It can't unlock 4K Netflix doesn't offer
  (that needs a Premium plan, a 4K title and an HDCP 2.2 connection).
- **Remove black bars**: off by default. Switch it on to fill the screen at 16:9, pick another aspect
  ratio (16:10, 4:3, 1.85, 2:1, 21:9, 2.39, 2.76), or zoom from the centre with the slider (100–200%).
- **See what's playing**: resolution, bitrate, VMAF, frame rate, codec (incl. Dolby Vision), buffer,
  dropped frames and audio.

## Keyboard
| Keys | Action |
|---|---|
| `+` / `−` | Zoom in / out by 5% from the centre (`+` also switches black-bar removal on) |
| `⌥ Option` + `⇧ Shift` + `B` | Black-bar removal on / off |

## Install
**Try it (until Safari quits, 24 hours at most)**
1. Safari > Settings > Advanced: tick "Show features for web developers".
2. Settings > Developer > **Add Temporary Extension…**, choose the `extension` folder.
3. Settings > Extensions: tick **Netflix Max** and allow it on netflix.com.
4. Reload Netflix (⌘R) and play something.

**Keep it installed**: double-click `build.command` (needs Xcode). Unsigned builds need
Settings > Developer > "Allow unsigned extensions", which Safari resets when it quits; to avoid that,
open the generated Xcode project, choose your Apple ID team for both targets and press ⌘R.

## How it works
- `extension/quality.js` runs inside the Netflix page. When the player decodes its stream list, it
  removes all but the highest-bitrate stream of each format, and reports playback details to the popup.
  It adds no streams, fakes no device abilities, leaves DRM alone and sends nothing anywhere.
- `extension/fill.js` enlarges the video element around its centre with plain layout (no CSS
  transforms, which Safari mis-places for protected video). Netflix doesn't let extensions see the
  picture, so you choose the aspect ratio.
- `extension/popup.*` is the toolbar popup.

## Tests
`bash tests/run.sh` (Node, no dependencies) runs the quality, Dolby Vision, zoom, keyboard and
default-state tests against simulated Netflix data.

## Note
Changing how Netflix's player behaves may be against Netflix's terms of use. This is a personal
project and isn't affiliated with or endorsed by Netflix.
