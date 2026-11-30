"""OCR & Image-to-Text engine for EveryInk.

Converts text inside images to clean, copyable text using an All-in-One Cascading
Engine powered by Windows Media OCR and dynamic preprocessing filters:
Standard -> Pixel Font Super-Res -> Scribble & Cursive Stroke-Thickening ->
Inverted Dark Mode -> High-Contrast Binarization.
Runs 100% locally and offline.
"""

from __future__ import annotations

import base64
import io
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter, ImageOps

SCRIPT_PATH = Path(__file__).resolve().parent / "ocr_helper.ps1"


def _flatten_transparency(img: Image.Image) -> Image.Image:
    """Flattens transparent alpha layers onto a clean pure white background."""
    if img.mode in ("RGBA", "LA") or ("transparency" in img.info):
        rgba = img.convert("RGBA")
        bg = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        bg.paste(rgba, (0, 0), rgba)
        return bg.convert("RGB")
    elif img.mode == "P":
        return img.convert("RGB")
    elif img.mode != "RGB":
        return img.convert("RGB")
    return img


def generate_preview_b64(img: Image.Image, max_dim: int = 260) -> str:
    """Generates a small base64 JPEG data URL for frontend thumbnail previews."""
    try:
        thumb = img.copy()
        thumb.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        thumb = thumb.convert("RGB")
        buf = io.BytesIO()
        thumb.save(buf, format="JPEG", quality=82, optimize=True)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return f"data:image/jpeg;base64,{b64}"
    except Exception:
        return ""


def score_ocr_line(line: str) -> float:
    """Score a single OCR line, rewarding clean words and years while penalizing gibberish/noise."""
    s = (line or "").strip()
    if not s:
        return 0.0
    bad_chars = sum(1 for c in s if c in "\ufffd_~|[]{}<>@#$%^&*=+!?")
    mixed_junk = len(
        re.findall(
            r"\b(?:[A-Za-z]+\d+[A-Za-z0-9]*|\d+[A-Za-z]+[A-Za-z0-9]*|[a-z]+[A-Z]+[a-zA-Z]*)\b",
            s,
        )
    )
    single_letter_noise = len(re.findall(r"(?<![A-Za-z0-9])[B-HJ-Z](?![A-Za-z0-9])", s))
    clean_words = re.findall(r"(?<![A-Za-z0-9\ufffd_])[A-Za-z]{2,}(?![A-Za-z0-9\ufffd_])", s)
    clean_years = re.findall(r"(?<![A-Za-z0-9\ufffd])(?:1[5-9]\d{2}|20\d{2})(?![A-Za-z0-9\ufffd])", s)
    full_year_range = len(
        re.findall(r"\b(?:1[5-9]\d{2}|20\d{2})\s*[-–—]\s*(?:1[5-9]\d{2}|20\d{2})\b", s)
    )
    truncated_year_range = len(
        re.findall(
            r"(?:(?<!\d)\d{1,3}\s*[-–—]\s*(?:1[5-9]\d{2}|20\d{2})\b|\b(?:1[5-9]\d{2}|20\d{2})\s*[-–—]\s*\d{1,3}(?!\d))",
            s,
        )
    )
    clean_nums = re.findall(r"(?<![A-Za-z0-9\ufffd])\d{2,}(?![A-Za-z0-9\ufffd])", s)
    score = (
        len(clean_words) * 16.0
        + len(clean_years) * 18.0
        + full_year_range * 22.0
        + len(clean_nums) * 4.0
    )
    alnum_chars = sum(1 for c in s if c.isalnum())
    score += alnum_chars * (alnum_chars / max(1, len(s)))
    score -= bad_chars * 18.0 + mixed_junk * 18.0 + single_letter_noise * 8.0 + truncated_year_range * 28.0
    return max(0.0, score)


def _strip_noisy_ocr_lines(text: str) -> str:
    """Drop gibberish/icon artifact lines (e.g. 'C L-49_4 uns') when clean text lines are present."""
    if not text or not text.strip():
        return ""
    lines = [ln.strip() for ln in text.strip().splitlines() if ln.strip()]
    if len(lines) <= 1:
        return text.strip()
    scored = [(ln, score_ocr_line(ln)) for ln in lines]
    max_sc = max(sc for _, sc in scored)
    if max_sc < 18.0:
        return "\n".join(lines)
    kept = [ln for ln, sc in scored if sc >= 14.0]
    return "\n".join(kept) if kept else "\n".join(lines)


