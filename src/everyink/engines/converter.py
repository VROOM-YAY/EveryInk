"""Universal File Converter & Compressor engine for EveryInk.

Provides offline, high-speed conversion and compression across:
- Audio & Sound: MP3, WAV, OGG, FLAC, AIFF, and Audio-to-MIDI transcription & MIDI synthesis
- Images & Graphics: PNG, JPG/JPEG, WEBP, GIF, BMP, TIFF, ICO, SVG, PDF
- Documents & PDFs: PDF, DOCX, TXT, Markdown, HTML, RTF
- Tabular & Structured Data: CSV, JSON, XML, XLSX (Excel)
- Archives: ZIP, TAR, GZ, BZ2, TAR.GZ, TAR.BZ2
"""

from __future__ import annotations

import base64
import csv
import html
import io
import json
import math
import mimetypes
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
import textwrap
import xml.etree.ElementTree as ET
import zipfile
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageOps

from everyink.lazy_import import lazy_module

# Format libraries load the first time a conversion needs them (SciPy alone is ~90 MB of RAM
# and a few seconds of start-up on a slow PC).
sf = lazy_module("soundfile", group="convert")
mido = lazy_module("mido", group="convert")
pypdf = lazy_module("pypdf", group="convert")
docx = lazy_module("docx", group="convert")
openpyxl = lazy_module("openpyxl", group="convert")


def find_peaks(*args, **kwargs):  # scipy.signal.find_peaks, imported on first use
    from scipy.signal import find_peaks as _find_peaks

    return _find_peaks(*args, **kwargs)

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
    ]:
        if os.path.isfile(candidate):
            return candidate
    raise RuntimeError("FFmpeg executable could not be found.")


def _headless_browser() -> str | None:
    """A Chromium-based browser for headless rendering: Edge on Windows (always there),
    Chrome / Chromium / Edge on macOS and Linux when installed. None when there is none."""
    for name in ("msedge", "microsoft-edge", "google-chrome", "google-chrome-stable", "chromium", "chromium-browser"):
        exe = shutil.which(name)
        if exe:
            return exe
    for candidate in (
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
    ):
        if os.path.isfile(candidate):
            return candidate
    return None


# ---------------------------------------------------------------------------
# Supported Formats Metadata (matching FreeConvert category breakdown)
# ---------------------------------------------------------------------------

FORMAT_CATEGORIES: dict[str, dict[str, Any]] = {
    "audio": {
        "label": "Audio & Sound",
        "icon": "fa-solid fa-music",
        "formats": [
            {"ext": "mp3", "label": "MP3", "desc": "MPEG Audio Layer III (Universal audio)"},
            {"ext": "wav", "label": "WAV", "desc": "Waveform Audio File (Lossless uncompressed)"},
            {"ext": "midi", "label": "MIDI", "desc": "Musical Instrument Digital Interface (.mid)"},
            {"ext": "ogg", "label": "OGG", "desc": "Ogg Vorbis Audio"},
            {"ext": "flac", "label": "FLAC", "desc": "Free Lossless Audio Codec"},
            {"ext": "aiff", "label": "AIFF", "desc": "Apple Audio Interchange File Format"},
            {"ext": "m4a", "label": "M4A", "desc": "MPEG-4 Audio Container"},
            {"ext": "aac", "label": "AAC", "desc": "Advanced Audio Coding"},
        ],
    },
    "video": {
        "label": "Video & Animation",
        "icon": "fa-solid fa-video",
        "formats": [
            {"ext": "mp4", "label": "MP4", "desc": "MPEG-4 Part 14 Video"},
            {"ext": "webm", "label": "WEBM", "desc": "HTML5 WebM Video (VP9/Opus)"},
            {"ext": "gif", "label": "GIF", "desc": "High-Quality Animated GIF"},
            {"ext": "mkv", "label": "MKV", "desc": "Matroska Video Container"},
            {"ext": "avi", "label": "AVI", "desc": "Audio Video Interleave"},
            {"ext": "mov", "label": "MOV", "desc": "Apple QuickTime Movie"},
            {"ext": "flv", "label": "FLV", "desc": "Flash Video"},
            {"ext": "wmv", "label": "WMV", "desc": "Windows Media Video"},
            {"ext": "mp3", "label": "MP3", "desc": "Extract Soundtrack as MP3 Audio"},
            {"ext": "wav", "label": "WAV", "desc": "Extract Lossless Soundtrack as WAV"},
        ],
    },
    "image": {
        "label": "Picture & Graphics",
        "icon": "fa-solid fa-image",
        "formats": [
            {"ext": "png", "label": "PNG", "desc": "Portable Network Graphics (Lossless)"},
            {"ext": "jpg", "label": "JPG / JPEG", "desc": "Joint Photographic Experts Group"},
            {"ext": "webp", "label": "WEBP", "desc": "Modern efficient web image"},
            {"ext": "gif", "label": "GIF", "desc": "Graphics Interchange Format"},
            {"ext": "bmp", "label": "BMP", "desc": "Windows Bitmap"},
            {"ext": "tiff", "label": "TIFF", "desc": "Tagged Image File Format"},
            {"ext": "avif", "label": "AVIF", "desc": "AV1 Image File (small, modern)"},
            {"ext": "jxl", "label": "JXL", "desc": "JPEG XL (modern, lossless or lossy)"},
            {"ext": "ico", "label": "ICO", "desc": "Windows Icon (multi-size)"},
            {"ext": "svg", "label": "SVG", "desc": "Scalable Vector Graphics"},
            {"ext": "pdf", "label": "PDF", "desc": "Portable Document Format (Single or multi-page image)"},
        ],
    },
    "document": {
        "label": "PDF & Documents",
        "icon": "fa-solid fa-file-lines",
        "formats": [
            {"ext": "pdf", "label": "PDF", "desc": "Adobe Portable Document Format"},
            {"ext": "docx", "label": "DOCX", "desc": "Microsoft Word Document"},
            {"ext": "txt", "label": "TXT", "desc": "Plain UTF-8 Text"},
            {"ext": "md", "label": "MD", "desc": "Markdown Document"},
            {"ext": "html", "label": "HTML", "desc": "HyperText Markup Language"},
        ],
    },
    "data": {
        "label": "Data & Spreadsheets",
        "icon": "fa-solid fa-table",
        "formats": [
            {"ext": "csv", "label": "CSV", "desc": "Comma-Separated Values"},
            {"ext": "xlsx", "label": "XLSX", "desc": "Microsoft Excel Spreadsheet"},
            {"ext": "json", "label": "JSON", "desc": "JavaScript Object Notation"},
            {"ext": "xml", "label": "XML", "desc": "Extensible Markup Language"},
        ],
    },
    "archive": {
        "label": "Archive & Compression",
        "icon": "fa-solid fa-file-zipper",
        "formats": [
            {"ext": "zip", "label": "ZIP", "desc": "Standard ZIP Archive"},
            {"ext": "tar.gz", "label": "TAR.GZ", "desc": "Gzip Compressed Tarball"},
            {"ext": "tar.bz2", "label": "TAR.BZ2", "desc": "Bzip2 Compressed Tarball"},
            {"ext": "tar", "label": "TAR", "desc": "Uncompressed Tape Archive"},
        ],
    },
}

NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


