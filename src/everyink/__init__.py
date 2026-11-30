"""EveryInk — Remove Background and Convert & Compress Files as one small desktop app.

No account, no login, no AI models, no internet. One black-and-white theme.
"""

from __future__ import annotations

import base64
import ctypes
import json
import os
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path
from typing import Any

__version__ = "1.2.0"

APP_NAME = "EveryInk"
PACKAGE_DIR = Path(__file__).resolve().parent
UI_DIR = PACKAGE_DIR / "ui"
ICON_PNG = UI_DIR / "icon.png"
ICON_ICO = UI_DIR / "icon.ico"


def _data_dir() -> Path:
    """Per-user folder for window size and the list of recently saved files."""
    if sys.platform == "darwin":
        base = str(Path.home() / "Library" / "Application Support")
    else:
        base = os.environ.get("LOCALAPPDATA") or os.environ.get("XDG_DATA_HOME") or str(Path.home() / ".local" / "share")
    path = Path(base) / APP_NAME
    try:
        path.mkdir(parents=True, exist_ok=True)
    except Exception:
        path = PACKAGE_DIR.parent.parent / ".everyink_data"
        path.mkdir(parents=True, exist_ok=True)
    return path


DATA_DIR = _data_dir()
SETTINGS_FILE = DATA_DIR / "settings.json"


def load_settings() -> dict[str, Any]:
    try:
        data = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def save_settings(values: dict[str, Any]) -> None:
    try:
        merged = {**load_settings(), **values}
        SETTINGS_FILE.write_text(json.dumps(merged, indent=2), encoding="utf-8")
    except Exception:
        pass


# The start-up window (launcher/Splash.cs) waits for this file and closes when it appears.
# Taken out of the environment right away so nothing EveryInk starts later inherits it.
_SPLASH_SIGNAL = {"path": os.environ.pop("EVERYINK_SPLASH", "")}


def signal_splash(state: str) -> None:
    """Tell the start-up window EveryInk is on screen ('ready') or failed ('error'). Only the first call counts."""
    path, _SPLASH_SIGNAL["path"] = _SPLASH_SIGNAL["path"], ""
    if path:
        try:
            Path(path).write_text(state, encoding="utf-8")
        except Exception:
            pass


def _hide_child_consoles() -> None:
    """No black console windows: every program EveryInk starts (ffmpeg, the OCR helper in
    PowerShell, ...) runs hidden. Windowed programs such as Explorer are not affected."""
    if sys.platform != "win32" or getattr(subprocess.Popen, "_everyink_hidden", False):
        return
    no_window = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
    original_init = subprocess.Popen.__init__

    def _init(self, *args, **kwargs):  # type: ignore[no-untyped-def]
        flags = kwargs.get("creationflags", 0) or 0
        if not flags & 0x00000010:  # leave CREATE_NEW_CONSOLE alone if someone really asks for one
            kwargs["creationflags"] = flags | no_window
        original_init(self, *args, **kwargs)

    subprocess.Popen.__init__ = _init  # type: ignore[method-assign]
    subprocess.Popen._everyink_hidden = True  # type: ignore[attr-defined]


_hide_child_consoles()


# ---------------------------------------------------------------------------
# Fullscreen (Settings, Alt+Enter, F11). Remembered for the next start.
# ---------------------------------------------------------------------------
_fs_state = {"on": False}
_fs_lock = threading.Lock()


def _native(win: Any) -> Any:
    try:
        from webview.platforms.winforms import BrowserView

        return BrowserView.instances.get(win.uid)
    except Exception:
        return None


def is_maximized(win: Any) -> bool:
    inst = _native(win)
    try:
        return inst is not None and "Maximized" in str(getattr(inst, "WindowState", ""))
    except Exception:
        return False


