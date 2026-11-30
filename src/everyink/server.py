"""EveryInk local engine server.

A tiny Starlette app bound to 127.0.0.1 only. It is the private pipe between the EveryInk
window and the Python engines (file bytes go in, results come out) — it is not a website,
needs no login and never talks to the internet.

The routes mirror the ones Remove Background and Convert & Compress Files use inside
Create Tools Studio, so both tools behave the same here.
"""

from __future__ import annotations

import base64
import io
import json
import os
import re
from pathlib import Path
from typing import Any

from starlette.applications import Starlette
from starlette.concurrency import run_in_threadpool
from starlette.requests import Request
from starlette.responses import HTMLResponse, JSONResponse, Response
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles

from everyink import UI_DIR, __version__, load_settings, save_settings
from everyink.lazy_import import lazy_module, warm

# Engines load on first use (keeps start-up fast and light)
bg_remover = lazy_module("everyink.engines.bg_remover", group="bg")
converter = lazy_module("everyink.engines.converter", group="convert")
ocr_engine = lazy_module("everyink.engines.ocr_engine", group="convert")
pixelart_engine = lazy_module("everyink.engines.pixelart_engine", group="convert")
spritesheet_engine = lazy_module("everyink.engines.spritesheet_engine", group="convert")
video_frames_engine = lazy_module("everyink.engines.video_frames_engine", group="convert")
kit_engine = lazy_module("everyink.engines.kit_engine", group="kit")

_TRUE = {"true", "1", "yes", "on"}


# ---------------------------------------------------------------------------
# Small request helpers
# ---------------------------------------------------------------------------

async def _form(request: Request):
    """Parse a multipart/urlencoded body with no practical size caps (local app, local files)."""
    try:
        return await request.form(max_files=10000, max_fields=10000, max_part_size=4 * 1024 * 1024 * 1024)
    except TypeError:  # older Starlette without max_part_size
        return await request.form(max_files=10000, max_fields=10000)


async def _json(request: Request) -> dict[str, Any]:
    try:
        data = await request.json()
    except Exception:
        return {}
    return data if isinstance(data, dict) else {}


def _is_upload(value: Any) -> bool:
    return value is not None and hasattr(value, "read") and hasattr(value, "filename")


def _s(form: Any, key: str, default: str = "") -> str:
    value = form.get(key)
    if value is None or _is_upload(value):
        return default
    return str(value)


def _b(form: Any, key: str, default: bool) -> bool:
    value = form.get(key)
    if value is None or _is_upload(value):
        return default
    return str(value).strip().lower() in _TRUE


def _i(form: Any, key: str, default: int) -> int:
    try:
        return int(float(_s(form, key, str(default))))
    except (TypeError, ValueError):
        return default


def _f(form: Any, key: str, default: float) -> float:
    try:
        return float(_s(form, key, str(default)))
    except (TypeError, ValueError):
        return default


def _digits(form: Any, key: str, default: int | None) -> int | None:
    raw = _s(form, key, "").strip()
    return int(raw) if raw.isdigit() else default


def _json_options(form: Any, key: str = "options") -> dict[str, Any]:
    try:
        opts = json.loads(_s(form, key, "{}") or "{}")
    except Exception:
        return {}
    return opts if isinstance(opts, dict) else {}


def _native(form: Any, key: str = "native_path") -> str | None:
    """A path handed over by the native file picker (the file is read straight from disk)."""
    path = _s(form, key, "").strip()
    return path if path and os.path.isfile(path) else None


async def _upload_bytes(form: Any, key: str = "file") -> tuple[bytes | None, str | None]:
    up = form.get(key)
    if not _is_upload(up):
        return None, None
    return await up.read(), (up.filename or None)


async def _file_or_native(form: Any, default_name: str) -> tuple[bytes | None, str, str | None]:
    """Returns (content, filename, error). content is None when nothing was provided."""
    native = _native(form)
    if native:
        try:
            return Path(native).read_bytes(), Path(native).name, None
        except Exception as exc:
            return None, default_name, f"Failed to read local file: {exc}"
    try:
        content, name = await _upload_bytes(form)
    except Exception as exc:
        return None, default_name, f"Failed to read uploaded file: {exc}"
    return content, (name or default_name), None