def midi_note_to_name(note: int) -> str:
    """Convert MIDI number (21-108) to name like 'C4', 'A#3'."""
    octave = (note // 12) - 1
    name = NOTE_NAMES[note % 12]
    return f"{name}{octave}"


def hz_to_midi(hz: float) -> int | None:
    """Convert Hz to nearest MIDI note index (A0=21 to C8=108)."""
    if hz < 27.5 or hz > 4200.0 or math.isnan(hz):
        return None
    val = round(69.0 + 12.0 * math.log2(hz / 440.0))
    if 21 <= val <= 108:
        return int(val)
    return None


def midi_to_hz(note: int) -> float:
    return 440.0 * (2.0 ** ((note - 69.0) / 12.0))


# ---------------------------------------------------------------------------
# Audio Engine: Audio <-> MIDI, Transcoding & Compression
# ---------------------------------------------------------------------------

def _load_audio_to_mono(audio_bytes: bytes) -> tuple[np.ndarray, int]:
    """Read audio bytes into float32 1D numpy array in [-1.0, 1.0] and sample rate."""
    # Attempt decoding via FFmpeg subprocess (rock solid, handles MP3/WAV/OGG/M4A/AAC/MP4 without C stack overflow)
    try:
        ffmpeg_exe = get_ffmpeg_exe()
        proc = subprocess.run(
            [ffmpeg_exe, "-y", "-i", "pipe:0", "-vn", "-ac", "1", "-ar", "44100", "-f", "f32le", "pipe:1"],
            input=audio_bytes,
            capture_output=True,
            timeout=45,
        )
        if proc.returncode == 0 and len(proc.stdout) >= 100:
            mono = np.frombuffer(proc.stdout, dtype=np.float32).copy()
            max_val = np.max(np.abs(mono)) if len(mono) > 0 else 0.0
            if max_val > 1e-4:
                mono = mono / max_val
            return mono, 44100
    except Exception:
        pass

    # Secondary fallback to soundfile if FFmpeg is not available
    buf = io.BytesIO(audio_bytes)
    try:
        data, sr = sf.read(buf, dtype="float32")
    except Exception as exc:
        raise ValueError(f"Could not decode audio file: {exc}")

    if data.ndim > 1:
        # Convert multi-channel to mono
        mono = np.mean(data, axis=1)
    else:
        mono = data

    # Resample down if sample rate is excessively high (e.g. 96k/192k -> 22050/44100)
    if sr > 44100:
        step = int(round(sr / 44100.0))
        if step > 1:
            mono = mono[::step]
            sr = sr // step

    # Normalize amplitude
    max_val = np.max(np.abs(mono)) if len(mono) > 0 else 0.0
    if max_val > 1e-4:
        mono = mono / max_val
    return mono, sr


def audio_to_midi(
    audio_bytes: bytes,
    bpm: int = 120,
    sensitivity: float = 0.5,
    min_note_dur_ms: int = 40,
    mode: str = "melody",
    instrument_program: int = 0,
) -> dict[str, Any]:
    """
    Transcribes audio into a standard MIDI (.mid) file.
    Detects pitch onsets, fundamental frequencies (F0), durations, and note velocities.
    Supports monophonic melody and polyphonic harmonic note detection.
    """
    mono, sr = _load_audio_to_mono(audio_bytes)
    if len(mono) < 100:
        raise ValueError("Audio file is too short or silent.")

    # Window parameters
    win_size = 2048 if sr >= 32000 else 1024
    hop_size = int(sr * 0.02)  # 20ms analysis hop
    if hop_size < 128:
        hop_size = 128

    total_duration = len(mono) / sr
    hanning = np.hanning(win_size)
    freqs = np.fft.rfftfreq(win_size, 1.0 / sr)

    # Filtering mask for musical pitch (55 Hz / A1 to 2093 Hz / C7)
    valid_mask = (freqs >= 55.0) & (freqs <= 2100.0)
    freq_indices = np.where(valid_mask)[0]

    # Sensitivity adjustments
    rms_threshold = max(0.005, (1.0 - sensitivity) * 0.08)
    polyphonic = (mode == "polyphonic" or mode == "chords")

    frame_notes: list[list[dict[str, Any]]] = []

    for start_idx in range(0, len(mono) - win_size, hop_size):
        chunk = mono[start_idx : start_idx + win_size]
        rms = float(np.sqrt(np.mean(chunk**2)))
        frame_time = start_idx / sr

        if rms < rms_threshold:
            frame_notes.append([])
            continue

        windowed = chunk * hanning
        spectrum = np.abs(np.fft.rfft(windowed))

        # Restrict spectrum to valid musical frequencies
        sub_spec = spectrum[valid_mask]
        sub_freqs = freqs[valid_mask]

        if len(sub_spec) == 0:
            frame_notes.append([])
            continue

        active_in_frame: list[dict[str, Any]] = []

        if not polyphonic:
            # Monophonic: find dominant fundamental peak with harmonic reinforcement
            peak_sub_idx = np.argmax(sub_spec)
            peak_val = sub_spec[peak_sub_idx]
            if peak_val > 0.05:
                peak_hz = sub_freqs[peak_sub_idx]
                # Parabolic peak interpolation for exact frequency
                idx_full = freq_indices[peak_sub_idx]
                if 1 <= idx_full < len(spectrum) - 1:
                    alpha = spectrum[idx_full - 1]
                    beta = spectrum[idx_full]
                    gamma = spectrum[idx_full + 1]
                    denom = alpha - 2 * beta + gamma
                    if denom != 0:
                        delta = 0.5 * (alpha - gamma) / denom
                        peak_hz = (idx_full + delta) * (sr / win_size)

                mnote = hz_to_midi(peak_hz)
                if mnote:
                    vel = int(np.clip(round(35 + rms * 150), 40, 127))
                    active_in_frame.append({"note": mnote, "vel": vel, "time": frame_time})
        else:
            # Polyphonic: identify prominent peaks
            sub_max = float(np.max(sub_spec)) if len(sub_spec) > 0 else 0.0
            peaks, props = find_peaks(sub_spec, height=max(0.01, sub_max * 0.2), distance=5)
            # Take up to 4 loudest peaks in the spectrum
            if len(peaks) > 0:
                sorted_peaks = sorted(peaks, key=lambda p: sub_spec[p], reverse=True)[:4]
                for p in sorted_peaks:
                    peak_hz = sub_freqs[p]
                    mnote = hz_to_midi(peak_hz)
                    if mnote:
                        vel = int(np.clip(round(30 + rms * 140), 35, 120))
                        active_in_frame.append({"note": mnote, "vel": vel, "time": frame_time})

        frame_notes.append(active_in_frame)

    # Group continuous frames into discrete Note events
    notes_events: list[dict[str, Any]] = []
    min_dur_sec = max(0.03, min_note_dur_ms / 1000.0)

    # Track open notes
    open_notes: dict[int, dict[str, Any]] = {}

    for i, frame in enumerate(frame_notes):
        current_time = i * (hop_size / sr)
        current_pitches = {item["note"]: item for item in frame}

        # Check existing open notes
        closed_pitches = []
        for pitch, info in open_notes.items():
            if pitch in current_pitches:
                # Update velocity with peak
                info["vel"] = max(info["vel"], current_pitches[pitch]["vel"])
                info["last_time"] = current_time
            else:
                # Note ended
                dur = (current_time - info["start"])
                if dur >= min_dur_sec:
                    notes_events.append({
                        "pitch": pitch,
                        "name": midi_note_to_name(pitch),
                        "start": round(info["start"], 3),
                        "duration": round(dur, 3),
                        "velocity": info["vel"],
                    })
                closed_pitches.append(pitch)

        for p in closed_pitches:
            del open_notes[p]

        # Start newly appeared notes
        for pitch, item in current_pitches.items():
            if pitch not in open_notes:
                open_notes[pitch] = {
                    "start": current_time,
                    "last_time": current_time,
                    "vel": item["vel"],
                }

    # Flush remaining open notes
    for pitch, info in open_notes.items():
        dur = max(0.05, total_duration - info["start"])
        if dur >= min_dur_sec:
            notes_events.append({
                "pitch": pitch,
                "name": midi_note_to_name(pitch),
                "start": round(info["start"], 3),
                "duration": round(dur, 3),
                "velocity": info["vel"],
            })

    # Sort events chronologically
    notes_events.sort(key=lambda x: (x["start"], x["pitch"]))

    # Build standard MIDI file using mido
    ticks_per_beat = 480
    mid = mido.MidiFile(ticks_per_beat=ticks_per_beat)
    track = mido.MidiTrack()
    mid.tracks.append(track)

    tempo_val = mido.bpm2tempo(bpm)
    track.append(mido.MetaMessage("track_name", name="Converted Audio", time=0))
    track.append(mido.MetaMessage("set_tempo", tempo=tempo_val, time=0))
    track.append(mido.Message("program_change", program=int(instrument_program), time=0))

    # Convert notes to timestamped Note On / Note Off messages
    raw_msgs: list[dict[str, Any]] = []
    for ev in notes_events:
        raw_msgs.append({
            "time": ev["start"],
            "type": "note_on",
            "note": ev["pitch"],
            "vel": ev["velocity"],
        })
        raw_msgs.append({
            "time": ev["start"] + ev["duration"],
            "type": "note_off",
            "note": ev["pitch"],
            "vel": 0,
        })

    # Sort messages by time, placing note_off before note_on at identical timestamps
    raw_msgs.sort(key=lambda x: (x["time"], 0 if x["type"] == "note_off" else 1))

    ticks_per_sec = (ticks_per_beat * bpm) / 60.0
    last_tick = 0
    for m in raw_msgs:
        curr_tick = int(round(m["time"] * ticks_per_sec))
        delta = max(0, curr_tick - last_tick)
        last_tick = curr_tick
        track.append(mido.Message(m["type"], note=m["note"], velocity=m["vel"], time=delta))

    track.append(mido.MetaMessage("end_of_track", time=48))

    midi_io = io.BytesIO()
    mid.save(file=midi_io)
    midi_bytes = midi_io.getvalue()

    min_p = min((n["pitch"] for n in notes_events), default=60)
    max_p = max((n["pitch"] for n in notes_events), default=60)

    return {
        "midi_base64": base64.b64encode(midi_bytes).decode("ascii"),
        "midi_bytes_len": len(midi_bytes),
        "notes": notes_events,
        "stats": {
            "total_notes": len(notes_events),
            "duration_sec": round(total_duration, 2),
            "bpm": bpm,
            "mode": mode,
            "pitch_range": f"{midi_note_to_name(min_p)} ({min_p}) - {midi_note_to_name(max_p)} ({max_p})" if notes_events else "-",
        },
    }


def midi_to_audio(
    midi_bytes: bytes,
    sound_type: str = "piano",
    sample_rate: int = 44100,
    out_format: str = "wav",
) -> dict[str, Any]:
    """
    Synthesizes a MIDI file into clean, audible audio (WAV/FLAC) using multi-harmonic oscillator
    and smooth ADSR exponential envelopes.
    """
    buf = io.BytesIO(midi_bytes)
    mid = mido.MidiFile(file=buf)
    ticks_per_beat = mid.ticks_per_beat or 480

    # Default 120 bpm (500000 microseconds per beat)
    tempo = 500000
    events: list[tuple[float, str, int, int]] = []  # (abs_time_sec, msg_type, note, vel)

    curr_time_sec = 0.0
    # Process tracks
    for msg in mid:
        curr_time_sec += msg.time
        if msg.type == "note_on" and msg.velocity > 0:
            events.append((curr_time_sec, "on", msg.note, msg.velocity))
        elif msg.type == "note_off" or (msg.type == "note_on" and msg.velocity == 0):
            events.append((curr_time_sec, "off", msg.note, 0))

    if not events:
        raise ValueError("MIDI file does not contain any note events.")

    total_len_sec = max(e[0] for e in events) + 1.5
    total_samples = int(total_len_sec * sample_rate)
    audio = np.zeros(total_samples, dtype=np.float32)

    # Pair on/off into notes
    active_on: dict[int, tuple[float, int]] = {}
    note_list: list[dict[str, Any]] = []

    for t_sec, mtype, note, vel in events:
        if mtype == "on":
            active_on[note] = (t_sec, vel)
        elif mtype == "off" and note in active_on:
            on_t, on_vel = active_on.pop(note)
            note_list.append({"note": note, "start": on_t, "dur": max(0.05, t_sec - on_t), "vel": on_vel})

    for note, (on_t, on_vel) in active_on.items():
        note_list.append({"note": note, "start": on_t, "dur": 0.5, "vel": on_vel})

    # Render each note
    for n in note_list:
        freq = midi_to_hz(n["note"])
        start_samp = int(n["start"] * sample_rate)
        # Add release tail
        release_sec = 0.3 if sound_type == "piano" else 0.15
        dur_sec = n["dur"] + release_sec
        note_samps = int(dur_sec * sample_rate)

        if start_samp >= total_samples or note_samps <= 0:
            continue

        t = np.linspace(0, dur_sec, note_samps, endpoint=False)

        # Multi-harmonic synthesis
        if sound_type == "piano":
            # Rich piano timbre: fundamental + 2nd, 3rd, 4th harmonics with decaying weights
            sig = (
                1.0 * np.sin(2 * np.pi * freq * t)
                + 0.5 * np.sin(2 * np.pi * freq * 2 * t)
                + 0.25 * np.sin(2 * np.pi * freq * 3 * t)
                + 0.12 * np.sin(2 * np.pi * freq * 4 * t)
            )
            # ADSR envelope
            attack = int(sample_rate * 0.005)
            env = np.exp(-t * (3.0 + freq / 400.0))
            if attack < note_samps:
                env[:attack] *= np.linspace(0.0, 1.0, attack)
        elif sound_type == "bell":
            sig = (
                1.0 * np.sin(2 * np.pi * freq * t)
                + 0.6 * np.sin(2 * np.pi * freq * 2.76 * t)
                + 0.3 * np.sin(2 * np.pi * freq * 5.4 * t)
            )
            env = np.exp(-t * 2.0)
        else:  # synth / square-like
            sig = (
                1.0 * np.sin(2 * np.pi * freq * t)
                + 0.33 * np.sin(2 * np.pi * freq * 3 * t)
                + 0.2 * np.sin(2 * np.pi * freq * 5 * t)
            )
            env = np.ones(note_samps, dtype=np.float32)
            att = int(sample_rate * 0.02)
            if att < note_samps:
                env[:att] = np.linspace(0.0, 1.0, att)
            # Release fade
            rel_samps = int(release_sec * sample_rate)
            if rel_samps < note_samps:
                env[-rel_samps:] *= np.linspace(1.0, 0.0, rel_samps)

        amp = (n["vel"] / 127.0) * 0.4
        rendered = (sig * env * amp).astype(np.float32)

        end_samp = min(total_samples, start_samp + note_samps)
        fit_len = end_samp - start_samp
        audio[start_samp:end_samp] += rendered[:fit_len]

    # Normalize audio
    max_amp = np.max(np.abs(audio))
    if max_amp > 0.001:
        audio = (audio / max_amp) * 0.92

    out_buf = io.BytesIO()
    fmt_target = out_format.upper()
    if fmt_target not in sf.available_formats():
        fmt_target = "WAV"
    sf.write(out_buf, audio, sample_rate, format=fmt_target)
    out_bytes = out_buf.getvalue()

    return {
        "audio_base64": base64.b64encode(out_bytes).decode("ascii"),
        "format": fmt_target.lower(),
        "duration_sec": round(total_len_sec, 2),
        "note_count": len(note_list),
        "size_bytes": len(out_bytes),
    }


def convert_audio_file(
    audio_bytes: bytes,
    out_format: str,
    bitrate_kbps: int = 192,
    sample_rate: int | None = None,
    mono: bool = False,
) -> tuple[bytes, str]:
    """Transcodes audio between WAV, MP3, OGG, FLAC, AIFF, M4A, AAC, Opus, WMA using FFmpeg."""
    out_fmt = out_format.lower().replace(".", "").strip()
    if out_fmt in ("mid", "midi"):
        res = audio_to_midi(audio_bytes)
        return base64.b64decode(res["midi_base64"]), "audio/midi"

    # Use FFmpeg subprocess (robust against C stack overflows, handles all codecs)
    try:
        ffmpeg_exe = get_ffmpeg_exe()
        fmt_map = {
            "mp3": ("mp3", "libmp3lame", "audio/mpeg"),
            "wav": ("wav", "pcm_s16le", "audio/wav"),
            "ogg": ("ogg", "libvorbis", "audio/ogg"),
            "flac": ("flac", "flac", "audio/flac"),
            "m4a": ("ipod", "aac", "audio/mp4"),
            "aac": ("adts", "aac", "audio/aac"),
            "aiff": ("aiff", "pcm_s16be", "audio/aiff"),
            "wma": ("asf", "wmav2", "audio/x-ms-wma"),
            "opus": ("opus", "libopus", "audio/opus"),
        }
        f_muxer, f_codec, mime = fmt_map.get(out_fmt, ("wav", "pcm_s16le", "audio/wav"))

        cmd = [ffmpeg_exe, "-y", "-i", "pipe:0", "-vn"]
        if mono:
            cmd.extend(["-ac", "1"])
        if sample_rate and sample_rate > 0:
            cmd.extend(["-ar", str(sample_rate)])
        if bitrate_kbps and bitrate_kbps > 0 and out_fmt in ("mp3", "ogg", "m4a", "aac", "wma", "opus"):
            cmd.extend(["-b:a", f"{bitrate_kbps}k"])
        if f_muxer in ("ipod", "mp4"):
            cmd.extend(["-movflags", "frag_keyframe+empty_moov"])
        cmd.extend(["-c:a", f_codec, "-f", f_muxer, "pipe:1"])

        proc = subprocess.run(cmd, input=audio_bytes, capture_output=True, timeout=60)
        if proc.returncode == 0 and len(proc.stdout) > 0:
            return proc.stdout, mime
    except Exception:
        pass

    # Secondary fallback to soundfile
    in_buf = io.BytesIO(audio_bytes)
    data, sr = sf.read(in_buf, dtype="float32")

    if mono and data.ndim > 1:
        data = np.mean(data, axis=1)

    if sample_rate and sample_rate != sr:
        target_len = int(round(len(data) * (sample_rate / sr)))
        indices = np.linspace(0, len(data) - 1, target_len)
        if data.ndim == 1:
            data = np.interp(indices, np.arange(len(data)), data).astype(np.float32)
        else:
            chans = [np.interp(indices, np.arange(len(data)), data[:, c]) for c in range(data.shape[1])]
            data = np.column_stack(chans).astype(np.float32)
        sr = sample_rate

    out_fmt_upper = out_fmt.upper()
    if out_fmt_upper not in sf.available_formats():
        out_fmt_upper = "WAV"

    out_buf = io.BytesIO()
    sf.write(out_buf, data, sr, format=out_fmt_upper)
    return out_buf.getvalue(), f"audio/{out_fmt_upper.lower()}"


def compress_audio_file(
    audio_bytes: bytes,
    quality: str = "balanced",
    target_format: str = "ogg",
) -> tuple[bytes, str, float]:
    """
    Compresses audio by downsampling sample rate, downmixing to mono if needed,
    and encoding with optimized bitrate while retaining the original audio format if possible.
    """
    orig_len = len(audio_bytes)
    tf = (target_format or "ogg").lower().replace(".", "").strip()
    out_fmt = tf if tf in ("mp3", "wav", "ogg", "flac", "aiff", "m4a", "aac", "opus", "wma") else "ogg"

    if quality == "ultra":
        target_sr = 16000
        mono = True
        bitrate = 64
    elif quality == "high":
        target_sr = 44100
        mono = False
        bitrate = 192
    else:  # balanced
        target_sr = 24000
        mono = True
        bitrate = 112

    compressed_bytes, mime = convert_audio_file(audio_bytes, out_fmt, sample_rate=target_sr, mono=mono, bitrate_kbps=bitrate)
    if len(compressed_bytes) >= orig_len:
        return audio_bytes, mime, 0.0
    saved_pct = round(max(0.0, (orig_len - len(compressed_bytes)) / max(1, orig_len)) * 100.0, 1)
    return compressed_bytes, mime, saved_pct


# ---------------------------------------------------------------------------
# Video Engine: Convert & Compress (MP4, WEBM, MKV, AVI, MOV, FLV, WMV, GIF, Audio extraction)
# ---------------------------------------------------------------------------

def convert_video_file(
    video_bytes: bytes,
    out_format: str,
    options: dict[str, Any] | None = None,
) -> tuple[bytes, str]:
    """Converts video to video (MP4, WEBM, MKV, AVI, MOV, FLV, WMV), animated GIF, or extracts audio."""
    opts = options or {}
    tgt = out_format.lower().replace(".", "").strip()
    ffmpeg_exe = get_ffmpeg_exe()

    # Video -> Audio extraction
    if tgt in ("mp3", "wav", "ogg", "flac", "m4a", "aac", "aiff"):
        return convert_audio_file(video_bytes, tgt, bitrate_kbps=int(opts.get("bitrate_kbps", 192)))

    # Video -> MIDI (audio extraction + pitch detection)
    if tgt in ("mid", "midi"):
        res = audio_to_midi(video_bytes)
        return base64.b64decode(res["midi_base64"]), "audio/midi"

    with tempfile.NamedTemporaryFile(suffix=".tmp", delete=False) as in_f:
        in_f.write(video_bytes)
        in_path = in_f.name

    out_suffix = f".{tgt}"
    with tempfile.NamedTemporaryFile(suffix=out_suffix, delete=False) as out_f:
        out_path = out_f.name

    try:
        if tgt == "gif":
            # High-fidelity 2-pass palette GIF conversion
            fps = int(opts.get("fps", 12))
            width = int(opts.get("width", 480))
            filter_str = f"fps={fps},scale={width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5"
            cmd = [ffmpeg_exe, "-y", "-i", in_path, "-vf", filter_str, out_path]
            mime = "image/gif"
        elif tgt == "webm":
            cmd = [
                ffmpeg_exe, "-y", "-i", in_path,
                "-c:v", "libvpx-vp9", "-crf", "30", "-b:v", "0",
                "-c:a", "libopus", "-b:a", "128k",
                out_path,
            ]
            mime = "video/webm"
        elif tgt == "mp4":
            cmd = [
                ffmpeg_exe, "-y", "-i", in_path,
                "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", "-preset", "fast",
                "-c:a", "aac", "-b:a", "160k",
                "-movflags", "+faststart",
                out_path,
            ]
            mime = "video/mp4"
        elif tgt == "avi":
            cmd = [
                ffmpeg_exe, "-y", "-i", in_path,
                "-c:v", "mpeg4", "-qscale:v", "3",
                "-c:a", "libmp3lame", "-b:a", "160k",
                out_path,
            ]
            mime = "video/x-msvideo"
        elif tgt == "mov":
            cmd = [
                ffmpeg_exe, "-y", "-i", in_path,
                "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23",
                "-c:a", "aac", "-b:a", "160k",
                out_path,
            ]
            mime = "video/quicktime"
        elif tgt == "mkv":
            cmd = [
                ffmpeg_exe, "-y", "-i", in_path,
                "-c:v", "copy", "-c:a", "copy",
                out_path,
            ]
            mime = "video/x-matroska"
        elif tgt == "flv":
            cmd = [
                ffmpeg_exe, "-y", "-i", in_path,
                "-c:v", "flv", "-c:a", "mp3",
                out_path,
            ]
            mime = "video/x-flv"
        elif tgt == "wmv":
            cmd = [
                ffmpeg_exe, "-y", "-i", in_path,
                "-c:v", "wmv2", "-b:v", "1500k",
                "-c:a", "wmav2", "-b:a", "128k",
                out_path,
            ]
            mime = "video/x-ms-wmv"
        else:
            cmd = [
                ffmpeg_exe, "-y", "-i", in_path,
                "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23",
                "-c:a", "aac", "-b:a", "160k",
                out_path,
            ]
            mime = "video/mp4"

        proc = subprocess.run(cmd, capture_output=True, timeout=120)
        if proc.returncode != 0:
            err = proc.stderr.decode("utf-8", errors="ignore")[-400:]
            raise ValueError(f"Video conversion failed: {err}")

        result_bytes = Path(out_path).read_bytes()
        return result_bytes, mime
    finally:
        for p in (in_path, out_path):
            try:
                if os.path.exists(p):
                    os.remove(p)
            except Exception:
                pass


def compress_video_file(
    video_bytes: bytes,
    target_reduction_pct: int = 50,
    quality_preset: str = "balanced",
    target_format: str = "mp4",
) -> tuple[bytes, str, float]:
    """Compresses video by tuning CRF, downscaling resolution if aggressive, and reducing audio bitrate."""
    orig_len = len(video_bytes)
    tf = (target_format or "mp4").lower().replace(".", "").strip()
    out_ext = tf if tf in ("mp4", "webm", "mkv", "avi", "mov", "flv") else "mp4"

    ffmpeg_exe = get_ffmpeg_exe()

    with tempfile.NamedTemporaryFile(suffix=f".{out_ext}", delete=False) as in_f:
        in_f.write(video_bytes)
        in_path = in_f.name

    out_path = in_path + f"_compressed.{out_ext}"

    try:
        reduction = int(target_reduction_pct or 0)
        preset = quality_preset.lower()

        if preset == "ultra" or reduction >= 75:
            crf = "34"
            audio_br = "64k"
            vf = "scale=trunc(iw*0.6/2)*2:trunc(ih*0.6/2)*2"
        elif reduction >= 60:
            crf = "30"
            audio_br = "96k"
            vf = "scale=trunc(iw*0.8/2)*2:trunc(ih*0.8/2)*2"
        elif preset == "high" or (0 < reduction <= 30):
            crf = "22"
            audio_br = "160k"
            vf = None
        else:  # balanced
            crf = "26"
            audio_br = "128k"
            vf = None

        cmd = [ffmpeg_exe, "-y", "-i", in_path]
        if out_ext == "webm":
            cmd.extend(["-c:v", "libvpx-vp9", "-crf", crf, "-b:v", "0"])
            if vf:
                cmd.extend(["-vf", vf])
            cmd.extend(["-c:a", "libopus", "-b:a", audio_br])
            mime = "video/webm"
        else:
            cmd.extend(["-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", crf, "-preset", "fast"])
            if vf:
                cmd.extend(["-vf", vf])
            cmd.extend(["-c:a", "aac", "-b:a", audio_br, "-movflags", "+faststart"])
            mime = f"video/{out_ext}"

        cmd.append(out_path)

        proc = subprocess.run(cmd, capture_output=True, timeout=120)
        if proc.returncode != 0:
            return video_bytes, mime, 0.0

        compressed_bytes = Path(out_path).read_bytes()
        if len(compressed_bytes) >= orig_len:
            return video_bytes, mime, 0.0
        saved_pct = round(max(0.0, (orig_len - len(compressed_bytes)) / max(1, orig_len)) * 100.0, 1)
        return compressed_bytes, mime, saved_pct
    finally:
        for p in (in_path, out_path):
            try:
                if os.path.exists(p):
                    os.remove(p)
            except Exception:
                pass


# ---------------------------------------------------------------------------
# Image Engine: Convert & Compress (PNG, JPG, WEBP, GIF, BMP, TIFF, ICO, SVG, PDF)
# ---------------------------------------------------------------------------

def _svg_to_raster(svg_bytes: bytes) -> bytes:
    """Renders SVG to lossless PNG raster bytes using Edge headless or embedded data."""
    # 1. Check if SVG has embedded base64 raster image
    match = re.search(r'href=["\']data:image/([^;]+);base64,([^"\']+)["\']', svg_bytes.decode("utf-8", errors="ignore"))
    if match:
        try:
            raw_b64 = match.group(2)
            embedded_bytes = base64.b64decode(raw_b64)
            img = Image.open(io.BytesIO(embedded_bytes))
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            return buf.getvalue()
        except Exception:
            pass

    # 2. Render via a headless Chromium browser (Edge on Windows, Chrome / Chromium elsewhere)
    edge_exe = _headless_browser()
    if edge_exe:
        w, h = 800, 600
        try:
            root = ET.fromstring(svg_bytes)
            sw = root.attrib.get("width", "")
            sh = root.attrib.get("height", "")
            m_w = re.match(r"([\d.]+)", sw)
            m_h = re.match(r"([\d.]+)", sh)
            if m_w and m_h:
                w = max(16, min(4096, int(float(m_w.group(1)))))
                h = max(16, min(4096, int(float(m_h.group(1)))))
        except Exception:
            pass

        with tempfile.NamedTemporaryFile(suffix=".svg", delete=False) as f_in:
            f_in.write(svg_bytes)
            in_path = f_in.name

        out_path = in_path + ".png"

        html_wrapper = (
            f"<!DOCTYPE html><html><head><style>"
            f"html, body {{ margin: 0; padding: 0; width: {w}px; height: {h}px; overflow: hidden; background: transparent; }}"
            f"img {{ width: {w}px; height: {h}px; display: block; }}"
            f"</style></head><body>"
            f'<img src="{Path(in_path).as_uri()}" />'
            f"</body></html>"
        )
        with tempfile.NamedTemporaryFile(suffix=".html", delete=False) as f_html:
            f_html.write(html_wrapper.encode("utf-8"))
            html_path = f_html.name

        try:
            proc = subprocess.run([
                edge_exe, "--headless=new", "--disable-gpu", "--default-background-color=00000000",
                f"--screenshot={out_path}",
                f"--window-size={w},{h}",
                Path(html_path).as_uri(),
            ], capture_output=True, timeout=30)

            if os.path.isfile(out_path) and os.path.getsize(out_path) > 0:
                with open(out_path, "rb") as f:
                    return f.read()
        except Exception:
            pass
        finally:
            for p in (in_path, html_path, out_path):
                if os.path.exists(p):
                    try: os.remove(p)
                    except Exception: pass

    # 3. Fallback: create a raster placeholder with SVG text info
    from PIL import ImageDraw
    fallback_img = Image.new("RGBA", (400, 300), (240, 243, 246, 255))
    draw = ImageDraw.Draw(fallback_img)
    draw.text((20, 140), "SVG Vector Graphics", fill=(30, 41, 59))
    buf = io.BytesIO()
    fallback_img.save(buf, format="PNG")
    return buf.getvalue()


_EXTRA_FORMATS: dict[str, bool] | None = None


def _register_extra_image_formats() -> dict[str, bool]:
    """HEIC/HEIF (iPhone photos) and JPEG XL come from optional Pillow plugins."""
    global _EXTRA_FORMATS
    if _EXTRA_FORMATS is None:
        _EXTRA_FORMATS = {"heic": False, "jxl": False}
        try:
            import pillow_heif  # type: ignore

            pillow_heif.register_heif_opener()
            _EXTRA_FORMATS["heic"] = True
        except Exception:
            pass
        try:
            import pillow_jxl  # type: ignore  # noqa: F401

            _EXTRA_FORMATS["jxl"] = True
        except Exception:
            pass
    return _EXTRA_FORMATS


def convert_image_file(
    image_bytes: bytes,
    out_format: str,
    quality: int = 85,
    resize_pct: int = 100,
    strip_exif: bool = True,
) -> tuple[bytes, str]:
    """Converts image between all major raster & vector formats."""
    out_fmt = out_format.lower().lstrip(".").strip()

    # If input is SVG
    if image_bytes.lstrip().startswith(b"<svg") or b"<svg" in image_bytes[:128]:
        if out_fmt == "svg":
            return image_bytes, "image/svg+xml"
        image_bytes = _svg_to_raster(image_bytes)
        if out_fmt == "png" and (resize_pct == 100 or resize_pct <= 0):
            return image_bytes, "image/png"

    _register_extra_image_formats()
    in_buf = io.BytesIO(image_bytes)
    try:
        img = Image.open(in_buf)
    except Exception as exc:
        raise ValueError(f"Could not open image file: {exc}")

    # Scale if requested
    if 1 <= resize_pct < 100 or resize_pct > 100:
        factor = resize_pct / 100.0
        new_w = max(1, int(round(img.width * factor)))
        new_h = max(1, int(round(img.height * factor)))
        img = img.resize((new_w, new_h), Image.Resampling.LANCZOS)

    out_buf = io.BytesIO()

    if out_fmt in ("jpg", "jpeg"):
        # JPEG doesn't support alpha -> composite onto white background
        if img.mode in ("RGBA", "LA", "P"):
            img_rgba = img.convert("RGBA")
            bg = Image.new("RGB", img_rgba.size, (255, 255, 255))
            bg.paste(img_rgba, mask=img_rgba.split()[3])
            img = bg
        elif img.mode != "RGB":
            img = img.convert("RGB")
        img.save(out_buf, format="JPEG", quality=quality, optimize=True)
        return out_buf.getvalue(), "image/jpeg"

    if out_fmt == "png":
        img.save(out_buf, format="PNG", optimize=True, compress_level=9)
        return out_buf.getvalue(), "image/png"

    if out_fmt == "webp":
        img.save(out_buf, format="WEBP", quality=quality, method=6)
        return out_buf.getvalue(), "image/webp"

    if out_fmt == "ico":
        # Windows multi-size ICO
        sizes = [(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]
        valid_sizes = [s for s in sizes if s[0] <= max(img.width, 16) and s[1] <= max(img.height, 16)]
        if not valid_sizes:
            valid_sizes = [(32, 32)]
        if img.mode not in ("RGBA", "RGB"):
            img = img.convert("RGBA")
        img.save(out_buf, format="ICO", sizes=valid_sizes)
        return out_buf.getvalue(), "image/x-icon"

    if out_fmt == "bmp":
        if img.mode != "RGB":
            img = img.convert("RGB")
        img.save(out_buf, format="BMP")
        return out_buf.getvalue(), "image/bmp"

    if out_fmt in ("tif", "tiff"):
        img.save(out_buf, format="TIFF", compression="tiff_lzw")
        return out_buf.getvalue(), "image/tiff"

    if out_fmt == "avif":
        img.save(out_buf, format="AVIF", quality=quality)
        return out_buf.getvalue(), "image/avif"

    if out_fmt == "jxl":
        if not _register_extra_image_formats().get("jxl"):
            raise ValueError("JPEG XL support (pillow-jxl-plugin) is not installed. Run run.bat once to repair.")
        img.save(out_buf, format="JXL", quality=quality)
        return out_buf.getvalue(), "image/jxl"

    if out_fmt == "gif":
        img.save(out_buf, format="GIF", optimize=True)
        return out_buf.getvalue(), "image/gif"

    if out_fmt == "pdf":
        # Save image as single-page PDF
        if img.mode not in ("RGB", "L"):
            img = img.convert("RGB")
        img.save(out_buf, format="PDF", resolution=150.0)
        return out_buf.getvalue(), "application/pdf"

    if out_fmt == "svg":
        # Vector SVG container embedding clean base64 image data or path
        img_b64 = base64.b64encode(image_bytes).decode("ascii")
        mime_orig = "image/png" if image_bytes.startswith(b"\x89PNG") else "image/jpeg"
        svg_xml = (
            f'<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{img.width}" height="{img.height}" viewBox="0 0 {img.width} {img.height}">\n'
            f'  <image width="{img.width}" height="{img.height}" href="data:{mime_orig};base64,{img_b64}" />\n'
            f'</svg>'
        )
        return svg_xml.encode("utf-8"), "image/svg+xml"

    # Fallback to PNG
    img.save(out_buf, format="PNG")
    return out_buf.getvalue(), "image/png"


def compress_image_file(
    image_bytes: bytes,
    quality: int = 75,
    max_dimension: int = 1920,
    target_format: str = "jpg",
) -> tuple[bytes, str, float]:
    """Compresses image while preserving its format."""
    orig_len = len(image_bytes)
    in_buf = io.BytesIO(image_bytes)
    img = Image.open(in_buf)

    # Downscale if exceeding max_dimension
    w, h = img.size
    if max(w, h) > max_dimension:
        ratio = max_dimension / float(max(w, h))
        img = img.resize((int(w * ratio), int(h * ratio)), Image.Resampling.LANCZOS)

    out_buf = io.BytesIO()
    tf = (target_format or "jpg").lower().replace(".", "").strip()

    if tf == "webp":
        img.save(out_buf, format="WEBP", quality=quality, method=6)
        mime = "image/webp"
    elif tf in ("jpg", "jpeg"):
        if img.mode in ("RGBA", "P"):
            img = img.convert("RGB")
        img.save(out_buf, format="JPEG", quality=quality, optimize=True)
        mime = "image/jpeg"
    elif tf == "gif":
        img.save(out_buf, format="GIF", optimize=True)
        mime = "image/gif"
    elif tf in ("tif", "tiff"):
        img.save(out_buf, format="TIFF", compression="tiff_lzw")
        mime = "image/tiff"
    else:  # PNG compression
        if img.mode == "RGBA":
            try:
                quantized = img.quantize(colors=256, method=Image.Quantize.FASTOCTREE)
                quantized.save(out_buf, format="PNG", optimize=True)
            except Exception:
                img.save(out_buf, format="PNG", optimize=True)
        elif img.mode == "RGB":
            try:
                quantized = img.quantize(colors=256, method=Image.Quantize.MEDIANCUT)
                quantized.save(out_buf, format="PNG", optimize=True)
            except Exception:
                img.save(out_buf, format="PNG", optimize=True)
        else:
            img = img.convert("RGB")
            try:
                quantized = img.quantize(colors=256, method=Image.Quantize.MEDIANCUT)
                quantized.save(out_buf, format="PNG", optimize=True)
            except Exception:
                img.save(out_buf, format="PNG", optimize=True)
        mime = "image/png"

    comp_bytes = out_buf.getvalue()
    if len(comp_bytes) >= orig_len:
        return image_bytes, mime, 0.0
    saved_pct = round(max(0.0, (orig_len - len(comp_bytes)) / max(1, orig_len)) * 100.0, 1)
    return comp_bytes, mime, saved_pct


# ---------------------------------------------------------------------------
# Document & Data Engine (PDF, DOCX, TXT, MD, HTML, CSV, JSON, XML, XLSX)
# ---------------------------------------------------------------------------

class HTMLTextExtractor(HTMLParser):
    """Extracts clean text and paragraphs from HTML without tags or scripts."""
    def __init__(self) -> None:
        super().__init__()
        self.text_parts: list[str] = []
        self.in_script: bool = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("script", "style"):
            self.in_script = True
        elif tag in ("p", "div", "br", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "li"):
            self.text_parts.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style"):
            self.in_script = False
        elif tag in ("p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "li"):
            self.text_parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self.in_script:
            self.text_parts.append(data)

    def get_text(self) -> str:
        raw = "".join(self.text_parts)
        return re.sub(r"\n{3,}", "\n\n", raw).strip()


def _extract_text_from_pdf(pdf_bytes: bytes) -> str:
    reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
    if reader.is_encrypted:
        try:
            reader.decrypt("")
        except Exception:
            pass
    pages_txt = []
    for idx, page in enumerate(reader.pages):
        t = page.extract_text() or ""
        pages_txt.append(f"--- Page {idx + 1} ---\n{t.strip()}")
    return "\n\n".join(pages_txt)


def _extract_text_from_docx(docx_bytes: bytes) -> str:
    doc = docx.Document(io.BytesIO(docx_bytes))
    blocks = []
    for p in doc.paragraphs:
        t = p.text.strip()
        if t:
            blocks.append(t)
    for table in doc.tables:
        table_rows = []
        for row in table.rows:
            row_txt = " | ".join(c.text.strip() for c in row.cells if c.text.strip())
            if row_txt:
                table_rows.append(row_txt)
        if table_rows:
            blocks.append("\n".join(table_rows))
    return "\n\n".join(blocks)


def _text_to_docx(text: str) -> bytes:
    doc = docx.Document()
    for block in text.split("\n\n"):
        block = block.strip()
        if not block:
            continue
        if block.startswith("# "):
            doc.add_heading(block[2:], level=1)
        elif block.startswith("## "):
            doc.add_heading(block[3:], level=2)
        elif block.startswith("### "):
            doc.add_heading(block[4:], level=3)
        elif block.startswith(("- ", "* ")):
            for line in block.splitlines():
                line = line.strip()
                if line.startswith(("- ", "* ")):
                    doc.add_paragraph(line[2:], style="List Bullet")
                elif line:
                    doc.add_paragraph(line)
        else:
            doc.add_paragraph(block)
    out_buf = io.BytesIO()
    doc.save(out_buf)
    return out_buf.getvalue()


def _text_to_pdf(text: str, title: str = "Converted Document") -> bytes:
    """Renders plain text or markdown to a clean, readable PDF with word wrapping and TrueType font."""
    from PIL import ImageDraw, ImageFont

    raw_lines = text.splitlines()
    lines: list[str] = []
    for r in raw_lines:
        if not r.strip():
            lines.append("")
        else:
            lines.extend(textwrap.wrap(r, width=90) or [""])

    page_w, page_h = 2480, 3508  # A4 at 300 DPI
    margin = 150
    line_h = 50

    font = None
    header_font = None
    for font_path in [r"C:\Windows\Fonts\arial.ttf", r"C:\Windows\Fonts\segoeui.ttf"]:
        if os.path.isfile(font_path):
            try:
                font = ImageFont.truetype(font_path, size=34)
                header_font = ImageFont.truetype(font_path, size=42)
                break
            except Exception:
                pass

    pages: list[Image.Image] = []
    curr_page = Image.new("RGB", (page_w, page_h), (255, 255, 255))
    draw = ImageDraw.Draw(curr_page)

    y = margin
    draw.rectangle([(margin, margin - 50), (page_w - margin, margin - 44)], fill=(50, 80, 180))
    if header_font and title:
        draw.text((margin, margin - 110), title[:60], fill=(50, 80, 180), font=header_font)

    for line in lines:
        if y + line_h > page_h - margin:
            pages.append(curr_page)
            curr_page = Image.new("RGB", (page_w, page_h), (255, 255, 255))
            draw = ImageDraw.Draw(curr_page)
            y = margin

        if font:
            draw.text((margin, y), line, fill=(20, 20, 20), font=font)
        else:
            draw.text((margin, y), line, fill=(20, 20, 20))
        y += line_h

    pages.append(curr_page)

    pdf_buf = io.BytesIO()
    if len(pages) == 1:
        pages[0].save(pdf_buf, format="PDF", resolution=300.0)
    else:
        pages[0].save(pdf_buf, format="PDF", resolution=300.0, save_all=True, append_images=pages[1:])
    return pdf_buf.getvalue()


def _html_to_pdf(html_bytes: bytes, title: str = "Document") -> bytes:
    """Renders HTML directly to PDF via a headless Chromium browser or text fallback."""
    edge_exe = _headless_browser()
    if edge_exe:
        with tempfile.NamedTemporaryFile(suffix=".html", delete=False) as f_in:
            f_in.write(html_bytes)
            in_path = f_in.name
        out_path = in_path + ".pdf"
        try:
            proc = subprocess.run([
                edge_exe, "--headless=new", "--disable-gpu",
                f"--print-to-pdf={out_path}",
                Path(in_path).as_uri(),
            ], capture_output=True, timeout=30)
            if os.path.isfile(out_path) and os.path.getsize(out_path) > 0:
                with open(out_path, "rb") as f:
                    return f.read()
        except Exception:
            pass
        finally:
            for p in (in_path, out_path):
                if os.path.exists(p):
                    try: os.remove(p)
                    except Exception: pass

    # Fallback to HTML text extraction and _text_to_pdf
    ext = HTMLTextExtractor()
    ext.feed(html_bytes.decode("utf-8", errors="replace"))
    return _text_to_pdf(ext.get_text(), title=title)


def convert_data_file(
    content_bytes: bytes,
    in_ext: str,
    out_ext: str,
) -> tuple[bytes, str]:
    """Converts between CSV, JSON, XML, and XLSX spreadsheets."""
    in_fmt = in_ext.lower().lstrip(".").strip()
    out_fmt = out_ext.lower().lstrip(".").strip()

    rows: list[dict[str, Any]] = []

    # 1. Parse Input to list of dict rows
    if in_fmt == "csv":
        text = content_bytes.decode("utf-8", errors="replace")
        sample = text[:4096]
        delim = ","
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=",\t;|")
            delim = dialect.delimiter
        except Exception:
            pass
        reader = csv.DictReader(io.StringIO(text), delimiter=delim)
        rows = list(reader)
    elif in_fmt == "json":
        data = json.loads(content_bytes.decode("utf-8", errors="replace"))
        if isinstance(data, list):
            rows = [r if isinstance(r, dict) else {"value": r} for r in data]
        elif isinstance(data, dict):
            for key in ("data", "records", "items", "rows", "results"):
                if key in data and isinstance(data[key], list):
                    rows = [r if isinstance(r, dict) else {"value": r} for r in data[key]]
                    break
            else:
                rows = [data]
    elif in_fmt == "xlsx":
        wb = openpyxl.load_workbook(io.BytesIO(content_bytes), data_only=True)
        sheet = wb.active
        header = [str(c.value) if c.value is not None else f"col_{i}" for i, c in enumerate(sheet[1])]
        for r in sheet.iter_rows(min_row=2, values_only=True):
            if any(v is not None for v in r):
                rows.append({header[i]: (v if v is not None else "") for i, v in enumerate(r)})
    elif in_fmt == "xml":
        root = ET.fromstring(content_bytes.decode("utf-8", errors="replace"))
        for child in root:
            row_dict = {}
            for item in child:
                row_dict[item.tag] = item.text or ""
            # If child has attributes
            if child.attrib:
                for ak, av in child.attrib.items():
                    if ak not in row_dict:
                        row_dict[ak] = av
            if row_dict:
                rows.append(row_dict)

    if not rows:
        raise ValueError(f"Could not extract table rows from {in_fmt} data.")

    # Collect union of all headers across rows
    headers: list[str] = []
    for r in rows:
        for k in r.keys():
            if k not in headers:
                headers.append(k)
    if not headers:
        headers = ["col_1"]

    # 2. Serialize to Target Format
    out_buf = io.BytesIO()

    if out_fmt == "csv":
        out_str = io.StringIO()
        writer = csv.DictWriter(out_str, fieldnames=headers)
        writer.writeheader()
        for r in rows:
            writer.writerow({h: r.get(h, "") for h in headers})
        return out_str.getvalue().encode("utf-8"), "text/csv"

    if out_fmt == "json":
        json_txt = json.dumps(rows, indent=2, ensure_ascii=False)
        return json_txt.encode("utf-8"), "application/json"

    if out_fmt == "xlsx":
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Data"
        ws.append(headers)
        # Bold styled header
        for cell in ws[1]:
            cell.font = openpyxl.styles.Font(bold=True, color="FFFFFF")
            cell.fill = openpyxl.styles.PatternFill("solid", fgColor="2563EB")

        for r in rows:
            row_vals = []
            for h in headers:
                val = r.get(h, "")
                if isinstance(val, str) and val.strip():
                    v_str = val.strip()
                    if re.match(r"^-?\d+$", v_str):
                        try: val = int(v_str)
                        except ValueError: pass
                    elif re.match(r"^-?\d+\.\d+$", v_str):
                        try: val = float(v_str)
                        except ValueError: pass
                row_vals.append(val)
            ws.append(row_vals)

        wb.save(out_buf)
        return out_buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

    if out_fmt == "xml":
        root = ET.Element("records")
        for r in rows:
            item = ET.SubElement(root, "record")
            for k, v in r.items():
                safe_key = re.sub(r"[^a-zA-Z0-9_]", "_", str(k))
                if not safe_key or safe_key[0].isdigit():
                    safe_key = f"col_{safe_key}"
                child = ET.SubElement(item, safe_key)
                child.text = str(v) if v is not None else ""
        xml_bytes = ET.tostring(root, encoding="utf-8", xml_declaration=True)
        return xml_bytes, "application/xml"

    raise ValueError(f"Unsupported data format conversion: {in_fmt} to {out_fmt}")


def compress_pdf_file(
    pdf_bytes: bytes,
    quality: int = 65,
) -> tuple[bytes, str, float]:
    """Compresses PDF streams, optimizes embedded images, and removes duplicate objects."""
    orig_len = len(pdf_bytes)
    if orig_len == 0:
        return b"", "application/pdf", 0.0

    try:
        reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
        if reader.is_encrypted:
            try:
                reader.decrypt("")
            except Exception:
                pass

        writer = pypdf.PdfWriter()

        for page in reader.pages:
            writer.add_page(page)

        for page in writer.pages:
            try:
                for img in page.images:
                    try:
                        img.replace(img.image, quality=max(20, min(95, quality)))
                    except Exception:
                        pass
            except Exception:
                pass

            try:
                page.compress_content_streams()
            except Exception:
                pass

        try:
            writer.compress_identical_objects(remove_identical_images=True, remove_identical_fonts=True)
        except Exception:
            pass

        out_buf = io.BytesIO()
        writer.write(out_buf)
        comp_bytes = out_buf.getvalue()

        if 0 < len(comp_bytes) < orig_len:
            saved_pct = round(max(0.0, (orig_len - len(comp_bytes)) / max(1, orig_len)) * 100.0, 1)
            return comp_bytes, "application/pdf", saved_pct
    except Exception as exc:
        print(f"PDF compression warning (fallback to original): {exc}")

    # Fallback to original bytes safely without crashing
    return pdf_bytes, "application/pdf", 0.0


# ---------------------------------------------------------------------------
# Archive & Universal Conversion Entry Points
# ---------------------------------------------------------------------------

def unpack_archive(file_bytes: bytes, in_ext: str) -> list[dict[str, Any]]:
    """Unpacks all files from a ZIP or TAR archive."""
    files: list[dict[str, Any]] = []
    e = in_ext.lower().lstrip(".").strip()
    if e == "zip":
        with zipfile.ZipFile(io.BytesIO(file_bytes), "r") as zf:
            for info in zf.infolist():
                if not info.is_dir():
                    files.append({"filename": info.filename, "data": zf.read(info.filename)})
    elif e in ("tar", "tar.gz", "tar.bz2", "tgz", "tbz2", "gz", "bz2"):
        mode = "r:*" if e != "tar" else "r:"
        try:
            with tarfile.open(fileobj=io.BytesIO(file_bytes), mode=mode) as tar:
                for member in tar.getmembers():
                    if member.isfile():
                        f = tar.extractfile(member)
                        if f:
                            files.append({"filename": member.name, "data": f.read()})
        except Exception:
            pass
    return files


def compress_archive(
    files: list[dict[str, Any]],
    archive_type: str = "zip",
) -> tuple[bytes, str]:
    """Creates a ZIP, TAR, TAR.GZ or TAR.BZ2 archive from list of files {filename: str, data: bytes}."""
    arch_fmt = archive_type.lower().lstrip(".").strip()
    out_buf = io.BytesIO()

    # Disambiguate duplicate filenames
    seen_names: set[str] = set()
    sanitized_files = []
    for f in files:
        fname = f.get("filename", "file.bin")
        base, ext = os.path.splitext(fname)
        unique_name = fname
        counter = 1
        while unique_name.lower() in seen_names:
            unique_name = f"{base} ({counter}){ext}"
            counter += 1
        seen_names.add(unique_name.lower())
        sanitized_files.append({"filename": unique_name, "data": f.get("data", b"")})

    if arch_fmt in ("tar.gz", "tgz", "gz"):
        with tarfile.open(fileobj=out_buf, mode="w:gz") as tar:
            for f in sanitized_files:
                fname = f.get("filename", "file.bin")
                fdata = f.get("data", b"")
                ti = tarfile.TarInfo(name=fname)
                ti.size = len(fdata)
                tar.addfile(ti, io.BytesIO(fdata))
        return out_buf.getvalue(), "application/gzip"

    if arch_fmt in ("tar.bz2", "tbz2", "bz2"):
        with tarfile.open(fileobj=out_buf, mode="w:bz2") as tar:
            for f in sanitized_files:
                fname = f.get("filename", "file.bin")
                fdata = f.get("data", b"")
                ti = tarfile.TarInfo(name=fname)
                ti.size = len(fdata)
                tar.addfile(ti, io.BytesIO(fdata))
        return out_buf.getvalue(), "application/x-bzip2"

    if arch_fmt in ("tar",):
        with tarfile.open(fileobj=out_buf, mode="w") as tar:
            for f in sanitized_files:
                fname = f.get("filename", "file.bin")
                fdata = f.get("data", b"")
                ti = tarfile.TarInfo(name=fname)
                ti.size = len(fdata)
                tar.addfile(ti, io.BytesIO(fdata))
        return out_buf.getvalue(), "application/x-tar"

    # Default to ZIP with Deflate compression
    with zipfile.ZipFile(out_buf, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for f in sanitized_files:
            fname = f.get("filename", "file.bin")
            fdata = f.get("data", b"")
            zf.writestr(fname, fdata)
    return out_buf.getvalue(), "application/zip"


def detect_file_type(filename: str, sample_bytes: bytes) -> str:
    """Detects broad category and extension of uploaded file."""
    f_lower = filename.lower()
    if f_lower.endswith(".tar.gz") or f_lower.endswith(".tgz"):
        return "tar.gz"
    if f_lower.endswith(".tar.bz2") or f_lower.endswith(".tbz2"):
        return "tar.bz2"

    ext = Path(filename).suffix.lower().lstrip(".")
    if not ext:
        # Check magic bytes
        if sample_bytes.startswith(b"\x89PNG"):
            return "png"
        if sample_bytes.startswith(b"\xff\xd8\xff"):
            return "jpg"
        if sample_bytes.startswith(b"RIFF") and b"WAVE" in sample_bytes[:16]:
            return "wav"
        if sample_bytes.startswith(b"RIFF") and b"WEBP" in sample_bytes[:16]:
            return "webp"
        if sample_bytes.startswith(b"ID3") or sample_bytes.startswith(b"\xff\xfb") or sample_bytes.startswith(b"\xff\xf3"):
            return "mp3"
        if sample_bytes.startswith(b"MThd"):
            return "midi"
        if sample_bytes.startswith(b"%PDF"):
            return "pdf"
        if sample_bytes.startswith(b"PK\x03\x04"):
            return "zip"
        if sample_bytes.startswith(b"\x1a\x45\xdf\xa3"):
            return "webm"
        if len(sample_bytes) >= 8 and sample_bytes[4:8] in (b"ftyp", b"moov"):
            return "mp4"
        if sample_bytes.startswith(b"GIF87a") or sample_bytes.startswith(b"GIF89a"):
            return "gif"
        if sample_bytes.startswith(b"BM"):
            return "bmp"
        if sample_bytes.startswith(b"II*\x00") or sample_bytes.startswith(b"MM\x00*"):
            return "tiff"
        if sample_bytes.startswith(b"\x00\x00\x01\x00"):
            return "ico"
        if sample_bytes.startswith(b"OggS"):
            return "ogg"
        if sample_bytes.startswith(b"fLaC"):
            return "flac"
        if sample_bytes.lstrip().startswith(b"<svg") or b"<svg" in sample_bytes[:128]:
            return "svg"
        if sample_bytes.lstrip().startswith(b"<!DOCTYPE html") or sample_bytes.lstrip().startswith(b"<html"):
            return "html"
        if sample_bytes.lstrip().startswith(b"<?xml"):
            return "xml"
    return ext


def get_file_domain(ext: str) -> str:
    e = ext.lower().lstrip(".").strip()
    if e in ("png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "tif", "ico", "svg", "avif", "heic", "heif", "jxl"):
        return "image"
    if e in ("mp3", "wav", "ogg", "flac", "aiff", "m4a", "aac", "wma", "opus"):
        return "audio"
    if e in ("mid", "midi"):
        return "midi"
    if e in ("mp4", "webm", "avi", "mov", "mkv", "flv", "wmv", "m4v", "3gp", "apng"):
        return "video"
    if e in ("pdf", "docx", "txt", "md", "html"):
        return "document"
    if e in ("csv", "xlsx", "json", "xml"):
        return "data"
    if e in ("zip", "tar", "gz", "bz2", "tar.gz", "tar.bz2", "tgz", "tbz2"):
        return "archive"
    return "file"


def explain_incompatible_conversion(in_ext: str, target_fmt: str, filename: str) -> str:
    src_dom = get_file_domain(in_ext)
    tgt_dom = get_file_domain(target_fmt)
    in_upper = in_ext.upper() if in_ext else "FILE"
    tgt_upper = target_fmt.upper()

    if src_dom == "video" and tgt_dom in ("data", "document"):
        return (
            f"Cannot convert video '{filename}' ({in_upper}) to {tgt_dom} ({tgt_upper}): "
            "A video recording consists of moving visual picture frames and soundtrack audio, not spreadsheet cells or text documents. "
            "What is possible with this video: convert to MP4, WebM, MKV, AVI, MOV, FLV, WMV, extract as an animated GIF, "
            "extract the audio soundtrack to MP3, WAV, OGG, FLAC, M4A, or transcribe soundtrack melody to MIDI!"
        )

    if src_dom == "image" and tgt_dom in ("audio", "midi"):
        return (
            f"Cannot convert image '{filename}' ({in_upper}) to audio ({tgt_upper}): "
            "A still image consists of pixel color coordinates and dimensions, not acoustic frequencies or musical sound waves. "
            "To convert audio or generate MIDI, please upload an audio file (.wav, .mp3, .ogg). "
            "What is possible with this image: convert to PNG, JPG, WEBP, GIF, BMP, TIFF, ICO, SVG, or embed into a printable PDF."
        )

    if src_dom == "image" and tgt_dom == "video":
        return (
            f"Cannot convert static image '{filename}' ({in_upper}) to video ({tgt_upper}): "
            "A single still picture has no motion frames, frame rate, or temporal video stream. "
            "What is possible with this image: convert to PNG, JPG, WEBP, animated GIF, BMP, TIFF, SVG, or embed into a PDF document."
        )

    if src_dom == "image" and tgt_dom == "data":
        return (
            f"Cannot convert image '{filename}' ({in_upper}) to spreadsheet/data ({tgt_upper}): "
            "Images contain raster pixel matrices, not rows and columns of structured tabular data. "
            "What is possible with this image: convert to PNG, JPG, WEBP, GIF, BMP, TIFF, SVG, or PDF."
        )

    if src_dom in ("audio", "midi") and tgt_dom == "image":
        return (
            f"Cannot convert audio '{filename}' ({in_upper}) to an image ({tgt_upper}): "
            "Audio files contain temporal sound vibrations over time, not visual picture pixels. "
            "What is possible with this audio: transcribe to MIDI (with Piano Roll visualizer!), convert between WAV, MP3, OGG, FLAC, AIFF, or compress into a ZIP archive."
        )

    if src_dom in ("audio", "midi") and tgt_dom == "video":
        return (
            f"Cannot convert audio '{filename}' ({in_upper}) directly to video ({tgt_upper}): "
            "Audio recordings lack visual video frames. "
            "What is possible with this audio: transcribe to MIDI, convert between WAV, MP3, OGG, FLAC, or archive into ZIP."
        )

    if src_dom in ("audio", "midi") and tgt_dom in ("document", "data"):
        return (
            f"Cannot convert audio '{filename}' ({in_upper}) to {tgt_dom} ({tgt_upper}): "
            "Acoustic waveforms cannot be formatted as spreadsheet cells or layout documents without speech recognition. "
            "What is possible with this audio: transcribe to MIDI musical notation, or convert between WAV, MP3, OGG, FLAC."
        )

    if src_dom == "data" and tgt_dom in ("audio", "midi", "video", "image"):
        return (
            f"Cannot convert spreadsheet/data '{filename}' ({in_upper}) to {tgt_dom} ({tgt_upper}): "
            "Tabular data files contain structured text records and numbers. "
            "What is possible: convert between CSV, Excel (XLSX), JSON, and XML."
        )

    if src_dom == "document" and tgt_dom in ("audio", "video", "image"):
        return (
            f"Cannot convert document '{filename}' ({in_upper}) to {tgt_dom} ({tgt_upper}). "
            "What is possible: extract text to TXT/Markdown, or convert TXT/Markdown to PDF, Word DOCX, and HTML."
        )

    return (
        f"Cannot convert '{filename}' ({in_upper}) to '{tgt_upper}': No matching conversion pipeline found. "
        "Please choose a compatible output format."
    )


def universal_convert(
    file_bytes: bytes,
    filename: str,
    target_format: str,
    options: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Universal dispatcher that handles any conversion route:
    - Video transcoding & animated GIF creation
    - Animated GIF to MP4 / WebM video
    - Video to Audio soundtrack extraction
    - Audio to MIDI (with full note analysis)
    - MIDI to Audio synthesis
    - Audio transcoding (MP3/WAV/OGG/FLAC/AIFF/M4A/AAC/WMA/Opus)
    - Image conversion & vectorization (SVG <-> Raster)
    - Document (PDF, Word DOCX, Markdown, HTML, TXT)
    - Data tables (CSV, JSON, XML, XLSX)
    - Archive creation & repacking (ZIP, TAR, TAR.GZ, TAR.BZ2)
    """
    opts = options or {}
    in_ext = detect_file_type(filename, file_bytes[:64])
    stem = Path(filename).stem or "converted"
    f_lower = filename.lower()
    if f_lower.endswith(".tar.gz") or f_lower.endswith(".tar.bz2"):
        stem = Path(Path(filename).stem).stem or "converted"

    target_fmt = target_format.lower().lstrip(".").strip()

    orig_size = len(file_bytes)
    result_bytes = b""
    mime_type = "application/octet-stream"
    extra: dict[str, Any] = {}

    # 1. SPECIAL CASE: Audio / Video -> MIDI
    if target_fmt in ("mid", "midi"):
        bpm = int(opts.get("bpm", 120))
        sensitivity = float(opts.get("sensitivity", 0.5))
        mode = str(opts.get("mode", "melody"))
        min_dur = int(opts.get("min_note_dur_ms", 40))
        midi_res = audio_to_midi(
            file_bytes,
            bpm=bpm,
            sensitivity=sensitivity,
            min_note_dur_ms=min_dur,
            mode=mode,
        )
        result_bytes = base64.b64decode(midi_res["midi_base64"])
        mime_type = "audio/midi"
        extra = {
            "is_midi": True,
            "notes": midi_res["notes"],
            "stats": midi_res["stats"],
            "midi_base64": midi_res["midi_base64"],
        }

    # 2. SPECIAL CASE: MIDI -> Audio (WAV/MP3/FLAC/OGG/AIFF)
    elif in_ext in ("mid", "midi") and target_fmt in ("wav", "mp3", "flac", "ogg", "aiff"):
        sound_type = str(opts.get("sound_type", "piano"))
        res = midi_to_audio(file_bytes, sound_type=sound_type, out_format=target_fmt)
        result_bytes = base64.b64decode(res["audio_base64"])
        mime_type = f"audio/{target_fmt}"
        extra = {"audio_preview": True, "note_count": res["note_count"]}

    # 3. Video -> Video / GIF / Audio Soundtrack
    elif in_ext in ("mp4", "webm", "mkv", "avi", "mov", "flv", "wmv", "m4v", "3gp") and target_fmt in (
        "mp4", "webm", "mkv", "avi", "mov", "flv", "wmv", "gif", "mp3", "wav", "ogg", "flac", "m4a", "aac", "mid", "midi", "aiff", "wma", "opus"
    ):
        result_bytes, mime_type = convert_video_file(file_bytes, target_fmt, opts)

    # 4. Animated GIF -> Video
    elif in_ext == "gif" and target_fmt in ("mp4", "webm", "mkv", "avi", "mov"):
        result_bytes, mime_type = convert_video_file(file_bytes, target_fmt, opts)

    # 5. Audio -> Audio
    elif in_ext in ("mp3", "wav", "ogg", "flac", "aiff", "m4a", "aac", "wma", "opus") and target_fmt in (
        "mp3", "wav", "ogg", "flac", "aiff", "m4a", "aac", "opus", "wma"
    ):
        bitrate = int(opts.get("bitrate_kbps", 192))
        sr = int(opts.get("sample_rate", 0)) or None
        mono = bool(opts.get("mono", False))
        result_bytes, mime_type = convert_audio_file(file_bytes, target_fmt, bitrate_kbps=bitrate, sample_rate=sr, mono=mono)

    # 6. SVG -> Image / PDF / SVG
    elif in_ext == "svg" and target_fmt in ("png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "ico", "pdf", "svg", "avif", "jxl"):
        if target_fmt == "svg":
            result_bytes = file_bytes
            mime_type = "image/svg+xml"
        else:
            raster_png = _svg_to_raster(file_bytes)
            if target_fmt == "png":
                result_bytes = raster_png
                mime_type = "image/png"
            else:
                quality = int(opts.get("quality", 85))
                resize_pct = int(opts.get("resize_pct", 100))
                result_bytes, mime_type = convert_image_file(raster_png, target_fmt, quality=quality, resize_pct=resize_pct)

    # 7. Image -> Image / SVG / PDF
    elif in_ext in ("png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "tif", "ico", "avif", "heic", "heif", "jxl") and target_fmt in (
        "png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "ico", "svg", "pdf", "avif", "jxl"
    ):
        quality = int(opts.get("quality", 85))
        resize_pct = int(opts.get("resize_pct", 100))
        result_bytes, mime_type = convert_image_file(file_bytes, target_fmt, quality=quality, resize_pct=resize_pct)

    # 8. Data Table -> Data Table (CSV, JSON, XLSX, XML)
    elif in_ext in ("csv", "json", "xlsx", "xml") and target_fmt in ("csv", "json", "xlsx", "xml"):
        result_bytes, mime_type = convert_data_file(file_bytes, in_ext, target_fmt)

    # 9. Documents (PDF, DOCX, TXT, MD, HTML)
    elif in_ext in ("pdf", "docx", "txt", "md", "html") and target_fmt in ("pdf", "docx", "txt", "md", "html"):
        if in_ext == target_fmt:
            result_bytes = file_bytes
            mime_map = {
                "pdf": "application/pdf",
                "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                "txt": "text/plain",
                "md": "text/markdown",
                "html": "text/html",
            }
            mime_type = mime_map.get(target_fmt, "application/octet-stream")
        elif in_ext == "pdf":
            txt = _extract_text_from_pdf(file_bytes)
            if target_fmt in ("txt", "md"):
                result_bytes = txt.encode("utf-8")
                mime_type = "text/plain" if target_fmt == "txt" else "text/markdown"
            elif target_fmt == "docx":
                result_bytes = _text_to_docx(txt)
                mime_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            elif target_fmt == "html":
                html_code = (
                    f"<!DOCTYPE html><html><head><meta charset='utf-8'><title>{html.escape(stem)}</title>"
                    f"<style>body{{font-family:sans-serif;max-width:800px;margin:2rem auto;line-height:1.6;padding:1rem;}}</style>"
                    f"</head><body><pre style='white-space:pre-wrap;'>{html.escape(txt)}</pre></body></html>"
                )
                result_bytes = html_code.encode("utf-8")
                mime_type = "text/html"
        elif in_ext == "docx":
            txt = _extract_text_from_docx(file_bytes)
            if target_fmt in ("txt", "md"):
                result_bytes = txt.encode("utf-8")
                mime_type = "text/plain" if target_fmt == "txt" else "text/markdown"
            elif target_fmt == "pdf":
                result_bytes = _text_to_pdf(txt, title=stem)
                mime_type = "application/pdf"
            elif target_fmt == "html":
                html_code = (
                    f"<!DOCTYPE html><html><head><meta charset='utf-8'><title>{html.escape(stem)}</title>"
                    f"<style>body{{font-family:sans-serif;max-width:800px;margin:2rem auto;line-height:1.6;padding:1rem;}}</style>"
                    f"</head><body><pre style='white-space:pre-wrap;'>{html.escape(txt)}</pre></body></html>"
                )
                result_bytes = html_code.encode("utf-8")
                mime_type = "text/html"
        elif in_ext in ("txt", "md"):
            txt = file_bytes.decode("utf-8", errors="replace")
            if target_fmt == "docx":
                result_bytes = _text_to_docx(txt)
                mime_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            elif target_fmt == "pdf":
                result_bytes = _text_to_pdf(txt, title=stem)
                mime_type = "application/pdf"
            elif target_fmt == "html":
                html_code = (
                    f"<!DOCTYPE html><html><head><meta charset='utf-8'><title>{html.escape(stem)}</title>"
                    f"<style>body{{font-family:sans-serif;max-width:800px;margin:2rem auto;line-height:1.6;padding:1rem;}}</style>"
                    f"</head><body><pre style='white-space:pre-wrap;'>{html.escape(txt)}</pre></body></html>"
                )
                result_bytes = html_code.encode("utf-8")
                mime_type = "text/html"
            elif target_fmt in ("txt", "md"):
                result_bytes = file_bytes
                mime_type = "text/plain" if target_fmt == "txt" else "text/markdown"
        elif in_ext == "html":
            if target_fmt == "pdf":
                result_bytes = _html_to_pdf(file_bytes, title=stem)
                mime_type = "application/pdf"
            else:
                ext_parser = HTMLTextExtractor()
                ext_parser.feed(file_bytes.decode("utf-8", errors="replace"))
                clean_txt = ext_parser.get_text()
                if target_fmt == "docx":
                    result_bytes = _text_to_docx(clean_txt)
                    mime_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                elif target_fmt in ("txt", "md"):
                    result_bytes = clean_txt.encode("utf-8")
                    mime_type = "text/plain" if target_fmt == "txt" else "text/markdown"

    # 10. Archive Conversion & Creation (ZIP, TAR, TAR.GZ, TAR.BZ2)
    elif target_fmt in ("zip", "tar.gz", "tar.bz2", "tar", "tgz", "tbz2"):
        if in_ext in ("zip", "tar", "tar.gz", "tar.bz2", "tgz", "tbz2", "gz", "bz2"):
            unpacked_files = unpack_archive(file_bytes, in_ext)
            if not unpacked_files:
                unpacked_files = [{"filename": filename, "data": file_bytes}]
            result_bytes, mime_type = compress_archive(unpacked_files, target_fmt)
        else:
            result_bytes, mime_type = compress_archive([{"filename": filename, "data": file_bytes}], target_fmt)

    # 11. Same format conversion fallback for any file
    elif in_ext == target_fmt:
        result_bytes = file_bytes
        mime_type = mimetypes.guess_type(filename)[0] or "application/octet-stream"

    else:
        # Incompatible or unsupported route: return detailed explanation
        raise ValueError(explain_incompatible_conversion(in_ext, target_fmt, filename))

    out_len = len(result_bytes)
    out_name = f"{stem}.{target_fmt}"

    return {
        "filename": out_name,
        "mime_type": mime_type,
        "original_size": orig_size,
        "output_size": out_len,
        "saved_pct": round(max(0.0, (orig_size - out_len) / max(1, orig_size)) * 100.0, 1),
        "base64_data": base64.b64encode(result_bytes).decode("ascii"),
        **extra,
    }


def universal_compress(
    file_bytes: bytes,
    filename: str,
    options: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Universal compression endpoint for video, audio, images, PDFs, and archives."""
    opts = options or {}
    in_ext = detect_file_type(filename, file_bytes[:64]) or "bin"
    stem = Path(filename).stem or "compressed"
    orig_size = len(file_bytes)

    # Custom Target Size reduction percentage (e.g. 50% smaller)
    reduction = int(opts.get("target_reduction_pct", 0))

    if in_ext in ("mp4", "webm", "mkv", "avi", "mov", "flv", "wmv", "m4v"):
        quality_preset = str(opts.get("quality_preset", "balanced"))
        comp_bytes, mime, saved_pct = compress_video_file(
            file_bytes,
            target_reduction_pct=reduction,
            quality_preset=quality_preset,
            target_format=in_ext,
        )
        out_name = f"{stem}_compressed.{in_ext}"
    elif in_ext in ("png", "jpg", "jpeg", "webp", "bmp", "tiff", "gif"):
        quality = int(opts.get("quality", 75))
        max_dim = int(opts.get("max_dimension", 1920))

        if reduction > 0:
            if reduction >= 80:
                quality = min(quality, 28)
                max_dim = min(max_dim, 960)
            elif reduction >= 65:
                quality = min(quality, 45)
                max_dim = min(max_dim, 1280)
            elif reduction >= 50:
                quality = min(quality, 65)
                max_dim = min(max_dim, 1600)
            elif reduction >= 35:
                quality = min(quality, 75)
                max_dim = min(max_dim, 1920)
            else:
                quality = min(quality, 88)

        # Retain original image format - Compressor preserves file type!
        comp_bytes, mime, saved_pct = compress_image_file(file_bytes, quality=quality, max_dimension=max_dim, target_format=in_ext)
        out_name = f"{stem}_compressed.{in_ext}"
    elif in_ext in ("mp3", "wav", "ogg", "flac", "aiff", "m4a", "aac", "wma", "opus"):
        quality_preset = str(opts.get("quality_preset", "balanced"))
        if reduction >= 70:
            quality_preset = "ultra"
        elif reduction <= 30 and reduction > 0:
            quality_preset = "high"

        # Retain original audio format if supported
        comp_bytes, mime, saved_pct = compress_audio_file(file_bytes, quality=quality_preset, target_format=in_ext)
        out_name = f"{stem}_compressed.{in_ext}"
    elif in_ext == "pdf":
        quality = int(opts.get("quality", 65))
        if reduction > 0:
            quality = max(20, 100 - reduction)
        comp_bytes, mime, saved_pct = compress_pdf_file(file_bytes, quality=quality)
        out_name = f"{stem}_compressed.pdf"
    else:
        # Compress any general file into a maximum-compression ZIP
        comp_bytes, mime = compress_archive([{"filename": filename, "data": file_bytes}], "zip")
        saved_pct = round(max(0.0, (orig_size - len(comp_bytes)) / max(1, orig_size)) * 100.0, 1)
        out_name = f"{stem}.zip"

    return {
        "filename": out_name,
        "mime_type": mime,
        "original_size": orig_size,
        "output_size": len(comp_bytes),
        "saved_pct": saved_pct,
        "base64_data": base64.b64encode(comp_bytes).decode("ascii"),
    }
