"""Engine for the EveryInk tool kit (the many small tools in Image editor, Animations, Files ...).

Most kit tools run in the window itself (canvas and plain JavaScript). This module covers the
jobs the window cannot do on its own:

- reading any picture format (HEIC, JPEG XL, AVIF, TIFF, ICO ...) and handing back a PNG
- EXIF: read every tag (with GPS), edit common tags, strip all or only the location
- animations (GIF, animated WebP / PNG / AVIF): inspect, edit frame by frame, re-encode
- video clips to animated GIF / WebP / APNG / AVIF, sprite sheets to animations
- PDF pages to pictures, a big picture printed as a poster over several pages
- QR codes

Everything is offline. Optional format plugins (pillow-heif, pillow-jxl-plugin, pypdfium2, segno)
are imported on first use, so a missing one only disables its own tool.
"""

from __future__ import annotations

import io
import math
import os
import re
import shutil
import subprocess
import tempfile
from fractions import Fraction
from pathlib import Path
from typing import Any

from PIL import ExifTags, Image, ImageChops, ImageDraw, ImageOps, ImageSequence, TiffImagePlugin

_PLUGINS_DONE = False


def register_plugins() -> dict[str, bool]:
    """Teach Pillow the extra formats once (HEIC/HEIF and JPEG XL)."""
    global _PLUGINS_DONE
    found = {"heic": False, "jxl": False}
    try:
        import pillow_heif  # type: ignore

        if not _PLUGINS_DONE:
            pillow_heif.register_heif_opener()
        found["heic"] = True
    except Exception:
        pass
    try:
        import pillow_jxl  # type: ignore  # noqa: F401  (importing registers the plugin)

        found["jxl"] = True
    except Exception:
        pass
    _PLUGINS_DONE = True
    return found


def _open(data: bytes) -> Image.Image:
    register_plugins()
    try:
        img = Image.open(io.BytesIO(data))
        img.load()
        return img
    except Exception as exc:
        if data.lstrip()[:5] in (b"<svg ", b"<?xml") or b"<svg" in data[:256]:
            from everyink.engines.converter import _svg_to_raster

            img = Image.open(io.BytesIO(_svg_to_raster(data)))
            img.load()
            return img
        raise ValueError(f"This file could not be read as a picture ({exc}).") from exc


def _png(img: Image.Image) -> bytes:
    buf = io.BytesIO()
    if img.mode not in ("RGB", "RGBA", "L", "LA"):
        img = img.convert("RGBA")
    img.save(buf, format="PNG")
    return buf.getvalue()


MIME = {
    "png": "image/png", "apng": "image/apng", "jpg": "image/jpeg", "jpeg": "image/jpeg", "webp": "image/webp",
    "gif": "image/gif", "avif": "image/avif", "bmp": "image/bmp", "tiff": "image/tiff", "pdf": "application/pdf",
    "svg": "image/svg+xml", "jxl": "image/jxl", "zip": "application/zip",
}


# ---------------------------------------------------------------------------
# Any picture -> PNG (so the window's canvas tools can open HEIC, JXL, TIFF ...)
# ---------------------------------------------------------------------------

def decode_to_png(data: bytes) -> dict[str, Any]:
    img = _open(data)
    fmt = (img.format or "").upper()
    frames = getattr(img, "n_frames", 1) or 1
    img = ImageOps.exif_transpose(img) or img
    return {"png": _png(img), "width": img.width, "height": img.height, "format": fmt, "frames": frames}


# ---------------------------------------------------------------------------
# EXIF
# ---------------------------------------------------------------------------

def _plain(value: Any) -> Any:
    if isinstance(value, bytes):
        try:
            text = value.decode("utf-8").rstrip("\x00")
            if text.isprintable():
                return text
        except Exception:
            pass
        return f"<{len(value)} bytes>"
    if isinstance(value, (TiffImagePlugin.IFDRational, Fraction)):
        try:
            f = float(value)
            return round(f, 6) if not math.isnan(f) else str(value)
        except Exception:
            return str(value)
    if isinstance(value, tuple):
        return [_plain(v) for v in value]
    if isinstance(value, dict):
        return {str(k): _plain(v) for k, v in value.items()}
    return value