def _err(message: str, status: int = 400, **extra: Any) -> JSONResponse:
    return JSONResponse({"error": message, **extra}, status_code=status)


# ---------------------------------------------------------------------------
# App shell
# ---------------------------------------------------------------------------

PANEL_FILES = [
    "bg.html",
    "header_and_convert.html",
    "compressor.html",
    "ocr.html",
    "spritesheet.html",
    "videofps.html",
    "pixelart.html",
    "midi.html",
    "tools_and_footer.html",  # closes the converter section the panels above share
    "kit.html",
]
MODAL_FILES = ["modals.html"]
SCRIPT_FILES = [
    "bg.js",
    "converter.js",
    "compressor.js",
    "midi.js",
    "ocr.js",
    "spritesheet.js",
    "videofps.js",
    "pixelart.js",
    # Tool kit: the frame first, then each category's tools
    "kit/core.js",
    "kit/fx.js",
    "kit/image.js",
    "kit/effects.js",
    "kit/editor.js",
    "kit/anim.js",
    "kit/draw.js",
    "kit/colors.js",
    "kit/text.js",
    "kit/code.js",
    "kit/numbers.js",
    "kit/time.js",
    "kit/random.js",
    "kit/files.js",
]

_page_cache: str | None = None


def render_page() -> str:
    """Assemble the window's single page: shell + tool panels + dialogs + tool scripts."""
    global _page_cache
    if _page_cache is None:
        def read(rel: str) -> str:
            return (UI_DIR / rel).read_text(encoding="utf-8")

        page = read("shell.html")
        page = page.replace("<!-- PANELS_SLOT -->", "\n\n".join(read(f"panels/{name}") for name in PANEL_FILES))
        page = page.replace("<!-- MODALS_SLOT -->", "\n\n".join(read(f"panels/{name}") for name in MODAL_FILES))
        page = page.replace(
            "<!-- SCRIPTS_SLOT -->",
            "\n".join(f'  <script src="/ui/js/{name}?v=__V__"></script>' for name in SCRIPT_FILES),
        )
        _page_cache = page.replace("__V__", __version__)
    return _page_cache


def _clean_rail(value: Any) -> list[dict[str, Any]] | None:
    """The rail's categories as the person arranged them: [{id, name, collapsed, items}]."""
    if not isinstance(value, list):
        return None
    groups: list[dict[str, Any]] = []
    for g in value[:40]:
        if not isinstance(g, dict):
            continue
        # An item is a tool kit section ("kit-image") or any single tool ("t:<tool id>")
        items = [str(t)[:64] for t in g.get("items") or [] if isinstance(t, str)][:300]
        groups.append({
            "id": str(g.get("id") or "")[:24],
            "name": str(g.get("name") or "")[:32],
            "collapsed": bool(g.get("collapsed")),
            "items": items,
        })
    return groups


async def index(request: Request) -> Response:
    # The window's address changes on every start (random port), so the rail layout is kept in
    # settings.json and handed to the page here instead of living in the page's own storage.
    rail = _clean_rail(load_settings().get("rail"))
    saved = json.dumps(rail).replace("<", "\\u003c")
    return HTMLResponse(render_page().replace("__EI_RAIL__", saved), headers={"Cache-Control": "no-store"})


async def rail_save(request: Request) -> JSONResponse:
    data = await _json(request)
    rail = None if data.get("reset") else _clean_rail(data.get("rail"))
    if rail is None and not data.get("reset"):
        return JSONResponse({"error": "Bad layout"}, status_code=400)
    await run_in_threadpool(save_settings, {"rail": rail})
    return JSONResponse({"ok": True})


async def health(request: Request) -> JSONResponse:
    return JSONResponse({"status": "ok", "app": "EveryInk", "version": __version__})


async def warm_engines(request: Request) -> JSONResponse:
    """Preload a tool's engine in the background when its page is opened."""
    data = await _json(request)
    group = str(data.get("tool") or "")
    if group in ("bg", "convert"):
        warm(group)
    return JSONResponse({"ok": True})


# ---------------------------------------------------------------------------
# Remove Background
# ---------------------------------------------------------------------------

