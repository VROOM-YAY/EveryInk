"""Video to Frames & Frame Rate Modifier Engine for EveryInk.

Provides offline, high-speed, intelligent video frame rate conversion and
frame extraction across all video formats (MP4, WebM, MKV, AVI, MOV, FLV, WMV, TS, 3GP, etc.).

Features:
- Change video frame rate down to 1 FPS (lowest limit).
- Intelligent motion sampling (mpdecimate + timestamp-nearest) so frames make sense
  and don't freeze on blurs or blanks, preserving perfect audio lip-sync.
- Extract individual frames as any image format (PNG, JPG/JPEG, WEBP, BMP).
- Single frame download & batch ZIP export with metadata.
- Demo video generator for instant testing.
"""

from __future__ import annotations

import base64
import io
import json
import os
import re
import shutil
import subprocess
import tempfile
import time
import zipfile
from pathlib import Path
from typing import Any

from PIL import Image

try:
    import imageio_ffmpeg
except ImportError:
    imageio_ffmpeg = None  # type: ignore[assignment]


def get_ffmpeg_exe() -> str:
    """Returns absolute path to standalone FFmpeg executable."""
    if imageio_ffmpeg is not None:
        try:
            return imageio_ffmpeg.get_ffmpeg_exe()
        except Exception:
            pass
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    for candidate in [
        r"C:\Program Files\ffmpeg\bin\ffmpeg.exe",
        r"C:\ffmpeg\bin\ffmpeg.exe",
        r"C:\tools\ffmpeg\bin\ffmpeg.exe",
        r"D:\ffmpeg\bin\ffmpeg.exe",
    ]:
        if os.path.exists(candidate):
            return candidate
    return "ffmpeg"


def probe_video(video_bytes_or_path: bytes | str) -> dict[str, Any]:
    """Probes video metadata: duration, dimensions, FPS, codec, audio presence."""
    ffmpeg_exe = get_ffmpeg_exe()
    temp_file = None

    if isinstance(video_bytes_or_path, (bytes, bytearray)):
        temp_file = tempfile.NamedTemporaryFile(suffix=".mp4", delete=False)
        temp_file.write(video_bytes_or_path)
        temp_file.close()
        in_path = temp_file.name
        file_size = len(video_bytes_or_path)
    else:
        in_path = str(video_bytes_or_path)
        file_size = os.path.getsize(in_path) if os.path.exists(in_path) else 0

    try:
        res = subprocess.run([ffmpeg_exe, "-i", in_path], capture_output=True, text=True, errors="replace")
        out = res.stderr

        # Duration
        dur_m = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.\d+)", out)
        if dur_m:
            hours = int(dur_m.group(1))
            minutes = int(dur_m.group(2))
            seconds = float(dur_m.group(3))
            duration_sec = hours * 3600 + minutes * 60 + seconds
            duration_str = f"{hours:02d}:{minutes:02d}:{seconds:05.2f}"
        else:
            duration_sec = 0.0
            duration_str = "00:00:00.00"

        # Resolution
        res_m = re.search(r"Stream.*Video:.*?(\d{2,5})x(\d{2,5})", out)
        if res_m:
            width = int(res_m.group(1))
            height = int(res_m.group(2))
        else:
            width = 0
            height = 0

        # FPS
        fps_m = re.search(r"(\d+(?:\.\d+)?)\s*fps", out)
        if fps_m:
            fps = round(float(fps_m.group(1)), 2)
        else:
            tbr_m = re.search(r"(\d+(?:\.\d+)?)\s*tbr", out)
            fps = round(float(tbr_m.group(1)), 2) if tbr_m else 30.0

        # Audio
        has_audio = bool(re.search(r"Stream.*Audio:", out))

        # Codec
        codec_m = re.search(r"Stream.*Video:\s*([a-zA-Z0-9_\-]+)", out)
        codec = codec_m.group(1) if codec_m else "h264"

        # Estimated total frames
        total_frames = max(1, int(round(duration_sec * fps))) if duration_sec > 0 else 0

        return {
            "duration_sec": round(duration_sec, 2),
            "duration_str": duration_str,
            "width": width,
            "height": height,
            "fps": fps,
            "total_frames": total_frames,
            "has_audio": has_audio,
            "codec": codec,
            "size_bytes": file_size,
            "format": Path(in_path).suffix.lstrip(".").lower() or "mp4",
        }
    finally:
        if temp_file and os.path.exists(temp_file.name):
            try:
                os.remove(temp_file.name)
            except OSError:
                pass