def _gps_decimal(gps: dict[int, Any]) -> tuple[float, float] | None:
    try:
        def conv(vals: Any) -> float:
            d, m, s = (float(v) for v in vals)
            return d + m / 60.0 + s / 3600.0

        lat = conv(gps[2])
        lon = conv(gps[4])
        if str(gps.get(1, "N")).upper().startswith("S"):
            lat = -lat
        if str(gps.get(3, "E")).upper().startswith("W"):
            lon = -lon
        return round(lat, 7), round(lon, 7)
    except Exception:
        return None


def exif_read(data: bytes) -> dict[str, Any]:
    img = _open(data)
    exif = img.getexif()
    tags: list[dict[str, Any]] = []
    for tag_id, value in exif.items():
        tags.append({"group": "Image", "id": tag_id, "name": ExifTags.TAGS.get(tag_id, f"Tag {tag_id}"), "value": _plain(value)})
    for ifd_id, group in ((ExifTags.IFD.Exif, "Photo"), (ExifTags.IFD.Interop, "Interop")):
        try:
            for tag_id, value in exif.get_ifd(ifd_id).items():
                tags.append({"group": group, "id": tag_id, "name": ExifTags.TAGS.get(tag_id, f"Tag {tag_id}"), "value": _plain(value)})
        except Exception:
            pass
    gps_pos = None
    try:
        gps = exif.get_ifd(ExifTags.IFD.GPSInfo)
        for tag_id, value in gps.items():
            tags.append({"group": "GPS", "id": tag_id, "name": ExifTags.GPSTAGS.get(tag_id, f"GPS {tag_id}"), "value": _plain(value)})
        if gps:
            gps_pos = _gps_decimal(gps)
    except Exception:
        pass
    info = {
        "format": img.format,
        "mode": img.mode,
        "width": img.width,
        "height": img.height,
        "frames": getattr(img, "n_frames", 1) or 1,
        "dpi": _plain(img.info.get("dpi")) if img.info.get("dpi") else None,
        "icc_profile": bool(img.info.get("icc_profile")),
        "has_xmp": bool(img.info.get("xmp") or img.info.get("XML:com.adobe.xmp")),
        "file_size": len(data),
    }
    return {"info": info, "tags": tags, "gps": gps_pos}


EDITABLE_TAGS = {
    "ImageDescription": 0x010E, "Make": 0x010F, "Model": 0x0110, "Software": 0x0131, "DateTime": 0x0132,
    "Artist": 0x013B, "Copyright": 0x8298, "Orientation": 0x0112,
}
PHOTO_TAGS = {"DateTimeOriginal": 0x9003, "DateTimeDigitized": 0x9004, "UserComment": 0x9286, "LensModel": 0xA434}


def _save_like(img: Image.Image, fmt: str, exif: Any | None, keep_icc: bool = True) -> tuple[bytes, str]:
    fmt = (fmt or "PNG").upper()
    buf = io.BytesIO()
    kw: dict[str, Any] = {}
    if exif is not None:
        kw["exif"] = exif
    if keep_icc and img.info.get("icc_profile"):
        kw["icc_profile"] = img.info["icc_profile"]
    if fmt in ("JPEG", "MPO"):
        im = img.convert("RGB") if img.mode not in ("RGB", "L", "CMYK") else img
        im.save(buf, format="JPEG", quality=95, subsampling="keep" if img.format == "JPEG" else 0, **kw)
        return buf.getvalue(), "jpg"
    if fmt == "WEBP":
        img.save(buf, format="WEBP", quality=95, **kw)
        return buf.getvalue(), "webp"
    if fmt == "TIFF":
        img.save(buf, format="TIFF", **kw)
        return buf.getvalue(), "tiff"
    if fmt == "AVIF":
        img.save(buf, format="AVIF", quality=90, **kw)
        return buf.getvalue(), "avif"
    if fmt == "HEIF":
        register_plugins()
        img.save(buf, format="HEIF", quality=95, **kw)
        return buf.getvalue(), "heic"
    img.save(buf, format="PNG", **kw)
    return buf.getvalue(), "png"


