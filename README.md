# EveryInk

Offline tools for pictures, files, video and audio, plus a kit of around 300 small tools, in one
small desktop app. Black ink on white paper, one theme. No account, no login, no AI models, nothing
uploaded.

## What it looks like

EveryInk is a two-pane window in pure black and white:

- A **left rail** holds **All tools** and your own categories. Click a category to fold it. Every
  tool is a card, and any card can be dragged into a category to build your own sidebar.
- The **main area** is the page for the selected tool. Big tools open a full workspace; small tools
  open a compact form with inputs on one side and the result on the other.
- **Settings** sits at the bottom of the rail, with a **Fullscreen** switch and a sidebar reset.
- A small black-and-white start-up window ("Starting EveryInk…") appears while the app loads and
  closes as soon as the window is ready.

Every icon has a mid-grey outline, halfway between black and white, so it stays visible on light and
dark backgrounds alike.

## Features

### Main tools

| Tool | What it does |
| --- | --- |
| Remove background | Colour scan, every-pixel, outer-border and detect-object cutouts, multi-colour targets, tolerance, transparent PNG |
| Image to pixel art | Pixel size, brightness, contrast, saturation, presets, palettes, split view, low-res grid export |
| Image to text | Offline OCR with a cascade for pixel fonts, handwriting and dark screenshots |
| Convert files | Audio, pictures, documents, data and archives, batch queue, per-file settings, ZIP download |
| Compress files | Pictures, audio and PDFs with profiles and before/after sizes |
| Quick tools | MIDI to WAV, PDF to text, text to PDF, CSV to Excel, Excel to JSON/CSV, image to SVG/PDF |
| GIF to sprite sheet | Grid, row or column sheets, margins, skipped frames, JSON frame map |
| Video frame rate and frames | Change FPS, extract frames, send a frame to Remove background, frames as ZIP |
| Audio to MIDI | Melody or polyphonic transcription, piano roll, playback, MIDI and WAV export |

Convert files also reads HEIC/HEIF, AVIF and JPEG XL, and writes AVIF and JPEG XL.

### Tool kit

Around 300 small offline tools, all searchable from **All tools**:

| Section | What is inside |
| --- | --- |
| Edit pictures | Crop, square, circle/avatar, resize, shrink to a size, borders, outlines, rotate, flip, skew, perspective, tiles, overlay, watermark, add text, draw on picture, grid, EXIF, format converter, Base64 |
| Picture effects | Brightness, contrast, exposure, gamma, saturation, vibrance, hue, HSL, warmth, levels, channels, greyscale, dithering, sepia, duotone, invert, posterize, vignette, glow, grain, glitch, halftone, sketch, cartoon, mosaic, blur, sharpen, pixelate, emboss, edges, swirl/bulge/fisheye, reduce colours |
| GIF, video & screen | Animation editor, analyzer and player, extract frames, pictures to GIF, sprite sheet to GIF, video to GIF/WebP/APNG/AVIF, screen recorder and screenshot |
| Draw & generate | QR codes, fractal curves, fractal trees, L-system generator, text to picture, ASCII art, emoji to picture, scrolling text GIF, graph and dot paper |
| Colours | Colour picker, palette from a picture, colour converter, blend, schemes, gradients, swatch pictures |
| Text & lists | Case, slugs, sorting, de-duplicating, filtering, numbering, wrapping, find and replace, extract emails/links/numbers, counts and readability, fancy Unicode fonts, Morse, ROT13/Caesar |
| Code & data | JSON format/validate/convert/query, CSV and TSV tools, XML formatter, YAML ↔ JSON, encoders, hashes, beautify/minify, diff, regex tester |
| Numbers & maths | Calculator, percentages, area, angles, file sizes, aspect ratios, statistics, bases, Roman numerals, fractions, IP addresses, bitwise operations, primes, sequences |
| Date & time | Date differences, clock maths, Unix timestamps, time zones, durations, calendars, timer, stopwatch |
| Random | Numbers, dice, coins, passwords, strings, UUIDs, pick winners, colours, test data, lorem ipsum |
| Files | Split and join files, file ↔ Base64, checksums, file type detection, hex viewer, PDF pages to pictures |