def change_video_fps(
    video_bytes_or_path: bytes | str,
    target_fps: float,
    mode: str = "smart",
    output_format: str = "mp4",
) -> tuple[bytes, str, dict[str, Any]]:
    """Changes video frame rate down to lowest limit of 1 FPS.

    Modes:
    - 'smart' (default): mpdecimate + fps=round=near. Drops duplicate frames, aligns strictly
      with key visual moments, and maintains perfect audio synchronization.
    - 'exact': fps=round=up. Strict uniform mathematical interval.
    - 'scene': select='gt(scene,0.2)+eq(pict_type,I)',fps=round=near. Focuses on scene cuts.
    - 'blend': tblend=all_mode=average,fps. Smooth sub-frame blending for cinematic blur.
    """
    # Enforce lowest limit of 1 FPS
    target_fps = max(1.0, float(target_fps))
    output_format = output_format.lower().lstrip(".")
    if output_format not in ("mp4", "webm", "mkv", "mov", "avi"):
        output_format = "mp4"

    ffmpeg_exe = get_ffmpeg_exe()
    temp_in = None

    if isinstance(video_bytes_or_path, (bytes, bytearray)):
        temp_in = tempfile.NamedTemporaryFile(suffix=".tmp", delete=False)
        temp_in.write(video_bytes_or_path)
        temp_in.close()
        in_path = temp_in.name
    else:
        in_path = str(video_bytes_or_path)

    # Determine filter based on mode
    if mode == "exact":
        vf = f"fps=fps={target_fps}:round=up,pad=ceil(iw/2)*2:ceil(ih/2)*2"
    elif mode == "scene":
        vf = f"select='gt(scene\\,0.18)+eq(pict_type\\,I)',fps=fps={target_fps}:round=near,pad=ceil(iw/2)*2:ceil(ih/2)*2"
    elif mode == "blend":
        vf = f"tblend=all_mode=average,fps=fps={target_fps},pad=ceil(iw/2)*2:ceil(ih/2)*2"
    else:
        # Default: smart motion sampling
        vf = f"mpdecimate,fps=fps={target_fps}:round=near,pad=ceil(iw/2)*2:ceil(ih/2)*2"

    out_suffix = f".{output_format}"
    temp_out = tempfile.NamedTemporaryFile(suffix=out_suffix, delete=False)
    temp_out.close()
    out_path = temp_out.name

    try:
        cmd = [ffmpeg_exe, "-y", "-i", in_path, "-vf", vf]

        if output_format == "webm":
            cmd += [
                "-c:v", "libvpx-vp9", "-crf", "30", "-b:v", "0",
                "-c:a", "libopus", "-b:a", "128k",
            ]
            mime = "video/webm"
        elif output_format == "mov":
            cmd += [
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "22", "-preset", "fast",
                "-c:a", "aac", "-b:a", "160k",
            ]
            mime = "video/quicktime"
        elif output_format == "mkv":
            cmd += [
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "22", "-preset", "fast",
                "-c:a", "aac", "-b:a", "160k",
            ]
            mime = "video/x-matroska"
        elif output_format == "avi":
            cmd += [
                "-c:v", "mpeg4", "-qscale:v", "3",
                "-c:a", "libmp3lame", "-b:a", "160k",
            ]
            mime = "video/x-msvideo"
        else:
            # Default MP4
            cmd += [
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "22", "-preset", "fast",
                "-c:a", "aac", "-b:a", "160k",
                "-movflags", "+faststart",
            ]
            mime = "video/mp4"

        cmd.append(out_path)

        res = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
        if res.returncode != 0 or not os.path.exists(out_path) or os.path.getsize(out_path) == 0:
            # Fallback without mpdecimate if custom input rejected it
            fallback_vf = f"fps=fps={target_fps},pad=ceil(iw/2)*2:ceil(ih/2)*2"
            cmd[cmd.index("-vf") + 1] = fallback_vf
            subprocess.run(cmd, capture_output=True, text=True, errors="replace")

        with open(out_path, "rb") as f:
            out_bytes = f.read()

        meta = probe_video(out_path)
        meta["target_fps"] = target_fps
        meta["mode"] = mode

        return out_bytes, mime, meta
    finally:
        if temp_in and os.path.exists(temp_in.name):
            try:
                os.remove(temp_in.name)
            except OSError:
                pass
        if os.path.exists(out_path):
            try:
                os.remove(out_path)
            except OSError:
                pass