def exif_write(data: bytes, fields: dict[str, Any], remove_all: bool = False, remove_gps: bool = False) -> tuple[bytes, str]:
    img = _open(data)
    fmt = img.format or "PNG"
    if remove_all:
        # A brand-new image built from the raw pixels carries no EXIF, XMP, GPS or comments
        base = ImageOps.exif_transpose(img) or img
        if base.mode == "P":
            base = base.convert("RGBA")
        clean = Image.frombytes(base.mode, base.size, base.tobytes())
        return _save_like(clean, fmt, None, keep_icc=False)
    exif = img.getexif()
    if remove_gps:
        try:
            del exif[ExifTags.IFD.GPSInfo]
        except KeyError:
            pass
    photo = exif.get_ifd(ExifTags.IFD.Exif)
    for name, value in (fields or {}).items():
        value = "" if value is None else str(value)
        if name in EDITABLE_TAGS:
            tag = EDITABLE_TAGS[name]
            if value == "":
                exif.pop(tag, None)
            elif name == "Orientation":
                exif[tag] = max(1, min(8, int(value)))
            else:
                exif[tag] = value
        elif name in PHOTO_TAGS:
            tag = PHOTO_TAGS[name]
            if value == "":
                photo.pop(tag, None)
            else:
                photo[tag] = value
    return _save_like(img, fmt, exif.tobytes())


# ---------------------------------------------------------------------------
# Animations
# ---------------------------------------------------------------------------

def _frames(img: Image.Image) -> tuple[list[Image.Image], list[int]]:
    frames: list[Image.Image] = []
    durations: list[int] = []
    default = int(img.info.get("duration", 100) or 100)
    for frame in ImageSequence.Iterator(img):
        frames.append(frame.convert("RGBA").copy())
        durations.append(int(frame.info.get("duration", default) or default))
    return frames, durations


def plays_of(img: Image.Image) -> int:
    """How many times the animation plays (0 = forever). GIF stores repeats, the others store plays."""
    raw = img.info.get("loop")
    if (img.format or "").upper() == "GIF":
        return 1 if raw is None else (0 if raw == 0 else int(raw) + 1)
    return int(raw or 0)


def anim_info(data: bytes) -> dict[str, Any]:
    img = _open(data)
    frames, durations = _frames(img)
    total = sum(durations)
    loop = plays_of(img)
    transparent = any(f.getextrema()[3][0] < 255 for f in frames[:50])
    colors = None
    try:
        colors = len(frames[0].convert("RGB").getcolors(1 << 24) or [])
    except Exception:
        pass
    return {
        "format": img.format,
        "width": img.width,
        "height": img.height,
        "frame_count": len(frames),
        "durations_ms": durations,
        "total_ms": total,
        "fps": round(len(frames) / (total / 1000.0), 2) if total else None,
        "loop": loop,
        "loop_text": "forever" if loop == 0 else ("plays once" if loop == 1 else f"plays {loop} times"),
        "animated": len(frames) > 1,
        "transparent": transparent,
        "first_frame_colors": colors,
        "file_size": len(data),
    }


def _parse_ranges(spec: str, count: int) -> set[int]:
    """'1,3,5-7' (1-based) -> {0, 2, 4, 5, 6}"""
    out: set[int] = set()
    for part in re.split(r"[,\s]+", spec or ""):
        if not part:
            continue
        m = re.fullmatch(r"(\d+)\s*-\s*(\d+)", part)
        if m:
            a, b = int(m.group(1)), int(m.group(2))
            out.update(i - 1 for i in range(min(a, b), max(a, b) + 1) if 1 <= i <= count)
        elif part.isdigit() and 1 <= int(part) <= count:
            out.add(int(part) - 1)
    return out


def _hex(color: str, alpha: int = 255) -> tuple[int, int, int, int]:
    c = (color or "#ffffff").lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    try:
        return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16), alpha
    except Exception:
        return 255, 255, 255, alpha


