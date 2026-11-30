"""GIF and animated image to Sprite Sheet engine for EveryInk.

Implements all features from Ezgif-style sprite sheet generation:
- Frame extraction with full GIF disposal compositing
- Custom grid (columns x rows), horizontal strip, vertical strip
- Margin around tiles with double-outside, no-outside, or standard padding
- Custom tile resizing (width x height)
- Frame exclusion / ignore frames (e.g. '1,3,5-8')
- Multi-format output: PNG, GIF, JPG, BMP, WebP
- TexturePacker / Godot / Unity / Roblox compatible JSON frame metadata
"""

from __future__ import annotations

import io
import math
from typing import Any
from PIL import Image, ImageSequence


def parse_ignore_frames(ignore_str: str) -> set[int]:
    """Parses a comma-separated and hyphenated list of 1-indexed frame numbers.
    Examples: '1,3,5', '4-9', '1,5-8,12'.
    """
    ignored: set[int] = set()
    if not ignore_str:
        return ignored

    for part in ignore_str.split(","):
        p = part.strip()
        if not p:
            continue
        if "-" in p:
            sub = [s.strip() for s in p.split("-") if s.strip()]
            if len(sub) == 2 and sub[0].isdigit() and sub[1].isdigit():
                start, end = int(sub[0]), int(sub[1])
                if start > end:
                    start, end = end, start
                for num in range(start, end + 1):
                    ignored.add(num)
        elif p.isdigit():
            ignored.add(int(p))
    return ignored


def extract_gif_metadata(img: Image.Image, file_size_bytes: int = 0) -> dict[str, Any]:
    """Inspects a GIF and returns dimensions, total frames, duration, and file size."""
    frames_count = 0
    total_duration_ms = 0

    for frame in ImageSequence.Iterator(img):
        frames_count += 1
        dur = frame.info.get("duration", 100) or 100
        total_duration_ms += dur

    w, h = img.size
    total_seconds = total_duration_ms / 1000.0

    return {
        "width": w,
        "height": h,
        "frames": frames_count,
        "format": (img.format or "GIF").lower(),
        "file_size": file_size_bytes,
        "duration_seconds": round(total_seconds, 2),
        "duration_formatted": f"{int(total_seconds // 60):02d}:{int(total_seconds % 60):02d}.{int((total_seconds * 100) % 100):02d}",
    }


def convert_gif_to_spritesheet(
    gif_bytes: bytes,
    alignment: str = "grid",
    columns: int = 5,
    margin: int = 0,
    margin_mode: str = "normal",
    tile_width: int | None = None,
    tile_height: int | None = None,
    ignore_frames: str = "",
    output_format: str = "PNG",
) -> dict[str, Any]:
    """Converts GIF bytes into a stitched sprite sheet with metadata."""
    gif = Image.open(io.BytesIO(gif_bytes))
    raw_frames: list[Image.Image] = []
    durations: list[int] = []
    last_frame: Image.Image | None = None

    for f in ImageSequence.Iterator(gif):
        dur = f.info.get("duration", 100) or 100
        durations.append(dur)
        fr = f.convert("RGBA")
        dispose = getattr(f, "dispose", 0)

        if last_frame is None or dispose == 2:
            base = fr
        elif dispose == 1:
            base = last_frame.copy()
            base.paste(fr, (0, 0), fr)
        else:
            base = fr

        last_frame = base.copy()
        raw_frames.append(base)

    if not raw_frames:
        raise ValueError("The provided file has no readable image frames.")

    total_orig = len(raw_frames)
    ignored = parse_ignore_frames(ignore_frames)

    # Filter out ignored frames (1-indexed)
    active_frames: list[tuple[int, Image.Image, int]] = []
    for idx, fr in enumerate(raw_frames, 1):
        if idx not in ignored:
            dur = durations[idx - 1] if idx - 1 < len(durations) else 100
            active_frames.append((idx, fr, dur))

    if not active_frames:
        raise ValueError("All frames were excluded by the 'ignore frames' filter.")

    orig_w, orig_h = raw_frames[0].size
    tw = tile_width if tile_width and tile_width > 0 else orig_w
    th = tile_height if tile_height and tile_height > 0 else orig_h

    N = len(active_frames)
    if alignment == "horizontal":
        cols = N
        rows = 1
    elif alignment == "vertical":
        cols = 1
        rows = N
    else:
        cols = max(1, columns)
        rows = math.ceil(N / cols)

    m = max(0, margin)
    if m == 0:
        sheet_w = cols * tw
        sheet_h = rows * th
        step_x = tw
        step_y = th
        start_x = 0
        start_y = 0
    elif margin_mode == "double_outside":
        outer_m = 2 * m
        sheet_w = outer_m * 2 + cols * tw + max(0, cols - 1) * (2 * m)
        sheet_h = outer_m * 2 + rows * th + max(0, rows - 1) * (2 * m)
        step_x = tw + 2 * m
        step_y = th + 2 * m
        start_x = outer_m
        start_y = outer_m
    elif margin_mode == "no_outside":
        sheet_w = cols * tw + max(0, cols - 1) * (2 * m)
        sheet_h = rows * th + max(0, rows - 1) * (2 * m)
        step_x = tw + 2 * m
        step_y = th + 2 * m
        start_x = 0
        start_y = 0
    else:  # normal
        outer_m = m
        sheet_w = outer_m * 2 + cols * tw + max(0, cols - 1) * (2 * m)
        sheet_h = outer_m * 2 + rows * th + max(0, rows - 1) * (2 * m)
        step_x = tw + 2 * m
        step_y = th + 2 * m
        start_x = outer_m
        start_y = outer_m

    sheet = Image.new("RGBA", (sheet_w, sheet_h), (0, 0, 0, 0))
    json_frames: list[dict[str, Any]] = []

    for i, (orig_idx, fr, dur) in enumerate(active_frames):
        c = i % cols
        r = i // cols
        x = start_x + c * step_x
        y = start_y + r * step_y

        tile = fr
        if (tw, th) != (orig_w, orig_h):
            tile = fr.resize((tw, th), Image.Resampling.LANCZOS)

        sheet.paste(tile, (x, y), tile)

        json_frames.append({
            "filename": f"frame_{orig_idx:03d}.png",
            "frame_index": orig_idx,
            "frame": {"x": x, "y": y, "w": tw, "h": th},
            "rotated": False,
            "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": tw, "h": th},
            "sourceSize": {"w": tw, "h": th},
            "duration": dur,
        })

    out_fmt = (output_format or "PNG").upper()
    save_fmt = "PNG"
    mime_type = "image/png"

    if out_fmt in ("JPG", "JPEG"):
        bg = Image.new("RGB", sheet.size, (255, 255, 255))
        bg.paste(sheet, (0, 0), sheet)
        final_img: Image.Image = bg
        save_fmt = "JPEG"
        mime_type = "image/jpeg"
    elif out_fmt == "BMP":
        bg = Image.new("RGB", sheet.size, (255, 255, 255))
        bg.paste(sheet, (0, 0), sheet)
        final_img = bg
        save_fmt = "BMP"
        mime_type = "image/bmp"
    elif out_fmt == "WEBP":
        final_img = sheet
        save_fmt = "WEBP"
        mime_type = "image/webp"
    elif out_fmt == "GIF":
        final_img = sheet
        save_fmt = "GIF"
        mime_type = "image/gif"
    else:
        final_img = sheet
        save_fmt = "PNG"
        mime_type = "image/png"

    out_buf = io.BytesIO()
    final_img.save(out_buf, format=save_fmt)
    output_bytes = out_buf.getvalue()

    metadata = {
        "meta": {
            "app": "EveryInk",
            "version": "1.0",
            "image": f"spritesheet.{save_fmt.lower()}",
            "format": "RGBA8888" if save_fmt in ("PNG", "WEBP") else "RGB888",
            "size": {"w": sheet_w, "h": sheet_h},
            "scale": "1",
            "columns": cols,
            "rows": rows,
            "total_frames": len(active_frames),
            "original_frames": total_orig,
            "tile_width": tw,
            "tile_height": th,
            "margin": m,
            "margin_mode": margin_mode,
        },
        "frames": json_frames,
    }

    return {
        "sheet_width": sheet_w,
        "sheet_height": sheet_h,
        "columns": cols,
        "rows": rows,
        "frames_included": len(active_frames),
        "frames_total": total_orig,
        "output_format": save_fmt,
        "mime_type": mime_type,
        "output_bytes": output_bytes,
        "metadata": metadata,
    }