def score_ocr_text(text: str) -> float:
    """Calculates a text quality score to evaluate if an OCR pass succeeded.

    Higher word count and dense clean alphanumeric content yields higher quality score.
    Empty strings, replacement characters, or gibberish fragments are penalized.
    """
    if not text or not text.strip():
        return 0.0
    cleaned = _strip_noisy_ocr_lines(text)
    lines = [ln.strip() for ln in cleaned.splitlines() if ln.strip()]
    if not lines:
        return 0.0
    raw_lines = [ln.strip() for ln in text.strip().splitlines() if ln.strip()]
    dropped_penalty = max(0, len(raw_lines) - len(lines)) * 6.0
    return max(0.0, sum(score_ocr_line(ln) for ln in lines) - dropped_penalty)


def _reconcile_stage_texts(candidates: list[str]) -> str:
    """Combine complementary stage outputs line-by-line when one stage read colored headers
    better (e.g. 'CLARA MOSS') and another stage read white dates better (e.g. '1841 - 1897').
    """
    valid = [_strip_noisy_ocr_lines(c) for c in candidates if c and c.strip()]
    valid = [c for c in valid if c]
    if not valid:
        return ""
    best_overall = max(valid, key=score_ocr_text)
    best_lines = [ln.strip() for ln in best_overall.splitlines() if ln.strip()]
    if not best_lines or len(best_lines) > 6:
        return best_overall

    same_len_candidates = [
        [ln.strip() for ln in c.splitlines() if ln.strip()]
        for c in valid
        if len([ln.strip() for ln in c.splitlines() if ln.strip()]) == len(best_lines)
    ]
    if len(same_len_candidates) <= 1:
        return best_overall

    merged_lines: list[str] = []
    for idx in range(len(best_lines)):
        line_options = [cand[idx] for cand in same_len_candidates]
        merged_lines.append(max(line_options, key=score_ocr_line))

    merged_text = "\n".join(merged_lines)
    return merged_text if score_ocr_text(merged_text) >= score_ocr_text(best_overall) else best_overall