def encode_animation(frames: list[Image.Image], durations: list[int], fmt: str, loop: int = 0, colors: int = 256) -> tuple[bytes, str]:
    """loop = number of plays, 0 = forever."""
    fmt = (fmt or "gif").lower()
    loop = max(0, int(loop or 0))
    buf = io.BytesIO()
    durations = [max(10, int(d)) for d in durations]
    if not frames:
        raise ValueError("There are no frames left to save.")
    if fmt == "gif":
        pal: list[Image.Image] = []
        for f in frames:
            alpha = f.getchannel("A")
            rgb = f.convert("RGB").quantize(colors=max(2, min(255, colors)), method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG)
            if alpha.getextrema()[0] < 128:
                # keep index 255 for transparency
                p = rgb.copy()
                mask = alpha.point(lambda a: 255 if a < 128 else 0)
                p.paste(255, mask=mask)
                p.info["transparency"] = 255
                pal.append(p)
            else:
                pal.append(rgb)
        extra: dict[str, Any] = {"transparency": 255} if "transparency" in pal[0].info else {}
        for p in pal:  # frames keep the source's loop value in .info, which Pillow would reuse
            p.info.pop("loop", None)
        if loop != 1:  # a GIF without the loop block plays once
            extra["loop"] = 0 if loop == 0 else loop - 1
        pal[0].save(buf, format="GIF", save_all=True, append_images=pal[1:], duration=durations, disposal=2, optimize=False, **extra)
        return buf.getvalue(), "gif"
    if fmt == "webp":
        frames[0].save(buf, format="WEBP", save_all=True, append_images=frames[1:], duration=durations, loop=loop, quality=90, method=4)
        return buf.getvalue(), "webp"
    if fmt in ("apng", "png"):
        frames[0].save(buf, format="PNG", save_all=True, append_images=frames[1:], duration=durations, loop=loop, disposal=1)
        return buf.getvalue(), "png"
    if fmt == "avif":
        frames[0].save(buf, format="AVIF", save_all=True, append_images=frames[1:], duration=durations, loop=loop, quality=75)
        return buf.getvalue(), "avif"
    raise ValueError(f"Unknown animation format: {fmt}")