async def bg_remove(request: Request) -> JSONResponse:
    form = await _form(request)
    try:
        image_bytes, _ = await _upload_bytes(form, "file")
    except Exception as exc:
        return _err(f"Failed to read uploaded image: {exc}")
    if not image_bytes:
        return _err("No image file was uploaded.")
    hint_bytes = None
    try:
        hint_bytes, _ = await _upload_bytes(form, "hint")
    except Exception:
        hint_bytes = None
    try:
        result = await run_in_threadpool(
            bg_remover.process_image,
            image_bytes,
            tolerance=_f(form, "tolerance", 38.0),
            mode=_s(form, "mode", "smart"),
            force=_b(form, "force", False),
            custom_hex=_s(form, "custom_hex", "").strip() or None,
            hint_bytes=hint_bytes or None,
            full_res=_b(form, "full_res", True),
        )
    except Exception as exc:
        return _err(f"Could not process image: {exc}")
    return JSONResponse(result)


async def bg_status(request: Request) -> JSONResponse:
    return JSONResponse({"ai_available": False})


# ---------------------------------------------------------------------------
# Image to Text (offline Windows OCR)
# ---------------------------------------------------------------------------

async def ocr_scan(request: Request) -> JSONResponse:
    form = await _form(request)
    batch_input: list[dict[str, Any]] = []

    try:
        paths = json.loads(_s(form, "native_paths", "[]") or "[]")
        if isinstance(paths, list):
            for idx, p in enumerate(paths):
                if isinstance(p, str) and p.strip() and os.path.isfile(p):
                    batch_input.append({
                        "id": f"native_{idx}_{Path(p).name}",
                        "filename": Path(p).name,
                        "native_path": p,
                    })
    except Exception:
        pass

    for idx, up in enumerate(form.getlist("files")):
        if _is_upload(up) and up.filename:
            try:
                data = await up.read()
            except Exception:
                continue
            if data:
                batch_input.append({"id": f"upload_{idx}_{up.filename}", "filename": up.filename, "bytes": data})

    if not batch_input:
        return _err("No images provided for text conversion.")

    preset = _s(form, "preset", "auto") or "auto"
    try:
        results = await run_in_threadpool(ocr_engine.scan_batch, batch_input, preset=preset)
        return JSONResponse({"count": len(results), "preset": preset, "results": results})
    except Exception as exc:
        return _err(f"OCR processing failed: {exc}", 500)


async def ocr_scan_base64(request: Request) -> JSONResponse:
    req = await _json(request)
    batch_input: list[dict[str, Any]] = []
    for idx, item in enumerate(req.get("images") or []):
        if not isinstance(item, dict):
            continue
        b64 = str(item.get("base64_data", ""))
        if "," in b64:
            b64 = b64.split(",", 1)[1]
        try:
            raw = base64.b64decode(b64)
        except Exception:
            continue
        batch_input.append({
            "id": f"paste_{idx}_{item.get('filename', 'pasted.png')}",
            "filename": item.get("filename", f"pasted_image_{idx + 1}.png"),
            "bytes": raw,
        })
    if not batch_input:
        return _err("No valid base64 image data received.")
    preset = str(req.get("preset") or "auto")
    try:
        results = await run_in_threadpool(ocr_engine.scan_batch, batch_input, preset=preset)
        return JSONResponse({"count": len(results), "preset": preset, "results": results})
    except Exception as exc:
        return _err(f"OCR processing failed: {exc}", 500)


# ---------------------------------------------------------------------------
# Convert, Compress, Audio <-> MIDI
# ---------------------------------------------------------------------------

async def convert_formats(request: Request) -> JSONResponse:
    return JSONResponse({"categories": converter.FORMAT_CATEGORIES})