def extract_video_frames(
    video_bytes_or_path: bytes | str,
    target_fps: float,
    mode: str = "smart",
    image_format: str = "png",
    max_frames: int = 300,
) -> dict[str, Any]:
    """Extracts individual frames from video matching target FPS and chosen image format.

    Supports image formats: PNG, JPG/JPEG, WEBP, BMP.
    Lowest FPS limit is 1 FPS.
    """
    target_fps = max(1.0, float(target_fps))
    fmt = image_format.lower().replace(".", "").strip()
    if fmt in ("jpg", "jpeg"):
        save_fmt = "JPEG"
        ext = "jpg"
        mime = "image/jpeg"
    elif fmt == "webp":
        save_fmt = "WEBP"
        ext = "webp"
        mime = "image/webp"
    elif fmt == "bmp":
        save_fmt = "BMP"
        ext = "bmp"
        mime = "image/bmp"
    else:
        save_fmt = "PNG"
        ext = "png"
        mime = "image/png"

    ffmpeg_exe = get_ffmpeg_exe()
    temp_in = None

    if isinstance(video_bytes_or_path, (bytes, bytearray)):
        temp_in = tempfile.NamedTemporaryFile(suffix=".tmp", delete=False)
        temp_in.write(video_bytes_or_path)
        temp_in.close()
        in_path = temp_in.name
    else:
        in_path = str(video_bytes_or_path)

    # Filter
    if mode == "exact":
        vf = f"fps=fps={target_fps}:round=up"
    elif mode == "scene":
        vf = f"select='gt(scene\\,0.18)+eq(pict_type\\,I)',fps=fps={target_fps}:round=near"
    elif mode == "blend":
        vf = f"tblend=all_mode=average,fps=fps={target_fps}"
    else:
        vf = f"mpdecimate,fps=fps={target_fps}:round=near"

    with tempfile.TemporaryDirectory() as td:
        frame_pattern = os.path.join(td, "frame_%04d.png")
        cmd = [ffmpeg_exe, "-y", "-i", in_path, "-vf", vf, frame_pattern]
        res = subprocess.run(cmd, capture_output=True, text=True, errors="replace")

        # Fallback if filter returned 0 frames
        raw_files = sorted([f for f in os.listdir(td) if f.startswith("frame_") and f.endswith(".png")])
        if not raw_files:
            fallback_cmd = [ffmpeg_exe, "-y", "-i", in_path, "-vf", f"fps=fps={target_fps}", frame_pattern]
            subprocess.run(fallback_cmd, capture_output=True, text=True, errors="replace")
            raw_files = sorted([f for f in os.listdir(td) if f.startswith("frame_") and f.endswith(".png")])

        frames_list: list[dict[str, Any]] = []
        truncated = False
        total_raw = len(raw_files)

        selected_files = raw_files[:max_frames]
        if len(raw_files) > max_frames:
            truncated = True

        for idx, fname in enumerate(selected_files, 1):
            src_path = os.path.join(td, fname)
            timestamp_sec = round((idx - 1) / target_fps, 2)
            mins = int(timestamp_sec // 60)
            secs = timestamp_sec % 60
            time_str = f"{mins:02d}:{secs:05.2f}"

            with Image.open(src_path) as pil_img:
                w, h = pil_img.size
                buf = io.BytesIO()
                # Save in target format
                if save_fmt == "JPEG":
                    pil_img.convert("RGB").save(buf, format="JPEG", quality=92)
                elif save_fmt == "WEBP":
                    pil_img.save(buf, format="WEBP", quality=90)
                elif save_fmt == "BMP":
                    pil_img.convert("RGB").save(buf, format="BMP")
                else:
                    pil_img.save(buf, format="PNG")
                img_bytes = buf.getvalue()

            b64_str = base64.b64encode(img_bytes).decode("ascii")
            data_url = f"data:{mime};base64,{b64_str}"

            frames_list.append({
                "frame_number": idx,
                "filename": f"frame_{idx:04d}.{ext}",
                "timestamp_sec": timestamp_sec,
                "time_str": time_str,
                "width": w,
                "height": h,
                "size_bytes": len(img_bytes),
                "data_url": data_url,
            })

    if temp_in and os.path.exists(temp_in.name):
        try:
            os.remove(temp_in.name)
        except OSError:
            pass

    return {
        "success": True,
        "target_fps": target_fps,
        "format": ext,
        "mime": mime,
        "mode": mode,
        "total_extracted": len(frames_list),
        "total_available": total_raw,
        "truncated": truncated,
        "frames": frames_list,
    }


def create_frames_zip(
    frames_data: list[dict[str, Any]],
    target_fps: float = 12.0,
    image_format: str = "png",
) -> bytes:
    """Packages all extracted frames into a downloadable ZIP archive with manifest metadata."""
    zip_buf = io.BytesIO()
    ext = image_format.lower().lstrip(".")

    with zipfile.ZipFile(zip_buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        manifest_entries = []
        for f in frames_data:
            fname = f.get("filename") or f"frame_{f.get('frame_number', 1):04d}.{ext}"
            data_url = f.get("data_url", "")
            if "," in data_url:
                img_bytes = base64.b64decode(data_url.split(",", 1)[1])
            else:
                img_bytes = b""
            zf.writestr(fname, img_bytes)
            manifest_entries.append({
                "frame": f.get("frame_number"),
                "file": fname,
                "timestamp": f.get("time_str"),
                "seconds": f.get("timestamp_sec"),
                "width": f.get("width"),
                "height": f.get("height"),
            })

        # Add manifest
        meta = {
            "generator": "EveryInk - Video to Frames & FPS Modifier",
            "target_fps": target_fps,
            "format": ext,
            "total_frames": len(frames_data),
            "created_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "frames": manifest_entries,
        }
        zf.writestr("frames_manifest.json", json.dumps(meta, indent=2))

        # Add CSV for video editors / animators
        csv_buf = io.StringIO()
        csv_buf.write("Frame,Filename,Timestamp,Seconds,Width,Height\n")
        for m in manifest_entries:
            csv_buf.write(f"{m['frame']},{m['file']},{m['timestamp']},{m['seconds']},{m['width']},{m['height']}\n")
        zf.writestr("timestamps.csv", csv_buf.getvalue())

    return zip_buf.getvalue()


def create_demo_video(demo_type: str = "clock") -> bytes:
    """Generates a high-quality synthetic test video with 30 FPS and audio."""
    ffmpeg_exe = get_ffmpeg_exe()
    with tempfile.NamedTemporaryFile(suffix=".mp4", delete=False) as tf:
        out_path = tf.name

    try:
        if demo_type == "cinema":
            # 24 FPS color bars with audio tone
            cmd = [
                ffmpeg_exe, "-y",
                "-f", "lavfi", "-i", "smptebars=duration=3.5:size=640x360:rate=24",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=3.5",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
                "-c:a", "aac", "-b:a", "128k",
                "-shortest", "-movflags", "+faststart",
                out_path,
            ]
        elif demo_type == "speed":
            # 60 FPS motion test pattern
            cmd = [
                ffmpeg_exe, "-y",
                "-f", "lavfi", "-i", "testsrc2=duration=3:size=640x360:rate=60",
                "-f", "lavfi", "-i", "sine=frequency=523.25:duration=3",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
                "-c:a", "aac", "-b:a", "128k",
                "-shortest", "-movflags", "+faststart",
                out_path,
            ]
        else:
            # Default: 30 FPS animated clock test source
            cmd = [
                ffmpeg_exe, "-y",
                "-f", "lavfi", "-i", "testsrc=duration=4:size=640x360:rate=30",
                "-f", "lavfi", "-i", "sine=frequency=329.63:duration=4",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "ultrafast",
                "-c:a", "aac", "-b:a", "128k",
                "-shortest", "-movflags", "+faststart",
                out_path,
            ]

        subprocess.run(cmd, capture_output=True, text=True, errors="replace")
        with open(out_path, "rb") as f:
            return f.read()
    finally:
        if os.path.exists(out_path):
            try:
                os.remove(out_path)
            except OSError:
                pass