def anim_edit(data: bytes, ops: dict[str, Any]) -> dict[str, Any]:
    img = _open(data)
    frames, durations = _frames(img)
    loop = plays_of(img)
    n = len(frames)

    # frame selection
    if ops.get("remove_frames"):
        drop = _parse_ranges(str(ops["remove_frames"]), n)
        keep = [i for i in range(n) if i not in drop]
        frames = [frames[i] for i in keep]
        durations = [durations[i] for i in keep]
    if ops.get("keep_frames"):
        keep_set = _parse_ranges(str(ops["keep_frames"]), len(frames))
        idx = sorted(keep_set)
        frames = [frames[i] for i in idx]
        durations = [durations[i] for i in idx]
    every = int(ops.get("keep_every") or 1)
    if every > 1:
        merged: list[int] = []
        for i in range(0, len(frames), every):
            merged.append(sum(durations[i:i + every]))
        frames = frames[::every]
        durations = merged
    if ops.get("shuffle"):
        import random

        order = list(range(len(frames)))
        random.shuffle(order)
        frames = [frames[i] for i in order]
        durations = [durations[i] for i in order]

    # timing
    if ops.get("reverse"):
        frames.reverse()
        durations.reverse()
    if ops.get("boomerang") and len(frames) > 2:
        frames = frames + frames[-2:0:-1]
        durations = durations + durations[-2:0:-1]
    speed = float(ops.get("speed") or 1.0)
    if speed > 0 and abs(speed - 1.0) > 1e-6:
        durations = [max(10, int(round(d / speed))) for d in durations]
    if ops.get("frame_ms"):
        durations = [max(10, int(ops["frame_ms"]))] * len(frames)
    if ops.get("total_ms"):
        total = max(1, sum(durations))
        factor = float(ops["total_ms"]) / total
        durations = [max(10, int(round(d * factor))) for d in durations]
    if ops.get("pause_last_ms"):
        durations[-1] = durations[-1] + int(ops["pause_last_ms"])
    if ops.get("loop") is not None and str(ops.get("loop")) != "":
        loop = int(ops["loop"])

    # geometry
    if ops.get("crop"):
        x, y, w, h = (int(round(float(v))) for v in ops["crop"])
        frames = [f.crop((x, y, x + w, y + h)) for f in frames]
    if ops.get("resize"):
        w, h = (int(v) for v in ops["resize"])
        if w > 0 or h > 0:
            ow, oh = frames[0].size
            if w <= 0:
                w = max(1, round(ow * h / oh))
            if h <= 0:
                h = max(1, round(oh * w / ow))
            resample = Image.Resampling.NEAREST if ops.get("pixelated") else Image.Resampling.LANCZOS
            frames = [f.resize((w, h), resample) for f in frames]
    rot = float(ops.get("rotate") or 0)
    if rot:
        frames = [f.rotate(-rot, resample=Image.Resampling.BICUBIC, expand=True) for f in frames]
    if ops.get("flip_h"):
        frames = [ImageOps.mirror(f) for f in frames]
    if ops.get("flip_v"):
        frames = [ImageOps.flip(f) for f in frames]
    pad = int(ops.get("border") or 0)
    if pad > 0:
        color = _hex(str(ops.get("border_color") or "#000000"))
        out = []
        for f in frames:
            canvas = Image.new("RGBA", (f.width + 2 * pad, f.height + 2 * pad), color)
            canvas.alpha_composite(f, (pad, pad))
            out.append(canvas)
        frames = out
    radius = int(ops.get("round_corners") or 0)
    if radius > 0 or ops.get("circle"):
        w, h = frames[0].size
        mask = Image.new("L", (w, h), 0)
        d = ImageDraw.Draw(mask)
        if ops.get("circle"):
            s = min(w, h)
            frames = [f.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)) for f in frames]
            mask = Image.new("L", (s, s), 0)
            ImageDraw.Draw(mask).ellipse((0, 0, s - 1, s - 1), fill=255)
        else:
            d.rounded_rectangle((0, 0, w - 1, h - 1), radius=radius, fill=255)
        out = []
        for f in frames:
            a = ImageChops.multiply(f.getchannel("A"), mask)
            f = f.copy()
            f.putalpha(a)
            out.append(f)
        frames = out

    # colour
    if ops.get("grayscale"):
        frames = [Image.merge("RGBA", (*([ImageOps.grayscale(f)] * 3), f.getchannel("A"))) for f in frames]
    if ops.get("invert"):
        frames = [Image.merge("RGBA", (*ImageOps.invert(f.convert("RGB")).split(), f.getchannel("A"))) for f in frames]
    if ops.get("background"):
        color = _hex(str(ops["background"]))
        out = []
        for f in frames:
            bg = Image.new("RGBA", f.size, color)
            bg.alpha_composite(f)
            out.append(bg)
        frames = out
    fade_in = int(ops.get("fade_in") or 0)
    fade_out = int(ops.get("fade_out") or 0)
    if fade_in or fade_out:
        color = _hex(str(ops.get("fade_color") or "#000000"))
        out = []
        count = len(frames)
        for i, f in enumerate(frames):
            t = 1.0
            if fade_in and i < fade_in:
                t = min(t, (i + 1) / (fade_in + 1))
            if fade_out and i >= count - fade_out:
                t = min(t, (count - i) / (fade_out + 1))
            if t < 1.0:
                bg = Image.new("RGBA", f.size, color)
                f = Image.blend(bg, f, t)
            out.append(f)
        frames = out

    fmt = str(ops.get("format") or (img.format or "gif")).lower()
    if fmt == "frames":
        return {"frames": [_png(f) for f in frames], "durations": durations}
    colors = int(ops.get("colors") or 256)
    out_bytes, ext = encode_animation(frames, durations, fmt, loop=loop, colors=colors)
    return {"bytes": out_bytes, "ext": ext, "frame_count": len(frames), "total_ms": sum(durations), "width": frames[0].width, "height": frames[0].height}


