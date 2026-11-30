#!/bin/bash
# Turns ./extension into a Safari extension app, builds it and opens it once so Safari lists it.
set -euo pipefail
cd "$(dirname "$0")"
if ! xcodebuild -version >/dev/null 2>&1; then
  echo "Xcode is installed but not selected. Run this once, then double-click build.command again:"
  echo "  sudo xcode-select -s /Applications/Xcode.app"
  exit 1
fi
TOOL=safari-web-extension-packager
xcrun --find "$TOOL" >/dev/null 2>&1 || TOOL=safari-web-extension-converter
xcrun "$TOOL" "$PWD/extension" --project-location "$PWD/xcode" --app-name ISAFill \
  --bundle-identifier com.shashankkongara.ISAFill --swift --macos-only --copy-resources \
  --no-open --no-prompt --force

PROJ="$PWD/xcode/ISAFill/ISAFill.xcodeproj"
echo "Building..."
if xcodebuild -project "$PROJ" -scheme ISAFill -configuration Release \
     -derivedDataPath "$PWD/xcode/build" CODE_SIGN_IDENTITY="-" CODE_SIGNING_REQUIRED=NO \
     CODE_SIGN_STYLE=Manual DEVELOPMENT_TEAM="" -quiet build; then
  APP="$PWD/xcode/build/Build/Products/Release/ISAFill.app"
  rm -rf "$HOME/Applications/ISAFill.app" && cp -R "$APP" "$HOME/Applications/ISAFill.app"
  open "$HOME/Applications/ISAFill.app"
  echo
  echo "Done. In Safari: Settings > Developer > tick 'Allow unsigned extensions' (it resets when Safari quits),"
  echo "then Settings > Extensions > tick ISAFill and allow it on all websites."
else
  echo
  echo "The quick build didn't work. Opening Xcode instead: for both targets choose"
  echo "Signing & Capabilities > Team > your Apple ID (Personal Team), then press Command-R."
  open "$PROJ"
fi