def generate_cascade_stages(img: Image.Image) -> list[tuple[str, str, Image.Image]]:
    """Generates the cascade stages dynamically prioritized by image characteristics:
    - Dark mode images: Color-Channel Dark Mode -> Pixel Inverted -> Inverted Dark Mode -> Standard Clean -> Pixel.
    - Small/pixel images: Pixel Font Boost -> Color-Channel Dark Mode -> Standard Clean -> Scribble -> Inverted.
    - Standard print images: Standard Clean -> Pixel Font Boost -> Scribble -> Inverted.
    """
    clean = _flatten_transparency(img)
    w, h = clean.size
    max_dim = max(w, h)

    gray = ImageOps.grayscale(clean)
    arr = np.asarray(gray, dtype=np.float32)
    mean_luma = float(arr.mean())
    is_dark = mean_luma < 120
    is_small = max_dim < 650

    def pad(im: Image.Image, color=(255, 255, 255)) -> Image.Image:
        return ImageOps.expand(im, border=35, fill=color)

    # Stage candidates
    s_standard = pad(clean)
    s_inverted = pad(ImageOps.invert(clean))

    scale = 4 if max_dim < 350 else (3 if max_dim < 700 else 2)
    up = clean.resize((w * scale, h * scale), Image.Resampling.LANCZOS)
    smoothed = up.filter(ImageFilter.GaussianBlur(radius=0.6))
    sharp = smoothed.filter(ImageFilter.UnsharpMask(radius=2, percent=190, threshold=2))
    s_pixel = pad(sharp)

    inv = ImageOps.invert(clean)
    up_inv = inv.resize((w * scale, h * scale), Image.Resampling.LANCZOS)
    sharp_inv = up_inv.filter(ImageFilter.UnsharpMask(radius=2, percent=190, threshold=2))
    s_pixel_inv = pad(sharp_inv)

    # Color-channel boosted dark-mode stage: makes red/colored text AND white text stand out against dark backgrounds
    rgb_arr = np.asarray(clean, dtype=np.float32)
    r_ch, g_ch, b_ch = rgb_arr[:, :, 0], rgb_arr[:, :, 1], rgb_arr[:, :, 2]
    max_rgb = np.maximum(np.maximum(r_ch, g_ch), b_ch)
    warm_boost = np.maximum(0.0, r_ch - 0.5 * (g_ch + b_ch))
    ch_val = np.clip(max_rgb + 0.65 * warm_boost, 0, 255).astype(np.uint8)
    ch_gray = ImageOps.autocontrast(Image.fromarray(ch_val, mode="L"), cutoff=2)
    ch_inv = ImageOps.invert(ch_gray)
    up_ch_inv = ch_inv.resize((w * scale, h * scale), Image.Resampling.LANCZOS)
    up_ch_inv = ImageEnhance.Contrast(up_ch_inv).enhance(1.75).filter(
        ImageFilter.UnsharpMask(radius=2, percent=180, threshold=2)
    )
    s_color_inv = pad(up_ch_inv.convert("RGB"))

    enhancer = ImageEnhance.Contrast(clean)
    contrasted = enhancer.enhance(1.8)
    gray_c = ImageOps.grayscale(contrasted)
    thickened = gray_c.filter(ImageFilter.MinFilter(3))
    blended = Image.blend(gray_c, thickened, 0.6).convert("RGB")
    s_scribble = pad(blended)

    thresh = int(mean_luma * 0.9)
    binary = gray.point(lambda p: 255 if p > thresh else 0).convert("RGB")
    s_bin = pad(binary)

    stages: list[tuple[str, str, Image.Image]] = []

    if is_dark:
        # Prioritize color-channel + super-res dark-mode inverted pipelines first
        stages.append(("color_inverted", f"Color-Channel Dark Mode ({scale}x)", s_color_inv))
        stages.append(("pixel_inverted", f"Pixel + Dark Mode ({scale}x)", s_pixel_inv))
        stages.append(("inverted", "Inverted Dark Mode", s_inverted))
        stages.append(("pixel", f"Pixel Font Boost ({scale}x)", s_pixel))
        stages.append(("standard", "Standard Clean", s_standard))
        stages.append(("scribble", "Scribble & Cursive Engine", s_scribble))
        stages.append(("binarized", "High-Contrast Binarization", s_bin))
    elif is_small:
        # Prioritize pixel font super-resolution first
        stages.append(("pixel", f"Pixel Font Boost ({scale}x)", s_pixel))
        stages.append(("color_inverted", f"Color-Channel Dark Mode ({scale}x)", s_color_inv))
        stages.append(("standard", "Standard Clean", s_standard))
        stages.append(("scribble", "Scribble & Cursive Engine", s_scribble))
        stages.append(("binarized", "High-Contrast Binarization", s_bin))
        stages.append(("inverted", "Inverted Dark Mode", s_inverted))
    else:
        # Standard printed document priority
        stages.append(("standard", "Standard Clean", s_standard))
        stages.append(("pixel", f"Pixel Font Boost ({scale}x)", s_pixel))
        stages.append(("color_inverted", f"Color-Channel Dark Mode ({scale}x)", s_color_inv))
        stages.append(("scribble", "Scribble & Cursive Engine", s_scribble))
        stages.append(("inverted", "Inverted Dark Mode", s_inverted))
        stages.append(("binarized", "High-Contrast Binarization", s_bin))

    return stages


def _failed(batch_items: list[dict[str, Any]], message: str) -> list[dict[str, Any]]:
    return [{"id": item["id"], "success": False, "error": message, "text": "", "lines": []} for item in batch_items]


def _found(item_id: Any, lines: list[str]) -> dict[str, Any]:
    lines = [ln for ln in (ln.strip() for ln in lines) if ln]
    if not lines:
        return {"id": item_id, "success": False, "error": "No text detected by OCR engine", "text": "", "lines": []}
    return {"id": item_id, "success": True, "text": "\n".join(lines), "lines": lines}