def frames_to_animation(images: list[bytes], frame_ms: int, fmt: str, loop: int = 0, fit: str = "first",
                        durations: list[int] | None = None) -> tuple[bytes, str]:
    frames = [ImageOps.exif_transpose(_open(b)).convert("RGBA") for b in images]
    if not frames:
        raise ValueError("Add at least one picture.")
    w, h = frames[0].size
    if fit == "largest":
        w = max(f.width for f in frames)
        h = max(f.height for f in frames)
    out = []
    for f in frames:
        if f.size != (w, h):
            canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
            f = ImageOps.contain(f, (w, h))
            canvas.alpha_composite(f, ((w - f.width) // 2, (h - f.height) // 2))
            f = canvas
        out.append(f)
    if not durations or len(durations) != len(out):
        durations = [frame_ms] * len(out)
    return encode_animation(out, durations, fmt, loop=loop)


def sheet_to_animation(data: bytes, cols: int, rows: int, count: int, frame_ms: int, fmt: str, loop: int = 0) -> tuple[bytes, str]:
    sheet = _open(data).convert("RGBA")
    cols, rows = max(1, cols), max(1, rows)
    tw, th = sheet.width // cols, sheet.height // rows
    frames = []
    for r in range(rows):
        for c in range(cols):
            if count and len(frames) >= count:
                break
            frames.append(sheet.crop((c * tw, r * th, (c + 1) * tw, (r + 1) * th)))
    return encode_animation(frames, [frame_ms] * len(frames), fmt, loop=loop)


def video_to_animation(data: bytes, fmt: str, fps: float = 12, width: int = 480, start: float = 0, duration: float = 0, loop: int = 0) -> tuple[bytes, str]:
    from everyink.engines.converter import get_ffmpeg_exe

    exe = get_ffmpeg_exe()
    tmp = tempfile.mkdtemp(prefix="everyink_anim_")
    try:
        src = os.path.join(tmp, "in.bin")
        with open(src, "wb") as fh:
            fh.write(data)
        vf = f"fps={max(1.0, min(60.0, fps))}"
        if width and width > 0:
            vf += f",scale={int(width)}:-2:flags=lanczos"
        cmd = [exe, "-hide_banner", "-loglevel", "error", "-y"]
        if start > 0:
            cmd += ["-ss", str(start)]
        cmd += ["-i", src]
        if duration > 0:
            cmd += ["-t", str(duration)]
        cmd += ["-vf", vf, "-frames:v", "1500", os.path.join(tmp, "f_%05d.png")]
        flags = 0x08000000 if os.name == "nt" else 0  # CREATE_NO_WINDOW
        proc = subprocess.run(cmd, capture_output=True, creationflags=flags, timeout=600)
        files = sorted(p for p in os.listdir(tmp) if p.startswith("f_"))
        if not files:
            raise ValueError("No frames could be read from that video. " + proc.stderr.decode("utf-8", "ignore")[-300:])
        frames = []
        for name in files:
            with Image.open(os.path.join(tmp, name)) as im:
                frames.append(im.convert("RGBA").copy())
        ms = int(round(1000.0 / max(1.0, fps)))
        return encode_animation(frames, [ms] * len(frames), fmt, loop=loop)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ---------------------------------------------------------------------------
# PDF pages -> pictures
# ---------------------------------------------------------------------------

def pdf_to_images(data: bytes, fmt: str = "png", dpi: int = 150, pages: str = "", quality: int = 90) -> list[tuple[str, bytes]]:
    import pypdfium2 as pdfium  # type: ignore

    pdf = pdfium.PdfDocument(data)
    try:
        count = len(pdf)
        wanted = sorted(_parse_ranges(pages, count)) if pages.strip() else list(range(count))
        out: list[tuple[str, bytes]] = []
        scale = max(0.25, min(8.0, dpi / 72.0))
        ext = {"jpeg": "jpg"}.get(fmt.lower(), fmt.lower())
        for i in wanted:
            page = pdf[i]
            pil = page.render(scale=scale).to_pil()
            buf = io.BytesIO()
            if ext == "jpg":
                pil.convert("RGB").save(buf, format="JPEG", quality=quality)
            elif ext == "webp":
                pil.save(buf, format="WEBP", quality=quality)
            else:
                ext = "png"
                pil.save(buf, format="PNG")
            out.append((f"page_{i + 1:03d}.{ext}", buf.getvalue()))
        return out
    finally:
        pdf.close()


def pdf_page_count(data: bytes) -> int:
    import pypdfium2 as pdfium  # type: ignore

    pdf = pdfium.PdfDocument(data)
    try:
        return len(pdf)
    finally:
        pdf.close()


# ---------------------------------------------------------------------------
# Poster: one picture over several printed pages
# ---------------------------------------------------------------------------

PAPER_MM = {"a4": (210, 297), "a3": (297, 420), "letter": (215.9, 279.4), "legal": (215.9, 355.6), "a5": (148, 210)}


def poster_pdf(data: bytes, cols: int, rows: int, paper: str = "a4", landscape: bool = False, margin_mm: float = 10,
               overlap_mm: float = 5, cut_marks: bool = True, dpi: int = 200) -> bytes:
    img = ImageOps.exif_transpose(_open(data)).convert("RGB")
    pw_mm, ph_mm = PAPER_MM.get(paper.lower(), PAPER_MM["a4"])
    if landscape:
        pw_mm, ph_mm = ph_mm, pw_mm
    px = dpi / 25.4
    page_w, page_h = int(pw_mm * px), int(ph_mm * px)
    margin = int(margin_mm * px)
    overlap = int(overlap_mm * px)
    cell_w, cell_h = page_w - 2 * margin, page_h - 2 * margin
    cols, rows = max(1, cols), max(1, rows)
    total_w = cols * cell_w - (cols - 1) * overlap
    total_h = rows * cell_h - (rows - 1) * overlap
    scale = min(total_w / img.width, total_h / img.height)
    big = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))), Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", (total_w, total_h), "white")
    canvas.paste(big, ((total_w - big.width) // 2, (total_h - big.height) // 2))
    pages = []
    for r in range(rows):
        for c in range(cols):
            x0 = c * (cell_w - overlap)
            y0 = r * (cell_h - overlap)
            tile = canvas.crop((x0, y0, x0 + cell_w, y0 + cell_h))
            page = Image.new("RGB", (page_w, page_h), "white")
            page.paste(tile, (margin, margin))
            d = ImageDraw.Draw(page)
            if cut_marks:
                L = int(5 * px)
                for (x, y) in ((margin, margin), (margin + cell_w, margin), (margin, margin + cell_h), (margin + cell_w, margin + cell_h)):
                    d.line((x - L, y, x - 2, y), fill=(0, 0, 0), width=2)
                    d.line((x + 2, y, x + L, y), fill=(0, 0, 0), width=2)
                    d.line((x, y - L, x, y - 2), fill=(0, 0, 0), width=2)
                    d.line((x, y + 2, x, y + L), fill=(0, 0, 0), width=2)
            d.text((margin, page_h - margin + int(2 * px)), f"Row {r + 1}, column {c + 1}  ({r * cols + c + 1} of {rows * cols})", fill=(90, 90, 90))
            pages.append(page)
    buf = io.BytesIO()
    pages[0].save(buf, format="PDF", resolution=float(dpi), save_all=True, append_images=pages[1:])
    return buf.getvalue()


# ---------------------------------------------------------------------------
# QR codes
# ---------------------------------------------------------------------------

def qr_code(text: str, fmt: str = "png", error: str = "m", scale: int = 10, border: int = 4,
            dark: str = "#000000", light: str = "#ffffff", micro: bool = False) -> tuple[bytes, str]:
    import segno  # type: ignore

    if not text:
        raise ValueError("Type the text or link the QR code should hold.")
    qr = segno.make(text, error=error.lower(), micro=micro or None) if micro else segno.make_qr(text, error=error.lower())
    buf = io.BytesIO()
    light_val = None if (light or "").lower() in ("", "transparent", "none") else light
    if fmt == "svg":
        qr.save(buf, kind="svg", scale=max(1, scale), border=border, dark=dark, light=light_val)
        return buf.getvalue(), "svg"
    qr.save(buf, kind="png", scale=max(1, scale), border=border, dark=dark, light=light_val)
    return buf.getvalue(), "png"


def qr_info(text: str, error: str = "m") -> dict[str, Any]:
    import segno  # type: ignore

    qr = segno.make_qr(text or " ", error=error.lower())
    return {"version": qr.version, "ecc": qr.error, "modules": qr.symbol_size(scale=1, border=0)[0]}
