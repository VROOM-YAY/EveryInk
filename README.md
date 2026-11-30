# EveryInk

Offline tools for pictures, files, video and audio, plus a kit of around 300 small tools, in one
small desktop app. Black ink on white paper, one theme. No account, no login, no AI models, nothing uploaded.

## Start it

Double-click **EveryInk.vbs**.

- A small black-and-white start-up window ("Starting EveryInk...") shows right away and closes as soon
  as EveryInk is on screen. No console window opens, ever.
- The first start sets up a private Python environment in this folder (`.venv`). That step needs
  internet once; the start-up window shows its progress. If setup fails it says why, with
  **View details**, **Try again** and **Open setup window** (the `run.bat` console).
- The start-up window is `launcher/Splash.cs`. `EveryInk.vbs` builds it into
  `launcher/EveryInkLauncher.exe` by itself with the C# compiler that comes with Windows, the first
  time and whenever `Splash.cs` changes. Setup output goes to `%LOCALAPPDATA%\EveryInk\launcher\startup.log`.
- Programs EveryInk runs in the background (ffmpeg for audio and video, the Windows OCR helper)
  run hidden too, so no black windows flash up while you work.
- `run.bat` is the repair console: it fixes the environment and starts EveryInk with a console open,
  which is useful if something goes wrong.
- `Create desktop shortcut.vbs` puts an EveryInk shortcut with the icon on your Desktop.

## Settings and fullscreen

- **Settings** is at the bottom of the left rail. It has a **Fullscreen** switch.
- Press **Alt + Enter** (or **F11**) at any time to switch fullscreen on or off.
- Fullscreen has no title bar, so the header then shows a *leave fullscreen* and a *close* button.
- EveryInk remembers fullscreen and the window size for the next start
  (`%LOCALAPPDATA%\EveryInk\settings.json`).

## Your own sidebar

- The left rail holds **All tools** and the tool kit's sections, in categories. Click a category
  name to fold it. Every tool, the big ones included (Remove background, Convert files, ...),
  is a card inside its section and in **All tools**.
- **Put any tool in the sidebar:** drag its card from a tool list into a category (or onto
  **New category**), or right-click the card and pick a category.
- Drag an item to move it, also into another category. Drag a category name to reorder.
- **New category** (under the list) asks for a name and offers a few ready-made ones.
- Right-click an item or a category (or its **...** button) to move, rename, delete, or take a
  tool out of the sidebar again. Deleting a category never deletes tools; they move to the
  category next to it.
- **Settings > Sidebar > Reset** puts everything back. The layout is kept in `settings.json`
  (`ui/js/rail.js`, `/api/rail`).

## Install it on a PC (EveryInk Setup.exe)

Double-click **`package.bat`**. It packs EveryInk as it is right now into
**`dist\EveryInk Setup.exe`**. Run it again after every change to get an updated installer.

- The installer has EveryInk's black-and-white look and one main button (**Install**). It copies
  EveryInk to `%LOCALAPPDATA%\Programs\EveryInk` (no admin needed), downloads Python and the
  packages, adds Desktop and Start menu shortcuts, adds EveryInk to *Installed apps* and opens it.
- Running a newer installer on a PC that already has EveryInk updates it and keeps the settings.
- To remove it: **Settings > Apps > Installed apps > EveryInk > Uninstall**, or run
  `Uninstall EveryInk.exe` in its folder. The uninstaller has the same look, shows its progress and
  removes the app, its shortcuts and its settings. Files you saved with EveryInk are not touched.