def _work_area() -> tuple[int, int] | None:
    """Size of the primary screen's work area, in the same scaled units as the window size."""
    if sys.platform != "win32":
        return None
    try:

        class _Rect(ctypes.Structure):
            _fields_ = [("l", ctypes.c_long), ("t", ctypes.c_long), ("r", ctypes.c_long), ("b", ctypes.c_long)]

        user32 = ctypes.windll.user32
        r = _Rect()
        if not user32.SystemParametersInfoW(0x0030, 0, ctypes.byref(r), 0):  # SPI_GETWORKAREA
            return None
        w, h = r.r - r.l, r.b - r.t
        # A DPI-aware process gets real pixels; the window size is in scaled units.
        aware = user32.GetAwarenessFromDpiAwarenessContext(user32.GetThreadDpiAwarenessContext())
        if aware:
            scale = user32.GetDpiForSystem() / 96.0
            w, h = int(w / scale), int(h / scale)
        return w, h
    except Exception:
        return None


def is_fullscreen(win: Any) -> bool:
    inst = _native(win)
    if inst is not None and hasattr(inst, "is_fullscreen"):
        try:
            return bool(inst.is_fullscreen)
        except Exception:
            pass
    return _fs_state["on"]


def set_fullscreen(win: Any, on: bool) -> bool:
    """Switch the window in or out of fullscreen and remember it for the next start."""
    with _fs_lock:
        on = bool(on)
        if is_fullscreen(win) != on:
            win.toggle_fullscreen()
            _fs_state["on"] = on
            # winforms flips is_fullscreen on the UI thread; give it a moment
            for _ in range(20):
                if is_fullscreen(win) == on:
                    break
                time.sleep(0.025)
        save_settings({"fullscreen": on})
        return on


def _window():
    import webview

    return webview.windows[0] if webview.windows else None


class EveryInkAPI:
    """Native desktop bridge exposed to the window as ``window.pywebview.api``."""

    def save_file(self, data: str, default_filename: str = "file", is_base64: bool = True) -> dict[str, Any]:
        """Native Save dialog. Returns {'saved': True, 'path', 'filename', 'size'} only when saved."""
        try:
            import webview

            win = _window()
            if win is None:
                return {"saved": False, "error": "No window available"}
            ext = os.path.splitext(default_filename)[1]
            if ext:
                file_types = (f"{ext.lstrip('.').upper()} file (*{ext})", "All files (*.*)")
            else:
                file_types = ("All files (*.*)",)
            result = win.create_file_dialog(
                webview.FileDialog.SAVE,
                directory=str(load_settings().get("last_save_dir") or ""),
                save_filename=default_filename,
                file_types=file_types,
            )
            if not result:
                return {"saved": False, "cancelled": True}
            save_path = result[0] if isinstance(result, (list, tuple)) else str(result)
            if not save_path:
                return {"saved": False, "cancelled": True}

            # Windows can hand back "name." (trailing dot/space) which would become "name..ext"
            folder, base = os.path.split(save_path)
            base = base.rstrip(". ") or "file"
            save_path = os.path.join(folder, base)
            if ext and not save_path.lower().endswith(ext.lower()):
                save_path = save_path.rstrip(". ") + ext

            if is_base64:
                header, _, payload = data.partition(",")
                raw = base64.b64decode(payload if payload else header)
            else:
                raw = data.encode("utf-8")
            Path(save_path).write_bytes(raw)
            save_settings({"last_save_dir": folder})
            return {"saved": True, "path": str(save_path), "filename": os.path.basename(save_path), "size": len(raw)}
        except Exception as exc:
            return {"saved": False, "error": str(exc)}

    def pick_files(self) -> dict[str, Any]:
        """Native Open dialog (multiple files). Files are then read straight from disk."""
        try:
            import webview

            win = _window()
            if win is None:
                return {"files": []}
            result = win.create_file_dialog(webview.FileDialog.OPEN, allow_multiple=True)
            files = []
            for path_str in result or []:
                if os.path.isfile(path_str):
                    files.append({"path": path_str, "name": os.path.basename(path_str), "size": os.path.getsize(path_str)})
            return {"files": files}
        except Exception as exc:
            return {"files": [], "error": str(exc)}

    def open_path(self, target_path: str) -> dict[str, Any]:
        """Open a saved file with its default app."""
        try:
            if not target_path or not os.path.exists(target_path):
                return {"success": False, "error": "That file is no longer there."}
            if sys.platform == "win32":
                os.startfile(os.path.abspath(target_path))  # noqa: S606
            elif sys.platform == "darwin":
                subprocess.Popen(["open", target_path])
            else:
                subprocess.Popen(["xdg-open", target_path])
            return {"success": True}
        except Exception as exc:
            return {"success": False, "error": str(exc)}

    def show_in_folder(self, target_path: str) -> dict[str, Any]:
        """Open the folder that holds a saved file and select the file."""
        try:
            if not target_path or not os.path.exists(target_path):
                return {"success": False, "error": "That file is no longer there."}
            target = os.path.abspath(target_path)
            if sys.platform == "win32":
                subprocess.Popen(["explorer", "/select,", target])
            elif sys.platform == "darwin":
                subprocess.Popen(["open", "-R", target])
            else:
                subprocess.Popen(["xdg-open", os.path.dirname(target)])
            return {"success": True}
        except Exception as exc:
            return {"success": False, "error": str(exc)}

    def path_exists(self, target_path: str) -> bool:
        return bool(target_path) and os.path.exists(target_path)

    # ---- app settings ----
    def get_app_settings(self) -> dict[str, Any]:
        win = _window()
        on = is_fullscreen(win) if win is not None else bool(load_settings().get("fullscreen"))
        return {"fullscreen": on}

    def set_fullscreen(self, on: bool) -> dict[str, Any]:
        win = _window()
        if win is None:
            return {"error": "No window available"}
        try:
            return {"fullscreen": set_fullscreen(win, bool(on))}
        except Exception as exc:
            return {"error": str(exc)}

    def toggle_fullscreen(self) -> dict[str, Any]:
        win = _window()
        if win is None:
            return {"error": "No window available"}
        try:
            return {"fullscreen": set_fullscreen(win, not is_fullscreen(win))}
        except Exception as exc:
            return {"error": str(exc)}

    def close_app(self) -> dict[str, Any]:
        """Close button shown in fullscreen (there is no title bar then)."""
        win = _window()
        if win is not None:
            threading.Thread(target=win.destroy, daemon=True).start()
        return {"closing": True}