async def convert_file(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, error = await _file_or_native(form, "file.bin")
    if error:
        return _err(error)
    if content is None:
        return _err("No file or native_path provided.")
    if not content:
        return _err("Selected file is empty.")
    target = _s(form, "target_format", "").strip()
    if not target:
        return _err("target_format is required.")
    try:
        result = await run_in_threadpool(converter.universal_convert, content, filename, target, _json_options(form))
        return JSONResponse(result)
    except ValueError as exc:
        return _err(str(exc), 400, is_incompatible=True)
    except Exception as exc:
        return _err(f"Conversion error: {exc}", 500)


async def convert_compress(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, error = await _file_or_native(form, "file.bin")
    if error:
        return _err(error)
    if content is None:
        return _err("No file or native_path provided.")
    if not content:
        return _err("Selected file is empty.")
    try:
        result = await run_in_threadpool(converter.universal_compress, content, filename, _json_options(form))
        return JSONResponse(result)
    except Exception as exc:
        return _err(f"Compression error: {exc}", 500)


async def convert_audio_to_midi(request: Request) -> JSONResponse:
    form = await _form(request)
    content, _, error = await _file_or_native(form, "audio")
    if error:
        return _err(error.replace("local file", "local audio file").replace("uploaded file", "audio file"))
    if content is None:
        return _err("No audio file or native_path provided.")
    if not content:
        return _err("Audio file is empty.")
    try:
        result = await run_in_threadpool(
            converter.audio_to_midi,
            content,
            bpm=_i(form, "bpm", 120),
            sensitivity=_f(form, "sensitivity", 0.5),
            min_note_dur_ms=_i(form, "min_note_dur_ms", 40),
            mode=_s(form, "mode", "melody"),
            instrument_program=_i(form, "instrument_program", 0),
        )
        return JSONResponse(result)
    except Exception as exc:
        return _err(f"Audio to MIDI failed: {exc}", 500)


async def convert_midi_to_audio(request: Request) -> JSONResponse:
    form = await _form(request)
    content, _, error = await _file_or_native(form, "song.mid")
    if error:
        return _err(error.replace("local file", "local MIDI file").replace("uploaded file", "MIDI file"))
    if content is None:
        return _err("No MIDI file or native_path provided.")
    if not content:
        return _err("MIDI file is empty.")
    try:
        result = await run_in_threadpool(
            converter.midi_to_audio,
            content,
            sound_type=_s(form, "sound_type", "piano"),
            out_format=_s(form, "out_format", "wav"),
        )
        return JSONResponse(result)
    except Exception as exc:
        return _err(f"MIDI synthesis failed: {exc}", 500)


async def convert_download_zip(request: Request) -> JSONResponse:
    req = await _json(request)
    files = req.get("files") or []
    if not files:
        return _err("No files provided for archive.")
    try:
        files_data = []
        for item in files:
            raw = base64.b64decode(str(item.get("base64_data", "")))
            files_data.append({"filename": item.get("filename", "file.bin"), "data": raw})
        zip_bytes, mime = await run_in_threadpool(converter.compress_archive, files_data, "zip")
        return JSONResponse({
            "filename": req.get("archive_name") or "converted_files.zip",
            "mime_type": mime,
            "base64_data": base64.b64encode(zip_bytes).decode("ascii"),
            "size": len(zip_bytes),
        })
    except Exception as exc:
        return _err(f"Failed to build ZIP archive: {exc}", 500)


# ---------------------------------------------------------------------------
# GIF to Sprite Sheet
# ---------------------------------------------------------------------------

async def gif_sample(request: Request) -> Response:
    kind = request.query_params.get("type", "coin")
    gif_bytes = await run_in_threadpool(spritesheet_engine.create_demo_gif, kind)
    return Response(content=gif_bytes, media_type="image/gif")


async def gif_info(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, error = await _file_or_native(form, "animation.gif")
    if error:
        return _err(error)
    if not content:
        return _err("No GIF file provided.")
    try:
        from PIL import Image

        img = Image.open(io.BytesIO(content))
        meta = spritesheet_engine.extract_gif_metadata(img, len(content))
        meta["filename"] = filename
        return JSONResponse(meta)
    except Exception as exc:
        return _err(f"Failed to inspect GIF: {exc}")


async def gif_to_spritesheet(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, error = await _file_or_native(form, "animation")
    if error:
        return _err(error)
    if not content:
        return _err("No file uploaded or file not found.")
    stem = Path(filename or "animation").stem or "animation"
    try:
        res = await run_in_threadpool(
            spritesheet_engine.convert_gif_to_spritesheet,
            content,
            alignment=_s(form, "alignment", "grid"),
            columns=_digits(form, "columns", 5),
            margin=_digits(form, "margin", 0),
            margin_mode=_s(form, "margin_mode", "normal"),
            tile_width=_digits(form, "tile_width", None) or None,
            tile_height=_digits(form, "tile_height", None) or None,
            ignore_frames=_s(form, "ignore_frames", ""),
            output_format=_s(form, "output_format", "PNG"),
        )
        b64_img = base64.b64encode(res["output_bytes"]).decode("ascii")
        return JSONResponse({
            "success": True,
            "filename": f"{stem}_spritesheet.{res['output_format'].lower()}",
            "mime_type": res["mime_type"],
            "base64_data": b64_img,
            "data_uri": f"data:{res['mime_type']};base64,{b64_img}",
            "width": res["sheet_width"],
            "height": res["sheet_height"],
            "columns": res["columns"],
            "rows": res["rows"],
            "frames_included": res["frames_included"],
            "frames_total": res["frames_total"],
            "file_size": len(res["output_bytes"]),
            "metadata": res["metadata"],
        })
    except Exception as exc:
        return _err(str(exc))


# ---------------------------------------------------------------------------
# Video frame rate & frames
# ---------------------------------------------------------------------------

async def video_sample(request: Request) -> Response:
    kind = request.query_params.get("type", "clock")
    vid_bytes = await run_in_threadpool(video_frames_engine.create_demo_video, kind)
    safe = re.sub(r"[^a-zA-Z0-9_\-]", "_", kind)
    return Response(
        content=vid_bytes,
        media_type="video/mp4",
        headers={"Content-Disposition": f'inline; filename="demo_{safe}.mp4"'},
    )


async def _video_input(form: Any) -> tuple[bytes | str | None, str]:
    native = _native(form)
    if native:
        return native, Path(native).name
    content, name = await _upload_bytes(form)
    return (content or None), (name or "video.mp4")


async def video_info(request: Request) -> JSONResponse:
    form = await _form(request)
    try:
        input_ref, filename = await _video_input(form)
    except Exception as exc:
        return _err(f"Failed to read file: {exc}")
    if input_ref is None:
        return _err("No video file provided.")
    try:
        meta = await run_in_threadpool(video_frames_engine.probe_video, input_ref)
        meta["filename"] = filename
        if isinstance(input_ref, str):
            meta["native_path"] = input_ref
        return JSONResponse(meta)
    except Exception as exc:
        return _err(f"Failed to probe video: {exc}")


async def video_change_fps(request: Request) -> JSONResponse:
    form = await _form(request)
    input_ref, filename = await _video_input(form)
    if input_ref is None:
        return _err("No video provided.")
    stem = Path(filename or "video").stem or "video"
    fps_val = max(1.0, _f(form, "target_fps", 12.0))
    fmt_val = _s(form, "output_format", "mp4")
    try:
        out_bytes, mime_type, meta = await run_in_threadpool(
            video_frames_engine.change_video_fps,
            input_ref,
            target_fps=fps_val,
            mode=_s(form, "mode", "smart"),
            output_format=fmt_val,
        )
        b64_data = base64.b64encode(out_bytes).decode("ascii")
        fps_display = int(fps_val) if fps_val.is_integer() else fps_val
        return JSONResponse({
            "success": True,
            "filename": f"{stem}_{fps_display}fps.{fmt_val}",
            "mime_type": mime_type,
            "data_uri": f"data:{mime_type};base64,{b64_data}",
            "file_size": len(out_bytes),
            "meta": meta,
        })
    except Exception as exc:
        return _err(f"Failed to change video frame rate: {exc}")


async def video_extract_frames(request: Request) -> JSONResponse:
    form = await _form(request)
    input_ref, _ = await _video_input(form)
    if input_ref is None:
        return _err("No video provided.")
    try:
        res = await run_in_threadpool(
            video_frames_engine.extract_video_frames,
            input_ref,
            target_fps=max(1.0, _f(form, "target_fps", 12.0)),
            mode=_s(form, "mode", "smart"),
            image_format=_s(form, "image_format", "png"),
            max_frames=_i(form, "max_frames", 300),
        )
        return JSONResponse(res)
    except Exception as exc:
        return _err(f"Failed to extract video frames: {exc}")


async def video_frames_zip(request: Request) -> Response:
    req = await _json(request)
    try:
        target_fps = float(req.get("target_fps", 12.0))
        image_format = str(req.get("image_format", "png"))
        zip_bytes = await run_in_threadpool(
            video_frames_engine.create_frames_zip,
            req.get("frames") or [],
            target_fps=target_fps,
            image_format=image_format,
        )
        safe_name = re.sub(r"[^a-zA-Z0-9_\-]", "_", str(req.get("base_filename", "video_frames")))
        fps_display = int(target_fps) if target_fps.is_integer() else target_fps
        filename = f"{safe_name}_{fps_display}fps_{image_format}.zip"
        return Response(
            content=zip_bytes,
            media_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )
    except Exception as exc:
        return _err(f"Failed to generate zip: {exc}")


# ---------------------------------------------------------------------------
# Image to Pixel Art
# ---------------------------------------------------------------------------

async def pixelart_sample(request: Request) -> Response:
    try:
        raw = await run_in_threadpool(pixelart_engine.generate_pixel_sample, request.query_params.get("type", "sunset"))
        return Response(content=raw, media_type="image/png")
    except Exception as exc:
        return _err(f"Failed to generate sample: {exc}")


async def pixelart(request: Request) -> JSONResponse:
    try:
        form = await _form(request)
        raw_bytes, _ = await _upload_bytes(form)
        if not raw_bytes:
            raw_b64 = _s(form, "image_base64", "")
            if raw_b64:
                raw_bytes = base64.b64decode(raw_b64.split(",")[-1] if "," in raw_b64 else raw_b64)
        if not raw_bytes:
            return _err("No image file or image data provided.")
        res = await run_in_threadpool(
            pixelart_engine.process_pixel_art,
            raw_bytes,
            pixel_size=_i(form, "pixel_size", 8),
            brightness=_i(form, "brightness", 0),
            contrast=_i(form, "contrast", 0),
            saturation=_i(form, "saturation", 0),
            output_format=_s(form, "output_format", "png"),
            keep_high_res=_b(form, "keep_high_res", True),
            palette_mode=_s(form, "palette_mode", "none"),
        )
        return JSONResponse(res)
    except Exception as exc:
        return _err(f"Failed to process pixel art: {exc}")


# ---------------------------------------------------------------------------
# Tool kit (Image editor, Animations, Files ... see engines/kit_engine.py).
# Most kit tools run in the window; these routes do the jobs a browser cannot.
# ---------------------------------------------------------------------------

def _file_out(name: str, data: bytes, ext: str | None = None) -> dict[str, Any]:
    ext = (ext or Path(name).suffix.lstrip(".") or "bin").lower()
    mime = kit_engine.MIME.get(ext, "application/octet-stream")
    return {"filename": name, "mime_type": mime, "size": len(data), "base64_data": base64.b64encode(data).decode("ascii")}


async def _kit_input(form: Any, default: str = "file") -> tuple[bytes | None, str, JSONResponse | None]:
    content, filename, error = await _file_or_native(form, default)
    if error:
        return None, filename, _err(error)
    if not content:
        return None, filename, _err("Choose a file first.")
    return content, filename, None


async def kit_status(request: Request) -> JSONResponse:
    found = await run_in_threadpool(kit_engine.register_plugins)
    try:
        import pypdfium2  # noqa: F401
        found["pdf"] = True
    except Exception:
        found["pdf"] = False
    try:
        import segno  # noqa: F401
        found["qr"] = True
    except Exception:
        found["qr"] = False
    return JSONResponse(found)


async def kit_decode(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, bad = await _kit_input(form, "picture")
    if bad:
        return bad
    try:
        res = await run_in_threadpool(kit_engine.decode_to_png, content)
        b64 = base64.b64encode(res.pop("png")).decode("ascii")
        return JSONResponse({**res, "data_uri": f"data:image/png;base64,{b64}"})
    except Exception as exc:
        return _err(str(exc))


async def kit_exif_read(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, bad = await _kit_input(form, "photo")
    if bad:
        return bad
    try:
        return JSONResponse(await run_in_threadpool(kit_engine.exif_read, content))
    except Exception as exc:
        return _err(str(exc))


async def kit_exif_write(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, bad = await _kit_input(form, "photo")
    if bad:
        return bad
    try:
        out, ext = await run_in_threadpool(
            kit_engine.exif_write, content, _json_options(form, "fields"),
            _b(form, "remove_all", False), _b(form, "remove_gps", False),
        )
        stem = Path(filename).stem or "photo"
        suffix = "_no_exif" if _b(form, "remove_all", False) else "_edited"
        return JSONResponse({"file": _file_out(f"{stem}{suffix}.{ext}", out, ext)})
    except Exception as exc:
        return _err(str(exc))


async def kit_anim_info(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, bad = await _kit_input(form, "animation")
    if bad:
        return bad
    try:
        return JSONResponse(await run_in_threadpool(kit_engine.anim_info, content))
    except Exception as exc:
        return _err(str(exc))


async def kit_anim_edit(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, bad = await _kit_input(form, "animation")
    if bad:
        return bad
    ops = _json_options(form, "ops")
    stem = Path(filename).stem or "animation"
    try:
        res = await run_in_threadpool(kit_engine.anim_edit, content, ops)
        if "frames" in res:
            files = [_file_out(f"{stem}_frame_{i + 1:03d}.png", b, "png") for i, b in enumerate(res["frames"])]
            return JSONResponse({"files": files, "durations": res["durations"]})
        data = res.pop("bytes")
        ext = res.pop("ext")
        return JSONResponse({"file": _file_out(f"{stem}_edited.{ext}", data, ext), **res})
    except Exception as exc:
        return _err(str(exc))


async def kit_anim_from_frames(request: Request) -> JSONResponse:
    form = await _form(request)
    images = [await up.read() for up in form.getlist("files") if _is_upload(up)]
    if not images:
        return _err("Add the pictures that make up the animation.")
    try:
        durations = [int(v) for v in json.loads(_s(form, "durations", "[]") or "[]")]
    except Exception:
        durations = []
    try:
        out, ext = await run_in_threadpool(
            kit_engine.frames_to_animation, images, _i(form, "frame_ms", 100), _s(form, "format", "gif"),
            _i(form, "loop", 0), _s(form, "fit", "first"), durations,
        )
        return JSONResponse({"file": _file_out(f"animation.{ext}", out, ext)})
    except Exception as exc:
        return _err(str(exc))


async def kit_anim_from_sheet(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, bad = await _kit_input(form, "sheet")
    if bad:
        return bad
    try:
        out, ext = await run_in_threadpool(
            kit_engine.sheet_to_animation, content, _i(form, "cols", 4), _i(form, "rows", 1), _i(form, "count", 0),
            _i(form, "frame_ms", 100), _s(form, "format", "gif"), _i(form, "loop", 0),
        )
        return JSONResponse({"file": _file_out(f"{Path(filename).stem or 'sheet'}_animation.{ext}", out, ext)})
    except Exception as exc:
        return _err(str(exc))


async def kit_anim_from_video(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, bad = await _kit_input(form, "video")
    if bad:
        return bad
    try:
        out, ext = await run_in_threadpool(
            kit_engine.video_to_animation, content, _s(form, "format", "gif"), _f(form, "fps", 12),
            _i(form, "width", 480), _f(form, "start", 0), _f(form, "duration", 0), _i(form, "loop", 0),
        )
        return JSONResponse({"file": _file_out(f"{Path(filename).stem or 'clip'}.{ext}", out, ext)})
    except Exception as exc:
        return _err(str(exc))


async def kit_pdf_to_images(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, bad = await _kit_input(form, "document.pdf")
    if bad:
        return bad
    stem = Path(filename).stem or "document"
    try:
        pages = await run_in_threadpool(
            kit_engine.pdf_to_images, content, _s(form, "format", "png"), _i(form, "dpi", 150),
            _s(form, "pages", ""), _i(form, "quality", 90),
        )
        return JSONResponse({"files": [_file_out(f"{stem}_{name}", data) for name, data in pages]})
    except Exception as exc:
        return _err(f"Could not read that PDF: {exc}")


async def kit_poster(request: Request) -> JSONResponse:
    form = await _form(request)
    content, filename, bad = await _kit_input(form, "picture")
    if bad:
        return bad
    try:
        pdf = await run_in_threadpool(
            kit_engine.poster_pdf, content, _i(form, "cols", 2), _i(form, "rows", 2), _s(form, "paper", "a4"),
            _b(form, "landscape", False), _f(form, "margin", 10), _f(form, "overlap", 5), _b(form, "cut_marks", True),
            _i(form, "dpi", 200),
        )
        return JSONResponse({"file": _file_out(f"{Path(filename).stem or 'poster'}_poster.pdf", pdf, "pdf")})
    except Exception as exc:
        return _err(str(exc))


async def kit_qr(request: Request) -> JSONResponse:
    data = await _json(request)
    text = str(data.get("text") or "")
    level = str(data.get("error") or "m")
    try:
        border = int(data.get("border")) if data.get("border") is not None else 4
        out, ext = await run_in_threadpool(
            kit_engine.qr_code, text, str(data.get("format") or "png"), level, int(data.get("scale") or 10),
            border, str(data.get("dark") or "#000000"), str(data.get("light") or "#ffffff"),
        )
        info = await run_in_threadpool(kit_engine.qr_info, text, level)
        return JSONResponse({"file": _file_out(f"qr_code.{ext}", out, ext), **info})
    except Exception as exc:
        return _err(str(exc))


routes = [
    Route("/", index),
    Route("/api/health", health),
    Route("/api/warm", warm_engines, methods=["POST"]),
    Route("/api/rail", rail_save, methods=["POST"]),
    Route("/api/bg/remove", bg_remove, methods=["POST"]),
    Route("/api/bg/status", bg_status),
    Route("/api/ocr/scan", ocr_scan, methods=["POST"]),
    Route("/api/ocr/scan-base64", ocr_scan_base64, methods=["POST"]),
    Route("/api/convert/formats", convert_formats),
    Route("/api/convert/file", convert_file, methods=["POST"]),
    Route("/api/convert/compress", convert_compress, methods=["POST"]),
    Route("/api/convert/audio-to-midi", convert_audio_to_midi, methods=["POST"]),
    Route("/api/convert/midi-to-audio", convert_midi_to_audio, methods=["POST"]),
    Route("/api/convert/download-zip", convert_download_zip, methods=["POST"]),
    Route("/api/convert/gif-sample", gif_sample),
    Route("/api/convert/gif-info", gif_info, methods=["POST"]),
    Route("/api/convert/gif-to-spritesheet", gif_to_spritesheet, methods=["POST"]),
    Route("/api/convert/video-sample", video_sample),
    Route("/api/convert/video-info", video_info, methods=["POST"]),
    Route("/api/convert/video-change-fps", video_change_fps, methods=["POST"]),
    Route("/api/convert/video-extract-frames", video_extract_frames, methods=["POST"]),
    Route("/api/convert/video-frames-zip", video_frames_zip, methods=["POST"]),
    Route("/api/convert/pixelart-sample", pixelart_sample),
    Route("/api/convert/pixelart", pixelart, methods=["POST"]),
    Route("/api/kit/status", kit_status),
    Route("/api/kit/decode", kit_decode, methods=["POST"]),
    Route("/api/kit/exif/read", kit_exif_read, methods=["POST"]),
    Route("/api/kit/exif/write", kit_exif_write, methods=["POST"]),
    Route("/api/kit/anim/info", kit_anim_info, methods=["POST"]),
    Route("/api/kit/anim/edit", kit_anim_edit, methods=["POST"]),
    Route("/api/kit/anim/from-frames", kit_anim_from_frames, methods=["POST"]),
    Route("/api/kit/anim/from-sheet", kit_anim_from_sheet, methods=["POST"]),
    Route("/api/kit/anim/from-video", kit_anim_from_video, methods=["POST"]),
    Route("/api/kit/pdf/to-images", kit_pdf_to_images, methods=["POST"]),
    Route("/api/kit/poster", kit_poster, methods=["POST"]),
    Route("/api/kit/qr", kit_qr, methods=["POST"]),
    Mount("/ui", app=StaticFiles(directory=str(UI_DIR)), name="ui"),
]

app = Starlette(routes=routes)