- `package.bat` needs `uv.exe`. It looks in `tools\`, next to Paint Studio and Create Tools Studio,
  and in the usual uv install folders. If it can't find one, copy `paint-studio\tools\uv.exe` into
  a `tools` folder here.
- The installer's code is in `installer/` (`Setup.cs`, `build.ps1`), built with the C# compiler that
  comes with Windows.

## macOS and Linux

`.github/workflows/build.yml` builds all three setups on GitHub and fails if any is over 100 MB.
Like the Windows installer, the macOS and Linux setups hold only EveryInk's own code; Python and the
packages are set up on first start (needs internet once).

- **macOS:** `EveryInk-<version>-macos.dmg` (Apple Silicon and Intel), built by
  `packaging/macos/build-dmg.sh`. The window is WKWebView, which every Mac has. Image to text uses
  Apple's built-in Vision text recognition.
- **Linux:** `everyink_<version>_all.deb` and `everyink-<version>-1.noarch.rpm`, built by
  `packaging/linux/build-packages.sh`. Needs Python 3.11 or newer (Ubuntu 24.04, Debian 12,
  Fedora 39 and later). The window is WebKitGTK: if it is missing, EveryInk says so at start and
  offers its download page, like the WebView2 prompt on Windows. Image to text uses Tesseract
  (`sudo apt install tesseract-ocr`). Settings live in `~/.local/share/EveryInk`.
- HTML and SVG conversions use a Chromium-based browser (Chrome, Chromium or Edge) when one is
  installed; Windows always has Edge.

## Icons

Every icon (the window and taskbar icon, the mark in the rail, the start-up window and installer)
has a mid-grey outline, halfway between black and white, so it stays visible on dark and light
backgrounds alike.

EveryInk needs the **Microsoft Edge WebView2 Runtime** (built into Windows 11, on most Windows 10
PCs too). If a PC does not have it, EveryInk says so at start and offers to open Microsoft's
download page; choosing *No* opens EveryInk in a browser window instead.

EveryInk opens in its own window (WebView2, the same way Create Tools Studio does). It is not a
website: the window talks to a private engine on `127.0.0.1` on a random free port, which only this
computer can reach and which stops when you close the window.

## What is inside

| Tool | What it does |
| --- | --- |
| Remove background | Colour scan, every-pixel, outer-border and detect-object cutouts, multi-colour targets, tolerance, transparent PNG |
| Image to pixel art | Pixel size, brightness, contrast, saturation, presets, palettes, split view, low-res grid export |
| Image to text | Offline Windows OCR with the cascade for pixel fonts, handwriting and dark screenshots |
| Convert files | Audio, pictures, documents, data and archives, batch queue, per-file settings, ZIP download |
| Compress files | Pictures, audio and PDFs with profiles and before/after sizes |
| Quick tools | MIDI to WAV, PDF to text, text to PDF, CSV to Excel, Excel to JSON/CSV, image to SVG/PDF |
| GIF to sprite sheet | Grid, row or column sheets, margins, skipped frames, JSON frame map |
| Video frame rate and frames | Change FPS, extract frames, send a frame to Remove background, frames as ZIP |
| Audio to MIDI | Melody or polyphonic transcription, piano roll, playback, MIDI and WAV export |

Convert files also reads HEIC/HEIF (iPhone photos), AVIF and JPEG XL, and writes AVIF and JPEG XL.

### Tool kit

Around 300 small offline tools in the rail's **Tool kit** group. **All tools** searches all of them.
They are the non-AI tools of imagy.app, pinetools.com and onlinetools.com, with near-duplicates
merged (one Crop for every format, batch mode built into every picture tool).

| Section | What is inside |
| --- | --- |
| Edit pictures | Crop (drag a box, ratio presets), square, circle/avatar, shapes, freehand crop, trim borders, resize (presets for Discord, YouTube, Instagram ...), shrink to 20/100/500 KB, aspect ratio, borders, outlines, Polaroid, rotate, flip, skew, perspective, split into tiles, combine, overlay, watermark, repeat, symmetry, add text, draw on picture (arrows, boxes, emoji, speech bubbles, steps, blur/pixelate areas), grid, hide parts, details, histogram, measure, EXIF viewer/editor/remover, print as a poster, picture format converter (HEIC, AVIF, JPEG XL, WebP ...), Base64, pixel values, SVG viewer and compressor |
| Picture effects | Brightness, contrast, exposure, gamma, saturation, vibrance, hue, HSL, warmth, levels, equalize, channels, channel split (RGB/HSL/HSV/CMYK/Lab ...), greyscale, threshold and dithering, sepia, duotone, colorize, invert, posterize, solarize, photo filters, vignette, glow, grain, CRT, glitch, JPEG artefacts, halftone, sketch, cartoon, mosaic, pixel sort, rainbow, blur, motion/zoom blur, tilt-shift, sharpen, denoise, pixelate, emboss, edges, swirl/bulge/fisheye/waves, scatter, explode, reduce colours (Game Boy, NES, PICO-8, web-safe ...), remove/replace a colour, opacity, fill transparency, show transparency, silhouette/stencil, clean cut-out edges |
| GIF, video & screen | Animation editor (speed, reverse, boomerang, loop count, frames, fades, crop/resize/rotate, colours, GIF/WebP/APNG/AVIF), any picture effect or text on every frame, analyzer and player, extract frames, pictures to GIF, sprite sheet to GIF, video to GIF/WebP/APNG/AVIF, screen recorder and screenshot |
| Draw & generate | QR codes (links, Wi-Fi, contacts ...), fractal curves (dragon, Koch, Sierpiński, Hilbert, Gosper ...), fractal trees and shapes, L-system generator, text to picture, ASCII art both ways, emoji to picture, scrolling text GIF, placeholders and blank pictures, graph and dot paper |
| Colours | Colour picker from a picture, palette from a picture, colour converter (HEX/RGB/HSL/HSV/CMYK/Lab/LCH ...), lighten/darken/saturate/invert, blend, schemes (complementary, triad ...), gradients (CSS and picture), swatch pictures |
| Text & lists | Case, slugs, sorting, de-duplicating, filtering, numbering, wrapping, aligning, list tools, spaces and line breaks, find and replace, highlight, extract emails/links/numbers, counts and readability, n-grams, reversing, shuffling, fancy Unicode fonts, Zalgo, upside-down, look-alike letters, boxes, printf, columns, Morse, ROT13/Caesar, NATO alphabet |
| Code & data | JSON format/validate/convert/flatten/query/analyze/hide, CSV and TSV viewer/columns/reshape/convert/analyze, XML formatter, YAML ↔ JSON, encoders (Base64/32, URL, HTML, Unicode escapes ...), text ↔ binary/hex/octal/decimal, hashes (MD5, SHA, CRC-32), beautify and minify HTML/CSS/JS/SQL, CSS inliner, syntax highlighter, diff, regex tester and generator, Unicode tools |
| Numbers & maths | Calculator, percentages, rule of three, area, angles, file sizes, aspect ratios, number lists and statistics, digit tricks, bases 2–36, numbers ↔ words, Roman numerals, Gray/BCD/negabinary, fractions, IP addresses, bitwise operations, primes and factors, sequences, digits of π/e/φ, factorials, Pascal's triangle, matrices |
| Date & time | Date differences, adding to dates, clock maths, Unix timestamps, time zones, 12/24 h, durations, Julian dates, date formats, date facts, special dates (Easter, Thanksgiving ...), palindromic dates, pet ages, clock angles, sequences, timelines, calendars, clock pictures, life in weeks, timer, stopwatch |
| Random | Numbers, dice, coins, passwords, strings, UUIDs, IP/MAC addresses, pick winners, colours, dates, test data (JSON/CSV/XML/SQL), lorem ipsum, matrices, noise pictures |
| Files | Split and join files, file ↔ Base64, checksums, file type detection, hex viewer, bytes to file, data to picture, random or corrupted test files, PDF pages to pictures |

The kit's code is in `ui/js/kit/` (`core.js` draws every tool page) and `engines/kit_engine.py`
(EXIF, animations, PDF pages, posters, QR codes, HEIC/JXL reading).

## What was left out on purpose

- The AI tools of imagy.app (upscaling, object removal, colorizing, image generation and the like).
- Tools that need the internet or outside artwork: sharing links, full-page website screenshots, and
  device mockups. Blur face is manual (drag over the face) because finding faces needs an AI model.

- The Qwen / Ollama "autocorrect" in Image to text (an AI language model).
- The U2-Net ONNX model and `onnxruntime` in Remove background. "Detect object" uses the classic
  detector that Create Tools Studio already falls back to when the model is missing.
- Google sign-in, accounts, translation, light/dark switching, and the links into Thumbnail Studio.

## Layout

```
src/everyink/
  __init__.py      window, fullscreen, native Save/Open dialogs
  server.py        local engine routes (Starlette)
  engines/         the converter, compressor, OCR, sprite, video, pixel-art, cutout and tool kit engines
  ui/shell.html    the window layout        ui/css/app.css   the theme
  ui/panels/       each tool's markup       ui/js/           each tool's script
launcher/Splash.cs  the start-up window          installer/  Setup.exe + uninstaller
```

`build_exe.bat` (optional) packs everything into `dist\EveryInk\EveryInk.exe` with PyInstaller.

## Credits

Icons: Font Awesome Free 7 (CC BY 4.0 / SIL OFL 1.1 / MIT), bundled in `ui/vendor/fontawesome`.
Utility CSS generated from Tailwind CSS v3.4 (MIT).
