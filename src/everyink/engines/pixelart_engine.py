"""High-Quality Pixel Art & Pixelation Engine for Convert & Compress Files.

Converts any image into retro pixel art while preserving full high-resolution
dimensions using crisp nearest-neighbor reconstruction. Supports real-time
parameter tuning for Pixel Size, Brightness, Contrast, Saturation, and optional
retro game palettes (NES, GameBoy, C64, Monochrome).
"""

from __future__ import annotations

import base64
import io
import math
from typing import Any

from PIL import Image, ImageDraw, ImageEnhance, ImageOps

# Classic Retro Palette Definitions (RGB tuples)
GAMEBOY_PALETTE = [
    (15, 56, 15),     # Darkest green
    (48, 98, 48),     # Dark green
    (139, 172, 15),   # Light green
    (155, 188, 15),   # Brightest green
]

NES_PALETTE = [
    (0, 0, 0), (255, 255, 255), (124, 124, 124), (188, 188, 188),
    (0, 0, 252), (0, 120, 248), (60, 188, 252), (168, 228, 252),
    (68, 0, 156), (148, 0, 212), (216, 40, 216), (248, 120, 248),
    (168, 0, 32), (228, 0, 88), (248, 88, 152), (248, 164, 192),
    (168, 16, 0), (216, 40, 0), (248, 56, 0), (248, 120, 88),
    (136, 112, 0), (200, 76, 12), (252, 160, 68), (252, 224, 168),
    (0, 168, 0), (0, 228, 0), (88, 248, 152), (184, 248, 184),
    (0, 128, 136), (0, 232, 216), (0, 252, 252), (184, 248, 248),
]

C64_PALETTE = [
    (0, 0, 0), (255, 255, 255), (136, 0, 0), (170, 255, 238),
    (204, 68, 204), (0, 204, 85), (0, 0, 170), (238, 238, 119),
    (221, 136, 85), (102, 68, 0), (255, 119, 119), (51, 51, 51),
    (119, 119, 119), (170, 255, 102), (0, 136, 255), (187, 187, 187),
]

MONO_PALETTE = [
    (0, 0, 0), (255, 255, 255),
]


def _apply_palette_quantization(img: Image.Image, palette_rgb: list[tuple[int, int, int]]) -> Image.Image:
    """Map image colors to the nearest colors in a target retro palette."""
    pal_img = Image.new("P", (1, 1))
    pal_data: list[int] = []
    for r, g, b in palette_rgb:
        pal_data.extend([r, g, b])
    while len(pal_data) < 768:
        pal_data.extend([0, 0, 0])
    pal_img.putpalette(pal_data)

    has_alpha = img.mode == "RGBA"
    alpha_channel = None
    if has_alpha:
        alpha_channel = img.split()[-1]
        rgb_img = img.convert("RGB")
    else:
        rgb_img = img.convert("RGB")

    quantized = rgb_img.quantize(palette=pal_img, dither=Image.Dither.FLOYDSTEINBERG).convert("RGB")
    if has_alpha and alpha_channel:
        quantized.putalpha(alpha_channel)
    return quantized


