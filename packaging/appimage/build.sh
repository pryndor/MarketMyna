#!/usr/bin/env bash
# Build MarketMyna-x86_64.AppImage from the wheel in dist/.
#
#   python .github/build_package.py          # makes dist/marketmyna-<version>-py3-none-any.whl
#   packaging/appimage/build.sh              # makes dist/MarketMyna-x86_64.AppImage
#
# The AppImage carries its own Python (a relocatable manylinux Python from
# github.com/niess/python-appimage) with MarketMyna and its requirements
# installed into it, so it runs on any x86_64 Linux from about 2019 on
# (glibc 2.28+) without Python or Node.js. Data stays in ~/.marketmyna.
#
# Needs: curl, file. Runs without FUSE (APPIMAGE_EXTRACT_AND_RUN), so it
# works in CI containers too.

set -euo pipefail

PY=3.12
ARCH=x86_64
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HERE="$ROOT/packaging/appimage"
DIST="$ROOT/dist"
WORK="${WORK:-$ROOT/build/appimage}"
export APPIMAGE_EXTRACT_AND_RUN=1

wheel=$(ls "$DIST"/marketmyna-*-py3-none-any.whl 2>/dev/null | head -n1 || true)
[ -n "$wheel" ] || { echo "No wheel in dist/: run python .github/build_package.py first" >&2; exit 1; }
version=$(basename "$wheel" | cut -d- -f2)

rm -rf "$WORK"
mkdir -p "$WORK"
cd "$WORK"

# 1. The Python AppImage: the newest $PY build for manylinux_2_28.
echo "Finding the Python $PY AppImage..."
url=$(curl -fsSL "https://api.github.com/repos/niess/python-appimage/releases/tags/python$PY" \
  | grep -o "https://[^\"]*/python$PY\.[0-9]*-cp${PY/./}-cp${PY/./}-manylinux_2_28_$ARCH\.AppImage" \
  | sort -V | tail -n1)
[ -n "$url" ] || { echo "No Python $PY AppImage found" >&2; exit 1; }
echo "  $url"
curl -fsSL -o python.AppImage "$url"
chmod +x python.AppImage
./python.AppImage --appimage-extract >/dev/null
mv squashfs-root AppDir

# 2. MarketMyna and its requirements into that Python.
python="AppDir/opt/python$PY/bin/python$PY"
"$python" -m pip install --no-cache-dir --no-warn-script-location -q --upgrade pip
"$python" -m pip install --no-cache-dir --no-warn-script-location -q "$wheel"
"$python" -c "import marketmyna, marketmyna.api.app; print('MarketMyna', marketmyna.__version__, 'installed')"

# 3. Our launcher, desktop entry and icon in place of Python's.
# (AppRun is a symlink into Python's bin/ there: remove it, or cp writes through it.)
rm -f AppDir/AppRun AppDir/*.desktop AppDir/*.png AppDir/*.svg AppDir/.DirIcon AppDir/usr/share/metainfo/*.xml
rm -f AppDir/usr/share/applications/*.desktop
cp "$HERE/AppRun" AppDir/AppRun
chmod +x AppDir/AppRun
cp "$HERE/marketmyna.desktop" AppDir/marketmyna.desktop
mkdir -p AppDir/usr/share/applications AppDir/usr/share/icons/hicolor/512x512/apps AppDir/usr/share/metainfo
cp "$HERE/marketmyna.desktop" AppDir/usr/share/applications/marketmyna.desktop
cp "$ROOT/frontend/public/icon-512.png" AppDir/marketmyna.png
cp "$ROOT/frontend/public/icon-512.png" AppDir/usr/share/icons/hicolor/512x512/apps/marketmyna.png
ln -sf marketmyna.png AppDir/.DirIcon
sed "s/@VERSION@/$version/" "$HERE/io.github.pryndor.MarketMyna.appdata.xml" \
  > AppDir/usr/share/metainfo/io.github.pryndor.MarketMyna.appdata.xml

# Byte-code caches are rebuilt on demand; leave them out to keep the image small.
find AppDir -name __pycache__ -type d -prune -exec rm -rf {} +

# Extracted folders can come out as 0700; the AppImage is run by other users.
chmod -R a+rX,go-w AppDir

# 4. Pack it.
curl -fsSL -o appimagetool \
  "https://github.com/AppImage/appimagetool/releases/download/continuous/appimagetool-$ARCH.AppImage"
chmod +x appimagetool
ARCH=$ARCH ./appimagetool --no-appstream AppDir "$DIST/MarketMyna-$ARCH.AppImage"
echo "Built $DIST/MarketMyna-$ARCH.AppImage ($version)"
