#!/bin/sh
# Builds dist/everyink_<version>_all.deb and dist/everyink-<version>-1.noarch.rpm.
# Run on Linux from the project folder (needs uv, dpkg-deb and rpmbuild):
#   sh packaging/linux/build-packages.sh
#
# The packages hold EveryInk's own code (a couple of MB). Its Python packages (numpy, Pillow,
# ...) are set up on first start by /usr/bin/everyink, on top of the system's Python and its
# GTK / WebKitGTK bindings, which the packages depend on.
set -eu
cd "$(dirname "$0")/../.."
VERSION=$(sed -n 's/^__version__ = "\(.*\)"/\1/p' src/everyink/__init__.py)
ROOT=build/linux/root
rm -rf build/linux && mkdir -p "$ROOT/usr/lib/everyink" "$ROOT/usr/bin" dist \
    "$ROOT/usr/share/applications" "$ROOT/usr/share/icons/hicolor/256x256/apps"

# App code (no Windows-only helpers, no caches)
cp -R src "$ROOT/usr/lib/everyink/src"
find "$ROOT/usr/lib/everyink/src" \( -name __pycache__ -o -name '*.pyc' -o -name '*.ps1' \) -prune -exec rm -rf {} +
uv export --frozen --no-hashes --no-dev --no-emit-project --format requirements-txt -o "$ROOT/usr/lib/everyink/requirements.txt" >/dev/null
echo "$VERSION" > "$ROOT/usr/lib/everyink/version"
install -m 755 packaging/linux/everyink "$ROOT/usr/bin/everyink"
install -m 644 packaging/linux/everyink.desktop "$ROOT/usr/share/applications/everyink.desktop"
install -m 644 src/everyink/ui/icon.png "$ROOT/usr/share/icons/hicolor/256x256/apps/everyink.png"
find "$ROOT" -type d -exec chmod 755 {} +
find "$ROOT/usr/lib/everyink" -type f -exec chmod 644 {} +

# .deb
mkdir -p "$ROOT/DEBIAN"
cat > "$ROOT/DEBIAN/control" <<EOF
Package: everyink
Version: $VERSION
Architecture: all
Maintainer: EveryInk <noreply@everyink.invalid>
Section: graphics
Priority: optional
Depends: python3 (>= 3.11), python3-venv, python3-gi, gir1.2-gtk-3.0, gir1.2-webkit2-4.1, zenity | kdialog
Recommends: tesseract-ocr, chromium | google-chrome-stable
Description: Offline tools for pictures, files, video and audio
 Remove backgrounds, convert and compress files, pixel art, sprite sheets, image to text
 and a kit of around 300 small tools. No account, nothing uploaded.
EOF
dpkg-deb --root-owner-group --build "$ROOT" "dist/everyink_${VERSION}_all.deb" >/dev/null
rm -rf "$ROOT/DEBIAN"
echo "Built dist/everyink_${VERSION}_all.deb"

# .rpm (from the same files)
TOP="$(pwd)/build/linux/rpm"
mkdir -p "$TOP/SPECS" "$TOP/RPMS"
cat > "$TOP/SPECS/everyink.spec" <<EOF
Name: everyink
Version: $VERSION
Release: 1
Summary: Offline tools for pictures, files, video and audio
License: Proprietary
BuildArch: noarch
# No dependencies guessed from the build machine's Python version: any Python 3.11+ works.
AutoReqProv: no
Requires: python3 >= 3.11, python3-gobject, gtk3, webkit2gtk4.1
Recommends: zenity, tesseract
%description
Remove backgrounds, convert and compress files, pixel art, sprite sheets, image to text
and a kit of around 300 small tools. No account, nothing uploaded.
%install
cp -a "$(pwd)/$ROOT/." %{buildroot}/
%files
/usr/bin/everyink
/usr/lib/everyink
/usr/share/applications/everyink.desktop
/usr/share/icons/hicolor/256x256/apps/everyink.png
EOF
rpmbuild --quiet -bb --define "_topdir $TOP" --define "__os_install_post %{nil}" "$TOP/SPECS/everyink.spec"
cp "$TOP"/RPMS/noarch/*.rpm dist/
echo "Built dist/$(basename "$TOP"/RPMS/noarch/*.rpm)"
