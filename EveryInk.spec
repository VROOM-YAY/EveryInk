# -*- mode: python ; coding: utf-8 -*-
# Optional: build a self-contained EveryInk.exe folder with "build_exe.bat".
a = Analysis(
    ['src/everyink/__main__.py'],
    pathex=['src'],
    binaries=[],
    datas=[
        ('src/everyink/ui', 'everyink/ui'),
        ('src/everyink/engines/ocr_helper.ps1', 'everyink/engines'),
    ],
    hiddenimports=[
        'everyink.engines.bg_remover', 'everyink.engines.subject_detect', 'everyink.engines.converter',
        'everyink.engines.ocr_engine', 'everyink.engines.pixelart_engine',
        'everyink.engines.spritesheet_engine', 'everyink.engines.video_frames_engine',
        'scipy.ndimage', 'scipy.signal', 'soundfile', 'mido', 'pypdf', 'docx', 'openpyxl', 'imageio_ffmpeg',
        'multipart', 'python_multipart',
        # Tool kit engine and its optional format plugins (HEIC, JPEG XL, PDF pages, QR codes)
        'everyink.engines.kit_engine', 'pillow_heif', 'pillow_jxl', 'pypdfium2', 'segno',
    ],
    hookspath=[],
    runtime_hooks=[],
    excludes=['onnxruntime', 'torch', 'ctranslate2', 'fastapi', 'pydantic', 'sympy', 'pptx'],
    noarchive=False,
)
pyz = PYZ(a.pure)
exe = EXE(
    pyz, a.scripts, [],
    exclude_binaries=True,
    name='EveryInk',
    icon='src/everyink/ui/icon.ico',
    console=False,
    upx=False,
)
coll = COLLECT(exe, a.binaries, a.datas, strip=False, upx=False, name='EveryInk')