def _set_windows_app_id() -> None:
    """Own taskbar identity, so EveryInk shows its own icon and groups separately."""
    if sys.platform == "win32":
        try:
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("EveryInk.DesktopApp.1")
        except Exception:
            pass


def _set_mac_app_identity() -> None:
    """EveryInk.app starts its own Python, so macOS would show "python3.11" in the menu bar
    and a generic Dock icon. Give both EveryInk's name and icon before the window opens."""
    if sys.platform != "darwin":
        return
    try:
        from AppKit import NSApplication, NSImage  # type: ignore[import-not-found]
        from Foundation import NSBundle  # type: ignore[import-not-found]

        info = NSBundle.mainBundle().infoDictionary()
        if info is not None:
            info["CFBundleName"] = APP_NAME
        image = NSImage.alloc().initWithContentsOfFile_(str(ICON_PNG))
        if image is not None:
            NSApplication.sharedApplication().setApplicationIconImage_(image)
    except Exception:
        pass


def _pick_free_port(host: str) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((host, 0))
        return int(s.getsockname()[1])


def _is_up(host: str, port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://{host}:{port}/api/health", timeout=0.6) as resp:
            return resp.status == 200
    except Exception:
        return False


def _wait_for_engine(host: str, port: int, timeout: float = 60.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if _is_up(host, port):
            return True
        time.sleep(0.08)
    return False


def _open_in_app_window(url: str) -> bool:
    """Fallback when the native WebView is missing: a chromeless Edge/Chrome app window."""
    candidates = [
        shutil.which("msedge"),
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        shutil.which("chrome"),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    for exe in candidates:
        if exe and os.path.isfile(exe):
            try:
                subprocess.Popen([exe, f"--app={url}", f"--user-data-dir={DATA_DIR / 'app-window'}"])
                return True
            except Exception:
                continue
    try:
        import webbrowser

        return bool(webbrowser.open(url))
    except Exception:
        return False


# ---------------------------------------------------------------------------
# WebView2 Runtime: EveryInk's window is drawn by it. Windows 11 has it built in; some
# Windows 10 PCs do not. Without it the window library quietly falls back to the old
# Internet Explorer engine, which cannot show EveryInk, so check first and say so.
# ---------------------------------------------------------------------------
WEBVIEW2_DOWNLOAD_URL = "https://developer.microsoft.com/microsoft-edge/webview2/"
FROM_SETUP_ENV = "EVERYINK_FROM_SETUP"  # set by the installer when it opens EveryInk at the end
_WEBVIEW2_MIN = (86, 0, 622, 0)  # oldest build the window library accepts
_WEBVIEW2_CLIENTS = (
    "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}",  # Evergreen runtime (the one the download page installs)
    "{2CD8A007-E189-409D-A2C8-9AF4EF3C72AA}",  # Edge beta
    "{0D50BFEC-CD6A-4F9A-964C-C7416E3ACB10}",  # Edge dev
    "{65C35B14-6C1D-4122-AC46-7148CC9D6497}",  # Edge canary
)


def webview2_version() -> str | None:
    """The installed WebView2 Runtime version, or None when this PC has none that EveryInk can use."""
    if sys.platform != "win32":
        return None
    if os.environ.get("EVERYINK_FAKE_NO_WEBVIEW2") == "1":  # for trying out the message below
        return None
    import winreg

    def parse(text: str) -> tuple[int, ...]:
        try:
            return tuple(int(part) for part in text.strip().split("."))
        except ValueError:
            return ()

    best: tuple[int, ...] = ()
    # Installed for everyone (64-bit and 32-bit registry views) or just for this user
    views = (
        (winreg.HKEY_LOCAL_MACHINE, winreg.KEY_WOW64_32KEY),
        (winreg.HKEY_LOCAL_MACHINE, winreg.KEY_WOW64_64KEY),
        (winreg.HKEY_CURRENT_USER, 0),
    )
    for client in _WEBVIEW2_CLIENTS:
        for root, view in views:
            try:
                with winreg.OpenKey(root, rf"SOFTWARE\Microsoft\EdgeUpdate\Clients\{client}", 0, winreg.KEY_READ | view) as key:
                    value, _ = winreg.QueryValueEx(key, "pv")
            except OSError:
                continue
            best = max(best, parse(str(value)))
    return ".".join(map(str, best)) if best >= _WEBVIEW2_MIN else None


def _ask_for_webview2() -> None:
    """Say WebView2 is missing and offer Microsoft's download page (same prompt as FloraLeaf)."""
    signal_splash("error")  # close the start-up window so the message is seen
    print("The Microsoft Edge WebView2 Runtime is not installed.")
    if os.environ.get(FROM_SETUP_ENV) == "1":
        return  # opened by the installer's "open when done": the prompt shows when the user opens EveryInk
    text = (
        "EveryInk needs the Microsoft Edge WebView2 Runtime, which is part of Windows 11 "
        "and most Windows 10 PCs, but is missing here.\n\n"
        "Open the download page now?"
    )
    if _ask_yes_no(text):
        _open_url(WEBVIEW2_DOWNLOAD_URL)


# ---------------------------------------------------------------------------
# WebKitGTK: on Linux the window is drawn by it (through the system's PyGObject). The .deb
# and .rpm depend on it, but it can still be missing, so check first and say so: the Linux
# variant of the WebView2 prompt. macOS always has WKWebView and needs no check.
# ---------------------------------------------------------------------------
WEBKITGTK_DOWNLOAD_URL = "https://webkitgtk.org/"


def webkitgtk_available() -> bool:
    """True when GTK 3 and WebKitGTK (4.1 or 4.0) can be loaded through PyGObject."""
    if sys.platform != "linux":
        return False
    if os.environ.get("EVERYINK_FAKE_NO_WEBKITGTK") == "1":  # for trying out the message below
        return False
    try:
        import gi

        gi.require_version("Gtk", "3.0")
        for version in ("4.1", "4.0"):
            try:
                gi.require_version("WebKit2", version)
                break
            except ValueError:
                continue
        else:
            return False
        from gi.repository import Gtk, WebKit2  # noqa: F401

        return True
    except Exception:
        return False


def _linux_install_hint() -> str:
    """The command that installs WebKitGTK on this distro family, or "" when unknown."""
    try:
        info = Path("/etc/os-release").read_text(encoding="utf-8")
    except Exception:
        return ""
    ids = " ".join(
        line.split("=", 1)[1].strip().strip('"') for line in info.splitlines() if line.startswith(("ID=", "ID_LIKE="))
    ).split()
    if {"debian", "ubuntu"} & set(ids):
        return "sudo apt install gir1.2-webkit2-4.1 python3-gi"
    if {"fedora", "rhel", "centos"} & set(ids):
        return "sudo dnf install webkit2gtk4.1 python3-gobject"
    if "arch" in ids:
        return "sudo pacman -S webkit2gtk-4.1 python-gobject"
    if {"suse", "opensuse"} & set(ids):
        return "sudo zypper install typelib-1_0-WebKit2-4_1 python3-gobject"
    return ""


def _ask_for_webkitgtk() -> None:
    """Say WebKitGTK is missing and offer its download page (the Linux variant of the WebView2 prompt)."""
    print("WebKitGTK (with its PyGObject bindings) is not installed.")
    text = "EveryInk needs WebKitGTK, which is part of most Linux desktops, but is missing here."
    hint = _linux_install_hint()
    if hint:
        text += f"\n\nYou can also install it with:\n{hint}"
    text += "\n\nOpen the download page now?"
    if _ask_yes_no(text):
        _open_url(WEBKITGTK_DOWNLOAD_URL)


# ---------------------------------------------------------------------------
# Small native message boxes for every system (no window library needed).
# ---------------------------------------------------------------------------
def _ask_yes_no(text: str) -> bool:
    """A Yes/No warning box. False when no box could be shown."""
    if sys.platform == "win32":
        try:
            return ctypes.windll.user32.MessageBoxW(None, text, APP_NAME, 0x04 | 0x30 | 0x10000) == 6  # Yes/No, warning, foreground
        except Exception:
            return False
    if sys.platform == "darwin":
        script = (
            f"display alert {json.dumps(APP_NAME)} message {json.dumps(text)} as warning "
            'buttons {"No", "Yes"} default button "Yes"'
        )
        try:
            out = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=600)
            return "Yes" in out.stdout
        except Exception:
            return False
    for cmd in (
        ["zenity", "--question", f"--title={APP_NAME}", "--icon-name=dialog-warning", "--width=420", f"--text={text}"],
        ["kdialog", "--title", APP_NAME, "--warningyesno", text],
    ):
        if shutil.which(cmd[0]):
            try:
                return subprocess.run(cmd, timeout=600).returncode == 0
            except Exception:
                continue
    print(text)
    return False


def _alert(text: str) -> None:
    """An error box with an OK button."""
    if sys.platform == "win32":
        try:
            ctypes.windll.user32.MessageBoxW(None, text, APP_NAME, 0x10)
        except Exception:
            pass
        return
    if sys.platform == "darwin":
        script = f"display alert {json.dumps(APP_NAME)} message {json.dumps(text)} as critical"
        cmds = [["osascript", "-e", script]]
    else:
        cmds = [
            ["zenity", "--error", f"--title={APP_NAME}", "--width=420", f"--text={text}"],
            ["kdialog", "--title", APP_NAME, "--error", text],
        ]
    for cmd in cmds:
        if shutil.which(cmd[0]):
            try:
                subprocess.run(cmd, timeout=600)
                return
            except Exception:
                continue


def _open_url(url: str) -> None:
    try:
        if sys.platform == "win32":
            os.startfile(url)  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", url])
        else:
            subprocess.Popen(["xdg-open", url])
    except Exception:
        try:
            import webbrowser

            webbrowser.open(url)
        except Exception:
            pass


def _fix_stdio() -> None:
    """With no console (pythonw / packaged exe) stdout is None and any print would crash."""
    for name in ("stdout", "stderr"):
        if getattr(sys, name) is None:
            try:
                setattr(sys, name, open(DATA_DIR / "everyink.log", "a", encoding="utf-8", buffering=1))
            except Exception:
                setattr(sys, name, open(os.devnull, "w"))


def _show_crash(exc: BaseException) -> None:
    """pythonw has no console, so a start-up error would otherwise vanish without a trace."""
    import traceback

    text = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))
    log = DATA_DIR / "error.log"
    try:
        log.write_text(text, encoding="utf-8")
    except Exception:
        pass
    try:
        sys.stderr.write(text)
    except Exception:
        pass
    signal_splash("error")  # close the start-up window so the message below is seen
    tip = "\n\nTip: run run.bat to repair the app." if sys.platform == "win32" else ""
    _alert(f"EveryInk could not start.\n\n{exc}\n\nDetails were saved to:\n{log}{tip}")


