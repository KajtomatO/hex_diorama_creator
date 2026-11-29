"""Phase 7 · Step 2 — camera presets (render-free) + toolbar wiring."""

from __future__ import annotations

import math

import pytest
from PySide6.QtWidgets import QWidget

from hexdio.ui.main_window import MainWindow
from hexdio.ui.viewport import camera

BOUNDS = (-2.0, 2.0, -3.0, 3.0, 0.0, 5.0)
CENTER = (0.0, 0.0, 2.5)


def _unit(v):
    n = math.sqrt(sum(c * c for c in v))
    return tuple(c / n for c in v)


def _direction(pose):
    pos, focal, _ = pose
    return _unit(tuple(p - f for p, f in zip(pos, focal, strict=True)))


def test_top_view_looks_down_z():
    pose = camera.top_view(BOUNDS)
    assert pose[1] == CENTER
    assert _direction(pose) == pytest.approx((0.0, 0.0, 1.0))
    assert pose[2] == (0.0, 1.0, 0.0)


def test_front_view_looks_along_y():
    pose = camera.front_view(BOUNDS)
    assert pose[1] == CENTER
    assert _direction(pose) == pytest.approx((0.0, -1.0, 0.0))
    assert pose[2] == (0.0, 0.0, 1.0)


def test_iso_view_three_quarter():
    pose = camera.iso_view(BOUNDS)
    assert pose[1] == CENTER
    d = _direction(pose)
    assert d == pytest.approx((1 / math.sqrt(3), -1 / math.sqrt(3), 1 / math.sqrt(3)))
    assert pose[2] == (0.0, 0.0, 1.0)


# --- MainWindow wiring (headless, stub viewport) -------------------------


class _StubViewport(QWidget):
    """A GL-free stand-in that records which camera/preset methods were invoked."""

    def __init__(self, session, parent=None):
        super().__init__(parent)
        self.calls: list[str] = []

    def __getattr__(self, name):
        # Record any view_*/rotate_*/tilt_*/zoom_* call without boilerplate.
        if name.startswith(("view_", "rotate_", "tilt_", "zoom_")):
            return lambda *a, **k: self.calls.append(name)
        raise AttributeError(name)


@pytest.fixture
def window(settings):
    win = MainWindow(settings=settings, viewport_factory=_StubViewport)
    yield win
    win.session.mark_saved()
    win.close()


def test_preset_actions_call_viewport(window):
    window.action_view_top.trigger()
    window.action_view_iso.trigger()
    window.action_view_front.trigger()
    window.action_zoom_fit.trigger()
    assert window.viewport.calls == ["view_top", "view_iso", "view_front", "zoom_to_fit"]


def test_rotate_actions_call_viewport(window):
    window.action_rotate_left.trigger()
    window.action_rotate_right.trigger()
    window.action_tilt_up.trigger()
    window.action_tilt_down.trigger()
    assert window.viewport.calls == ["rotate_left", "rotate_right", "tilt_up", "tilt_down"]


def test_navigation_overlay_present(window):
    assert window._nav_overlay is not None
    # The rotate buttons are backed by the rotate actions.
    from PySide6.QtWidgets import QToolButton

    actions = {b.defaultAction() for b in window._nav_overlay.findChildren(QToolButton)}
    assert window.action_rotate_left in actions
    assert window.action_view_top in actions


def test_presets_noop_without_viewport(settings):
    # No factory -> placeholder; triggering a preset must not raise.
    win = MainWindow(settings=settings)
    try:
        assert win.viewport is None
        win.action_view_top.trigger()  # no-op, no exception
    finally:
        win.session.mark_saved()
        win.close()
