#!/bin/sh
# Builds EveryInk.app (one app for Apple Silicon and Intel) and packs it into
# dist/EveryInk-<version>-macos.dmg with an Applications shortcut to drag it onto.
# Run on a Mac from the project folder:  sh packaging/macos/build-dmg.sh
#
# The app holds EveryInk's own code and uv (a universal copy). Python and the packages are set
# up on first start (Contents/MacOS/EveryInk), the same way the Windows installer does it,
# which keeps the setup small.
set -eu
cd "$(dirname "$0")/../.."
UV_VERSION=0.13.5
VERSION=$(sed -n 's/^__version__ = "\(.*\)"/\1/p' src/everyink/__init__.py)
OUT=build/macos
APP="$OUT/EveryInk.app"
rm -rf "$OUT" && mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/app" dist

# uv for both chips, joined into one universal program
for arch in aarch64 x86_64; do
    curl -fsSL "https://github.com/astral-sh/uv/releases/download/$UV_VERSION/uv-$arch-apple-darwin.tar.gz" | tar -xz -C "$OUT"
done
lipo -create -output "$APP/Contents/Resources/uv" "$OUT/uv-aarch64-apple-darwin/uv" "$OUT/uv-x86_64-apple-darwin/uv"
chmod 755 "$APP/Contents/Resources/uv"

# App code (no Windows-only helpers, no caches)
cp pyproject.toml uv.lock .python-version "$APP/Contents/Resources/app/"
cp -R src "$APP/Contents/Resources/app/src"
find "$APP/Contents/Resources/app/src" \( -name __pycache__ -o -name '*.pyc' -o -name '*.ps1' \) -prune -exec rm -rf {} +
echo "$VERSION" > "$APP/Contents/Resources/version"
install -m 755 packaging/macos/EveryInk "$APP/Contents/MacOS/EveryInk"

# Icon from the 256 px artwork
ICONSET="$OUT/icon.iconset"
mkdir -p "$ICONSET"
for s in 16 32 128 256; do sips -z $s $s src/everyink/ui/icon.png --out "$ICONSET/icon_${s}x${s}.png" >/dev/null; done
for s in 16 32 128; do sips -z $((s * 2)) $((s * 2)) src/everyink/ui/icon.png --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null; done
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/icon.icns"

cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>EveryInk</string>
  <key>CFBundleDisplayName</key><string>EveryInk</string>
  <key>CFBundleIdentifier</key><string>app.everyink.desktop</string>
  <key>CFBundleExecutable</key><string>EveryInk</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>LSApplicationCategoryType</key><string>public.app-category.graphics-design</string>
</dict>
</plist>
EOF

# Not signed with an Apple Developer ID: an ad-hoc signature lets Apple Silicon run uv.
codesign --force --deep --sign - "$APP"

STAGE="$OUT/dmg"
mkdir -p "$STAGE"
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
DMG="dist/EveryInk-$VERSION-macos.dmg"
# hdiutil sometimes fails with "Resource busy" on CI runners (Spotlight/indexer still holding
# the staged app). Detach any leftover volume, flush, and retry a few times.
sync
built=0
for attempt in 1 2 3 4 5; do
    hdiutil detach "/Volumes/EveryInk" >/dev/null 2>&1 || true
    rm -f "$DMG"
    if hdiutil create -volname EveryInk -srcfolder "$STAGE" -ov -format UDZO "$DMG" >/dev/null 2>&1; then
        built=1
        break
    fi
    echo "hdiutil create failed (attempt $attempt), retrying in 5s..." >&2
    sleep 5
done
if [ "$built" -ne 1 ]; then
    hdiutil create -volname EveryInk -srcfolder "$STAGE" -ov -format UDZO "$DMG"
fi
echo "Built $DMG ($(du -h "$DMG" | cut -f1))"