## Install

### Windows

The quickest way is to run the app from the folder. The first start sets up a private Python
environment in `.venv`; it needs the internet once.

```powershell
git clone https://github.com/VROOM-YAY/EveryInk.git
cd EveryInk
.\EveryInk.vbs
```

To build a real installer, run the installer build and then the setup it produces:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\installer\build.ps1
.\"dist\EveryInk Setup.exe"
```

The installer copies EveryInk to `%LOCALAPPDATA%\Programs\EveryInk` (no admin needed), downloads
Python and the packages, adds shortcuts and adds EveryInk to *Installed apps*.

`run.bat` is the repair console: it fixes the environment and starts EveryInk with a console open.

EveryInk needs the **Microsoft Edge WebView2 Runtime** (built into Windows 11 and most Windows 10
PCs). If it is missing, EveryInk says so at start and offers to open Microsoft's download page.

### macOS

Requires the Xcode command line tools (`xcode-select --install`) and `curl`.

```bash
git clone https://github.com/VROOM-YAY/EveryInk.git
cd EveryInk
sh packaging/macos/build-dmg.sh
open dist/EveryInk-*-macos.dmg
```

Drag **EveryInk** onto **Applications**. The build is not notarised, so the first launch is blocked
by Gatekeeper. Right-click the app and choose **Open**, or clear the quarantine flag:

```bash
xattr -dr com.apple.quarantine "/Applications/EveryInk.app"
```

The first start sets up Python and the packages with the bundled `uv`; it needs the internet once.
Image to text uses Apple's built-in Vision text recognition. Settings live in
`~/Library/Application Support/EveryInk`.

### Linux

Requires `curl`, `rpm`, a Python 3.11+ runtime and Tesseract for image-to-text.

```bash
git clone https://github.com/VROOM-YAY/EveryInk.git
cd EveryInk
sh packaging/linux/build-packages.sh
sudo apt install ./dist/everyink_*_all.deb
sudo apt install tesseract-ocr
# or
sudo dnf install ./dist/everyink-*.noarch.rpm
```

The window is WebKitGTK; if it is missing, EveryInk says so at start and offers its download page.
Settings live in `~/.local/share/EveryInk`.

## Run from source

Requires Python 3.11+ and [uv](https://docs.astral.sh/uv/).

```bash
git clone https://github.com/VROOM-YAY/EveryInk.git
cd EveryInk
uv sync
uv run python -m everyink
```

EveryInk opens in its own window. The window talks to a private engine on `127.0.0.1` on a random
free port, which only this computer can reach and which stops when you close the window.

## Project layout

```
src/everyink/
  __init__.py      window, fullscreen, native Save/Open dialogs
  server.py        local engine routes (Starlette)
  engines/         converter, compressor, OCR, sprite, video, pixel-art, cutout and tool kit engines
  ui/shell.html    window layout          ui/css/app.css   the theme
  ui/panels/       each tool's markup     ui/js/           each tool's script
launcher/Splash.cs the start-up window
installer/         Setup.exe + uninstaller
packaging/         Linux and macOS packaging scripts
```

`build_exe.bat` (optional) packs everything into `dist\EveryInk\EveryInk.exe` with PyInstaller.

## Credits

Icons: Font Awesome Free 7 (CC BY 4.0 / SIL OFL 1.1 / MIT). Utility CSS generated from Tailwind CSS
(MIT).

## Licence

MIT — see [LICENSE](LICENSE).

Bundled third-party assets keep their own licences: icons are Font Awesome Free 7 (CC BY 4.0 /
SIL OFL 1.1 / MIT), and the utility CSS is generated from Tailwind CSS (MIT).
