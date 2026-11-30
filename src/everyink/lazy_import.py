"""Load heavy tool engines only when a tool is actually used.

Every tool's router used to import its engine (and with it SciPy, SymPy, python-pptx, python-docx,
openpyxl, pypdf, ...) while the app was starting. That costs several seconds and a few hundred MB of
RAM before the window even opens — most of it for tools that are never opened in that session.

``lazy_module("package.module")`` returns a stand-in that behaves exactly like the module, but
only imports it the first time one of its attributes is used. ``warm(group)`` imports every
stand-in of one tool in the background (used when the user opens that tool's tab, so the engine
is ready by the time they press a button).
"""

from __future__ import annotations

import importlib
import threading
import types
from typing import Any

_REGISTRY: dict[str, list["_LazyModule"]] = {}
_REG_LOCK = threading.Lock()


def _group_of(fullname: str) -> str:
    # create_tools_studio.plugins.<tool>.<module>  ->  <tool>
    parts = fullname.split(".")
    if len(parts) >= 3 and parts[0] == "create_tools_studio" and parts[1] == "plugins":
        return parts[2]
    return parts[0]


class _LazyModule(types.ModuleType):
    """Module stand-in: the real import happens on first attribute access."""

    def __init__(self, fullname: str) -> None:
        super().__init__(fullname)
        object.__setattr__(self, "_lazy_name", fullname)
        object.__setattr__(self, "_lazy_mod", None)

    def _lazy_load(self) -> types.ModuleType:
        mod = object.__getattribute__(self, "_lazy_mod")
        if mod is None:
            # importlib's own per-module locks make concurrent first uses safe
            mod = importlib.import_module(object.__getattribute__(self, "_lazy_name"))
            object.__setattr__(self, "_lazy_mod", mod)
        return mod

    def __getattr__(self, attr: str) -> Any:  # only called for names the stand-in doesn't have
        if attr.startswith("_lazy_"):
            raise AttributeError(attr)
        return getattr(self._lazy_load(), attr)

    def __setattr__(self, attr: str, value: Any) -> None:
        setattr(self._lazy_load(), attr, value)

    def __dir__(self) -> list[str]:
        return dir(self._lazy_load())

    def __repr__(self) -> str:
        name = object.__getattribute__(self, "_lazy_name")
        loaded = object.__getattribute__(self, "_lazy_mod") is not None
        return f"<lazy module {name!r} ({'loaded' if loaded else 'not loaded yet'})>"

    @property
    def lazy_loaded(self) -> bool:
        return object.__getattribute__(self, "_lazy_mod") is not None


def lazy_module(fullname: str, group: str | None = None) -> Any:
    """Return a stand-in for ``fullname`` that imports it on first use."""
    proxy = _LazyModule(fullname)
    with _REG_LOCK:
        _REGISTRY.setdefault(group or _group_of(fullname), []).append(proxy)
    return proxy


def is_loaded(proxy: Any) -> bool:
    try:
        return object.__getattribute__(proxy, "_lazy_mod") is not None
    except Exception:
        return True


def _warm_now(groups: tuple[str, ...]) -> None:
    tried: set[int] = set()
    for g in groups:
        # Loading an engine can register more stand-ins of the same tool (its own heavy libraries),
        # so keep going until every one of them has been tried once.
        while True:
            with _REG_LOCK:
                todo = [p for p in _REGISTRY.get(g, ()) if id(p) not in tried and not is_loaded(p)]
            if not todo:
                break
            for p in todo:
                tried.add(id(p))
                try:
                    p._lazy_load()
                except Exception as exc:  # the tool reports its own error when it is used
                    print(f"[LazyImport] Could not preload {object.__getattribute__(p, '_lazy_name')}: {exc}")


def warm(*groups: str, background: bool = True) -> None:
    """Import every lazy engine of the given tool(s) (by plugin id) — in a background thread by default."""
    groups = tuple(g for g in groups if g)
    if not groups:
        return
    with _REG_LOCK:
        pending = any(not is_loaded(p) for g in groups for p in _REGISTRY.get(g, ()))
    if not pending:
        return
    if background:
        threading.Thread(target=_warm_now, args=(groups,), daemon=True, name=f"cts-warm-{'-'.join(groups)}").start()
    else:
        _warm_now(groups)


def groups() -> list[str]:
    with _REG_LOCK:
        return list(_REGISTRY.keys())