def _execute_vision_ocr(batch_items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """macOS: Apple's built-in, offline Vision text recognition (the counterpart of Windows OCR)."""
    try:
        import Vision  # type: ignore[import-not-found]
        from Foundation import NSURL  # type: ignore[import-not-found]
    except Exception:
        return _failed(batch_items, "Apple Vision text recognition is not available on this Mac.")
    results = []
    for item in batch_items:
        try:
            handler = Vision.VNImageRequestHandler.alloc().initWithURL_options_(NSURL.fileURLWithPath_(item["path"]), None)
            request = Vision.VNRecognizeTextRequest.alloc().init()
            request.setRecognitionLevel_(Vision.VNRequestTextRecognitionLevelAccurate)
            request.setUsesLanguageCorrection_(True)
            ok, error = handler.performRequests_error_([request], None)
            if not ok:
                results.append(_failed([item], str(error) if error else "Text recognition failed")[0])
                continue
            # Vision's boxes are normalized with the origin at the bottom left: read top to bottom, left to right.
            found = []
            for obs in request.results() or []:
                candidates = obs.topCandidates_(1)
                if candidates:
                    box = obs.boundingBox()
                    found.append((-round(box.origin.y + box.size.height, 3), box.origin.x, str(candidates[0].string())))
            results.append(_found(item["id"], [text for _, _, text in sorted(found)]))
        except Exception as exc:
            results.append(_failed([item], str(exc))[0])
    return results


def _execute_tesseract_ocr(batch_items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Linux: Tesseract, the usual offline OCR engine there, when it is installed."""
    import shutil

    exe = shutil.which("tesseract")
    if not exe:
        return _failed(
            batch_items,
            "Image to text on Linux uses Tesseract, which is not installed. "
            "Install it (for example: sudo apt install tesseract-ocr) and try again.",
        )
    results = []
    for item in batch_items:
        try:
            proc = subprocess.run(
                [exe, item["path"], "stdout", "--psm", "3"],
                capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=50,
            )
            if proc.returncode != 0:
                results.append(_failed([item], proc.stderr.strip() or f"Tesseract exited with code {proc.returncode}")[0])
            else:
                results.append(_found(item["id"], proc.stdout.splitlines()))
        except Exception as exc:
            results.append(_failed([item], str(exc))[0])
    return results


def _execute_powershell_ocr(batch_items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Runs the system's offline OCR against a batch of image paths: the Windows Media OCR
    PowerShell script on Windows, Apple Vision on macOS, Tesseract on Linux."""
    if not batch_items:
        return []
    if sys.platform == "darwin":
        return _execute_vision_ocr(batch_items)
    if sys.platform != "win32":
        return _execute_tesseract_ocr(batch_items)

    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
        json.dump(batch_items, f)
        manifest_path = f.name

    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
        output_path = f.name

    try:
        proc = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                str(SCRIPT_PATH),
                "-BatchJsonPath",
                manifest_path,
                "-OutputJsonPath",
                output_path,
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=50,
        )

        data = None
        if os.path.exists(output_path):
            try:
                file_text = Path(output_path).read_text(encoding="utf-8", errors="replace").strip()
                if file_text:
                    data = json.loads(file_text)
            except Exception:
                data = None

        if data is None and proc.stdout:
            try:
                data = json.loads(proc.stdout.strip())
            except Exception:
                data = None

        if proc.returncode != 0 and data is None:
            err_msg = proc.stderr.strip() or f"OCR process exited with code {proc.returncode}"
            return [{"id": item["id"], "success": False, "error": err_msg, "text": "", "lines": []} for item in batch_items]

        if not data:
            return [{"id": item["id"], "success": False, "error": "No text detected by OCR engine", "text": "", "lines": []} for item in batch_items]

        if isinstance(data, dict):
            data = [data]
        return data
    except Exception as exc:
        return [{"id": item["id"], "success": False, "error": str(exc), "text": "", "lines": []} for item in batch_items]
    finally:
        for p in (manifest_path, output_path):
            if os.path.exists(p):
                try:
                    os.remove(p)
                except Exception:
                    pass


def scan_batch(
    images: list[dict[str, Any]],
    preset: str = "auto",
) -> list[dict[str, Any]]:
    """Scans multiple images using the All-in-One Cascading Engine.
    
    Cascades automatically:
    1. Standard Clean
    2. If first doesn't work: Pixel Font Boost
    3. If pixel doesn't work: Scribble & Cursive Engine
    4. If scribble doesn't work: Inverted Dark Mode
    5. If inverted doesn't work: Pixel Inverted or High-Contrast Binarization
    """
    if not images:
        return []

    temp_files: list[str] = []
    metadata_map: dict[str, dict[str, Any]] = {}

    try:
        # Step 1: Load and stage each image
        loaded_images: dict[str, Image.Image] = {}

        for idx, item in enumerate(images):
            item_id = str(item.get("id") or f"ocr_{idx}")
            fname = str(item.get("filename") or f"image_{idx + 1}.png")
            raw_bytes = item.get("bytes")
            npath = item.get("native_path")

            img: Image.Image | None = None
            if raw_bytes:
                try:
                    img = Image.open(io.BytesIO(raw_bytes))
                except Exception as exc:
                    metadata_map[item_id] = {
                        "id": item_id,
                        "filename": fname,
                        "success": False,
                        "error": f"Invalid image format: {exc}",
                        "text": "",
                        "lines": [],
                        "word_count": 0,
                        "char_count": 0,
                        "angle": 0,
                        "preset_applied": "None",
                        "preview_b64": "",
                    }
                    continue
            elif npath and os.path.isfile(npath):
                try:
                    img = Image.open(npath)
                except Exception as exc:
                    metadata_map[item_id] = {
                        "id": item_id,
                        "filename": fname,
                        "success": False,
                        "error": f"Cannot open file: {exc}",
                        "text": "",
                        "lines": [],
                        "word_count": 0,
                        "char_count": 0,
                        "angle": 0,
                        "preset_applied": "None",
                        "preview_b64": "",
                    }
                    continue
            else:
                metadata_map[item_id] = {
                    "id": item_id,
                    "filename": fname,
                    "success": False,
                    "error": "No image data or file path provided",
                    "text": "",
                    "lines": [],
                    "word_count": 0,
                    "char_count": 0,
                    "angle": 0,
                    "preset_applied": "None",
                    "preview_b64": "",
                }
                continue

            loaded_images[item_id] = img
            metadata_map[item_id] = {
                "id": item_id,
                "filename": fname,
                "preview_b64": generate_preview_b64(img),
                "success": True,
            }

        # Step 2: Generate Stage 1 (Standard Clean) for all images
        stage1_manifest: list[dict[str, Any]] = []
        for item_id, img in loaded_images.items():
            stages = generate_cascade_stages(img)
            # Standard is stages[0]
            stage_key, stage_tag, stage_img = stages[0]
            with tempfile.NamedTemporaryFile("wb", suffix=".png", delete=False) as f:
                stage_img.save(f, format="PNG")
                stage_path = f.name
                temp_files.append(stage_path)
            stage1_manifest.append({"id": f"{item_id}__standard", "path": stage_path})

        # Run Pass 1
        stage1_raw = _execute_powershell_ocr(stage1_manifest)
        stage1_dict = {r.get("id"): r for r in stage1_raw}

        # Step 3: Evaluate Pass 1 and prepare cascade for images that need deeper recognition
        solved_map: dict[str, dict[str, Any]] = {}
        cascade_manifest: list[dict[str, Any]] = []
        cascade_meta: dict[str, dict[str, Any]] = {}
        stage_texts_by_item: dict[str, list[str]] = {}

        for item_id, img in loaded_images.items():
            r1 = stage1_dict.get(f"{item_id}__standard", {})
            t1 = (r1.get("text") or "").strip()
            score1 = score_ocr_text(t1)
            stage_texts_by_item[item_id] = [t1] if t1 else []

            # High confidence threshold: if text is very clear with multiple clean words, it passed on Stage 1
            if score1 >= 115.0:
                solved_map[item_id] = {
                    "text": _strip_noisy_ocr_lines(t1),
                    "lines": [ln for ln in _strip_noisy_ocr_lines(t1).splitlines() if ln.strip()],
                    "angle": r1.get("angle", 0),
                    "preset_applied": "Standard Clean",
                    "score": score1,
                }
            else:
                # Stage 1 didn't hit high confidence. Start cascade: Color-Channel -> Pixel -> Scribble -> Inverted -> etc.
                stages = generate_cascade_stages(img)
                for s_key, s_tag, s_img in stages:
                    if s_key == "standard":
                        continue
                    with tempfile.NamedTemporaryFile("wb", suffix=".png", delete=False) as f:
                        s_img.save(f, format="PNG")
                        s_path = f.name
                        temp_files.append(s_path)
                    sub_id = f"{item_id}__{s_key}"
                    cascade_manifest.append({"id": sub_id, "path": s_path})
                    cascade_meta[sub_id] = {
                        "item_id": item_id,
                        "stage_key": s_key,
                        "stage_tag": s_tag,
                    }
                # Track initial attempt
                solved_map[item_id] = {
                    "text": t1,
                    "lines": r1.get("lines") or [t1] if t1 else [],
                    "angle": r1.get("angle", 0),
                    "preset_applied": "Standard Clean",
                    "score": score1,
                }

        # Step 4: Execute cascade for all candidate stages in a single batch
        if cascade_manifest:
            cascade_raw = _execute_powershell_ocr(cascade_manifest)
            cascade_dict = {r.get("id"): r for r in cascade_raw}

            for sub_id, info in cascade_meta.items():
                res = cascade_dict.get(sub_id, {})
                text = (res.get("text") or "").strip()
                target_id = info["item_id"]
                if text:
                    stage_texts_by_item.setdefault(target_id, []).append(text)
                score = score_ocr_text(text)
                current_best = solved_map[target_id]

                # If this stage extracted higher quality text, it becomes the new winner!
                if score > current_best["score"]:
                    tag_prefix = "Auto-Recovered via " if info["stage_key"] != "standard" else ""
                    solved_map[target_id] = {
                        "text": text,
                        "lines": res.get("lines") or [text],
                        "angle": res.get("angle", 0),
                        "preset_applied": f"{tag_prefix}{info['stage_tag']}",
                        "score": score,
                    }

            # Reconcile complementary lines across stages (e.g. colored title from color_inverted + white dates from pixel_inverted)
            for target_id, cand_texts in stage_texts_by_item.items():
                if len(cand_texts) > 1 and target_id in solved_map:
                    reconciled = _reconcile_stage_texts(cand_texts)
                    rec_score = score_ocr_text(reconciled)
                    if reconciled and rec_score >= solved_map[target_id]["score"]:
                        solved_map[target_id]["text"] = reconciled
                        solved_map[target_id]["lines"] = [ln for ln in reconciled.splitlines() if ln.strip()]
                        solved_map[target_id]["score"] = rec_score

        # Step 5: Build final result objects for each input image
        final_list: list[dict[str, Any]] = []
        for item in images:
            i_id = str(item.get("id") or "")
            meta = metadata_map.get(i_id, {})
            if not meta.get("success", True):
                final_list.append(meta)
                continue

            winner = solved_map.get(i_id, {
                "text": "",
                "lines": [],
                "angle": 0,
                "preset_applied": "Standard Clean",
                "score": 0.0,
            })
            raw_text = winner["text"]
            text = raw_text

            lines = [l for l in text.splitlines() if l.strip()] if text else winner["lines"]
            words = len(text.split()) if text else 0
            chars = len(text)

            final_list.append({
                "id": i_id,
                "filename": meta.get("filename", "image.png"),
                "text": text,
                "raw_text": raw_text,
                "lines": lines,
                "word_count": words,
                "char_count": chars,
                "angle": winner["angle"],
                "preset_applied": winner["preset_applied"],
                "preview_b64": meta.get("preview_b64", ""),
                "success": True,
                "error": None,
            })

        return final_list

    finally:
        for p in temp_files:
            if os.path.exists(p):
                try:
                    os.remove(p)
                except Exception:
                    pass