def create_demo_gif(sample_type: str = "coin") -> bytes:
    """Generates an animated GIF dynamically for 1-click interactive demo testing."""
    from PIL import ImageDraw

    frames: list[Image.Image] = []
    if sample_type == "coin":
        for i in range(8):
            im = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
            d = ImageDraw.Draw(im)
            angle = i * (math.pi / 4)
            w = max(4, int(abs(math.cos(angle)) * 24))
            x0 = 32 - w
            x1 = 32 + w
            d.ellipse([x0, 10, x1, 54], fill=(245, 158, 11, 255), outline=(251, 191, 36, 255), width=2)
            if w > 10:
                d.text((28, 24), "$", fill=(120, 53, 15, 255))
            frames.append(im)
    elif sample_type == "runner":
        for i in range(6):
            im = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
            d = ImageDraw.Draw(im)
            d.rectangle([0, 56, 64, 60], fill=(71, 85, 105, 255))
            d.ellipse([26, 8, 38, 20], fill=(244, 63, 94, 255))
            d.rectangle([28, 20, 36, 36], fill=(99, 102, 241, 255))
            leg_phase = int(math.sin(i * math.pi / 3) * 12)
            d.line([(30, 36), (30 + leg_phase, 54)], fill=(226, 232, 240, 255), width=3)
            d.line([(34, 36), (34 - leg_phase, 54)], fill=(226, 232, 240, 255), width=3)
            arm_phase = int(math.cos(i * math.pi / 3) * 8)
            d.line([(28, 24), (28 - arm_phase, 34)], fill=(251, 191, 36, 255), width=2)
            d.line([(36, 24), (36 + arm_phase, 34)], fill=(251, 191, 36, 255), width=2)
            frames.append(im)
    else:  # energy orb
        for i in range(8):
            im = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
            d = ImageDraw.Draw(im)
            rad = 14 + int(math.sin(i * math.pi / 4) * 6)
            d.ellipse([32 - rad, 32 - rad, 32 + rad, 32 + rad], fill=(14, 165, 233, 200), outline=(56, 189, 248, 255), width=2)
            d.ellipse([32 - rad // 2, 32 - rad // 2, 32 + rad // 2, 32 + rad // 2], fill=(255, 255, 255, 220))
            frames.append(im)

    buf = io.BytesIO()
    frames[0].save(buf, format="GIF", save_all=True, append_images=frames[1:], duration=100, loop=0)
    return buf.getvalue()