def main() -> None:
    _fix_stdio()
    try:
        _run_app()
    except SystemExit:
        raise
    except BaseException as exc:  # noqa: BLE001 - show every start-up failure
        _show_crash(exc)
        sys.exit(1)


def _run_app() -> None:
    import uvicorn

    from everyink.server import app as engine_app

    host = "127.0.0.1"
    env_port = os.environ.get("EVERYINK_PORT", "").strip()
    port = int(env_port) if env_port.isdigit() else _pick_free_port(host)

    if "--serve" in sys.argv:  # engine only, for testing
        uvicorn.run(engine_app, host=host, port=port, log_level="warning")
        return

    _set_windows_app_id()
    _set_mac_app_identity()

    use_native_window = True
    if sys.platform == "win32" and webview2_version() is None:
        _ask_for_webview2()
        return  # same as FloraLeaf: without the runtime there is no window to start
    if sys.platform == "linux" and not webkitgtk_available():
        _ask_for_webkitgtk()
        return

    config = uvicorn.Config(engine_app, host=host, port=port, log_level="warning", access_log=False)
    server = uvicorn.Server(config=config)
    server.install_signal_handlers = lambda: None  # type: ignore[method-assign]
    thread = threading.Thread(target=server.run, name="EveryInkEngine", daemon=True)
    thread.start()
    if not _wait_for_engine(host, port):
        print("The engine did not answer in time; opening the window anyway.")

    url = f"http://{host}:{port}/"
    try:
        if not use_native_window:
            raise RuntimeError("WebView2 Runtime is not installed")
        import webview

        webview.settings["ALLOW_DOWNLOADS"] = True
        settings = load_settings()
        start_fullscreen = bool(settings.get("fullscreen", False))
        _fs_state["on"] = start_fullscreen
        # The size Restore goes back to. A remembered size that no longer fits the screen
        # (older versions saved the maximized size) falls back to the default.
        width, height = int(settings.get("width", 1280)), int(settings.get("height", 820))
        area = _work_area()
        if area and (width > area[0] or height > area[1]):
            width, height = min(1280, area[0]), min(820, area[1])
        win = webview.create_window(
            title=APP_NAME,
            url=url,
            js_api=EveryInkAPI(),
            width=width,
            height=height,
            min_size=(940, 620),
            background_color="#FFFFFF",
            text_select=True,
            fullscreen=start_fullscreen,
            maximized=True,  # always opens maximized
        )

        def _on_loaded() -> None:
            signal_splash("ready")  # EveryInk is on screen: the start-up window can go

        def _on_closing() -> None:
            try:
                values: dict[str, Any] = {"fullscreen": is_fullscreen(win)}
                # The normal window size, not the size of the whole screen
                if (not values["fullscreen"] and not is_maximized(win)
                        and win.width and win.height and win.width >= 940 and win.height >= 620):
                    values["width"], values["height"] = int(win.width), int(win.height)
                save_settings(values)
            except Exception:
                pass

        try:
            win.events.loaded += _on_loaded
            win.events.closing += _on_closing
        except Exception:
            pass

        start_options: dict[str, Any] = {}
        if sys.platform == "linux":
            start_options["gui"] = "gtk"  # WebKitGTK (checked above), never a Qt fallback
        icon = ICON_ICO if sys.platform == "win32" else ICON_PNG
        webview.start(
            private_mode=False,
            storage_path=str(DATA_DIR / "webview"),
            icon=str(icon) if icon.is_file() else None,
            **start_options,
        )
    except Exception as exc:
        print(f"Native window unavailable ({exc}); opening an app window instead.")
        signal_splash("ready")
        _open_in_app_window(url)
        try:
            while thread.is_alive():
                time.sleep(0.5)
        except KeyboardInterrupt:
            pass
    finally:
        server.should_exit = True
        if thread.is_alive():
            thread.join(timeout=3.0)