def process_pixel_art(
    image_bytes: bytes,
    *,
    pixel_size: int = 8,
    brightness: int = 0,
    contrast: int = 0,
    saturation: int = 0,
    output_format: str = "png",
    keep_high_res: bool = True,
    palette_mode: str = "none",
) -> dict[str, Any]:
    """Process an image into pixel art with specified parameters.

    Args:
        image_bytes: Raw binary bytes of the input image.
        pixel_size: Integer block size from 1 to 100.
        brightness: Relative percentage adjustment (-100 to 200, default 0).
        contrast: Relative percentage adjustment (-100 to 200, default 0).
        saturation: Relative percentage adjustment (-100 to 200, default 0).
        output_format: Export format ('png', 'jpeg', 'webp').
        keep_high_res: If True, upscales back to original dimensions using nearest-neighbor.
        palette_mode: 'none', 'gameboy', 'nes', 'c64', or 'mono'.

    Returns:
        dict containing image_base64, dimensions, and metadata.
    """
    if not image_bytes:
        raise ValueError("No image data provided.")

    with Image.open(io.BytesIO(image_bytes)) as raw_img:
        # Normalize EXIF orientation (mobile camera photos)
        img = ImageOps.exif_transpose(raw_img)
        orig_w, orig_h = img.size
        has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)

        if has_alpha:
            img = img.convert("RGBA")
        else:
            img = img.convert("RGB")

        # Clamp and normalize parameters
        p_size = max(1, min(100, int(pixel_size)))
        b_val = max(-100, min(200, int(brightness)))
        c_val = max(-100, min(200, int(contrast)))
        s_val = max(-100, min(200, int(saturation)))

        # 1. Downscale to pixel grid dimensions
        small_w = max(1, orig_w // p_size)
        small_h = max(1, orig_h // p_size)

        if p_size > 1:
            # BOX resampling averages pixel areas cleanly without blur or edge halos
            working_img = img.resize((small_w, small_h), resample=Image.Resampling.BOX)
        else:
            working_img = img.copy()

        # 2. Adjust Brightness (-100 -> 0.0, 0 -> 1.0, 200 -> 3.0)
        if b_val != 0:
            b_factor = max(0.0, 1.0 + (b_val / 100.0))
            working_img = ImageEnhance.Brightness(working_img).enhance(b_factor)

        # 3. Adjust Contrast (-100 -> 0.0, 0 -> 1.0, 200 -> 3.0)
        if c_val != 0:
            c_factor = max(0.0, 1.0 + (c_val / 100.0))
            working_img = ImageEnhance.Contrast(working_img).enhance(c_factor)

        # 4. Adjust Saturation / Color (-100 -> 0.0, 0 -> 1.0, 200 -> 3.0)
        if s_val != 0:
            s_factor = max(0.0, 1.0 + (s_val / 100.0))
            working_img = ImageEnhance.Color(working_img).enhance(s_factor)

        # 5. Optional Palette Quantization
        pal_lower = (palette_mode or "none").strip().lower()
        if pal_lower == "gameboy":
            working_img = _apply_palette_quantization(working_img, GAMEBOY_PALETTE)
        elif pal_lower == "nes":
            working_img = _apply_palette_quantization(working_img, NES_PALETTE)
        elif pal_lower == "c64":
            working_img = _apply_palette_quantization(working_img, C64_PALETTE)
        elif pal_lower == "mono":
            working_img = _apply_palette_quantization(working_img, MONO_PALETTE)

        # 6. Reconstruct High-Resolution Image using Nearest Neighbor
        # This keeps the image at its FULL original resolution (e.g. 1920x1080)
        # while making each pixel a crisp, razor-sharp block!
        if keep_high_res and p_size > 1:
            final_img = working_img.resize((orig_w, orig_h), resample=Image.Resampling.NEAREST)
        else:
            final_img = working_img

        # 7. Encode to requested format
        fmt = (output_format or "png").strip().lower()
        if fmt in ("jpg", "jpeg"):
            save_fmt = "JPEG"
            mime = "image/jpeg"
            if final_img.mode == "RGBA":
                # Composite over white backdrop for JPEG
                bg = Image.new("RGB", final_img.size, (255, 255, 255))
                bg.paste(final_img, mask=final_img.split()[-1])
                final_img = bg
            save_kwargs = {"quality": 95}
        elif fmt == "webp":
            save_fmt = "WEBP"
            mime = "image/webp"
            save_kwargs = {"quality": 95, "lossless": True}
        else:
            save_fmt = "PNG"
            mime = "image/png"
            save_kwargs = {"optimize": True}

        buf = io.BytesIO()
        final_img.save(buf, format=save_fmt, **save_kwargs)
        encoded_bytes = buf.getvalue()
        b64 = f"data:{mime};base64," + base64.b64encode(encoded_bytes).decode("ascii")

        return {
            "status": "success",
            "image_base64": b64,
            "orig_width": orig_w,
            "orig_height": orig_h,
            "output_width": final_img.width,
            "output_height": final_img.height,
            "pixel_grid_width": small_w,
            "pixel_grid_height": small_h,
            "pixel_size": p_size,
            "brightness": b_val,
            "contrast": c_val,
            "saturation": s_val,
            "palette_mode": pal_lower,
            "keep_high_res": keep_high_res,
            "file_size": len(encoded_bytes),
            "format": fmt,
        }


def generate_pixel_sample(sample_type: str = "sunset") -> bytes:
    """Generate high-quality procedural demo images for 1-click exploration."""
    stype = (sample_type or "sunset").strip().lower()

    if stype == "character":
        # 8-Bit Cyber Sprite Hero on transparent / dark background
        w, h = 640, 640
        img = Image.new("RGBA", (w, h), (18, 19, 26, 255))
        draw = ImageDraw.Draw(img)
        # Background cyber grid
        for y in range(0, h, 40):
            draw.line([(0, y), (w, y)], fill=(30, 32, 45, 255), width=1)
        for x in range(0, w, 40):
            draw.line([(x, 0), (x, h)], fill=(30, 32, 45, 255), width=1)

        # Draw character blocks
        cx, cy = w // 2, h // 2
        # Head / Helmet
        draw.rectangle([cx - 80, cy - 140, cx + 80, cy - 20], fill=(244, 63, 94, 255))
        # Visor
        draw.rectangle([cx - 60, cy - 90, cx + 60, cy - 50], fill=(56, 189, 248, 255))
        draw.rectangle([cx - 40, cy - 80, cx - 10, cy - 60], fill=(255, 255, 255, 255))
        # Torso
        draw.rectangle([cx - 90, cy - 10, cx + 90, cy + 120], fill=(99, 102, 241, 255))
        draw.rectangle([cx - 30, cy + 10, cx + 30, cy + 70], fill=(234, 179, 8, 255))
        # Arms
        draw.rectangle([cx - 150, cy + 10, cx - 100, cy + 100], fill=(244, 63, 94, 255))
        draw.rectangle([cx + 100, cy + 10, cx + 150, cy + 100], fill=(244, 63, 94, 255))
        # Legs
        draw.rectangle([cx - 80, cy + 130, cx - 20, cy + 240], fill=(30, 41, 59, 255))
        draw.rectangle([cx + 20, cy + 130, cx + 80, cy + 240], fill=(30, 41, 59, 255))
        # Boots
        draw.rectangle([cx - 90, cy + 220, cx - 10, cy + 260], fill=(56, 189, 248, 255))
        draw.rectangle([cx + 10, cy + 220, cx + 90, cy + 260], fill=(56, 189, 248, 255))

    elif stype == "apple":
        # Retro Gaming Apple / Fruit
        w, h = 600, 600
        img = Image.new("RGBA", (w, h), (15, 23, 42, 255))
        draw = ImageDraw.Draw(img)
        cx, cy = w // 2, h // 2 + 30
        # Apple Body
        draw.ellipse([cx - 150, cy - 130, cx + 150, cy + 150], fill=(225, 29, 72, 255))
        draw.ellipse([cx - 120, cy - 110, cx - 40, cy - 30], fill=(251, 113, 133, 255))
        draw.ellipse([cx - 100, cy - 90, cx - 60, cy - 50], fill=(255, 255, 255, 255))
        # Stem
        draw.rectangle([cx - 12, cy - 190, cx + 12, cy - 120], fill=(120, 53, 15, 255))
        # Leaf
        draw.ellipse([cx + 10, cy - 200, cx + 90, cy - 140], fill=(34, 197, 94, 255))

    else:
        # Default: Retro Synthwave Sunset Landscape
        w, h = 800, 500
        img = Image.new("RGB", (w, h), (15, 12, 41))
        draw = ImageDraw.Draw(img)
        # Sky Gradient
        for y in range(h // 2):
            ratio = y / (h / 2)
            r = int(15 * (1 - ratio) + 190 * ratio)
            g = int(12 * (1 - ratio) + 24 * ratio)
            b = int(41 * (1 - ratio) + 93 * ratio)
            draw.line([(0, y), (w, y)], fill=(r, g, b))

        # Giant Sun
        sun_r = 110
        sun_cx, sun_cy = w // 2, h // 2 - 20
        for r in range(sun_r, 0, -1):
            ratio = r / sun_r
            sr = int(255)
            sg = int(100 + 140 * (1 - ratio))
            sb = int(20 + 50 * (1 - ratio))
            draw.ellipse([sun_cx - r, sun_cy - r, sun_cx + r, sun_cy + r], fill=(sr, sg, sb))

        # Sun horizontal laser slices
        for sy in range(sun_cy - 10, sun_cy + sun_r, 16):
            slice_h = int(2 + (sy - sun_cy) * 0.08)
            draw.rectangle([sun_cx - sun_r - 10, sy, sun_cx + sun_r + 10, sy + slice_h], fill=(80, 10, 50))

        # Mountains
        mountains = [
            [(0, h // 2 + 10), (120, h // 2 - 60), (260, h // 2 + 30), (400, h // 2 - 40), (550, h // 2 + 20), (700, h // 2 - 80), (800, h // 2)],
        ]
        poly = [(0, h // 2 + 20)] + mountains[0] + [(w, h), (0, h)]
        draw.polygon(poly, fill=(20, 10, 35))

        # Perspective Grid Ground
        horizon = h // 2 + 10
        for y in range(horizon, h, 14):
            factor = (y - horizon) / (h - horizon)
            thick = max(1, int(factor * 3))
            draw.line([(0, y), (w, y)], fill=(236, 72, 153), width=thick)

        vanishing_x = w // 2
        for gx in range(-w, w * 2, 45):
            draw.line([(gx, h), (vanishing_x + (gx - vanishing_x) // 12, horizon)], fill=(168, 85, 247), width=1)

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()
