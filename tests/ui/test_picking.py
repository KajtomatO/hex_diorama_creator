"""Phase 7 · Step 3 — pick resolution (render-free) + hover→status wiring."""

from __future__ import annotations

import pytest
from PySide6.QtCore import Signal
from PySide6.QtWidgets import QWidget

from hexdio.model.grid import GridSize
from hexdio.model.project import Project
from hexdio.ui.main_window import MainWindow
from hexdio.ui.viewport.interaction import InteractionPhase, MouseButton
from hexdio.ui.viewport.mesh_adapter import DisplayMesh


@pytest.fixture
def display():
    return DisplayMesh(Project(GridSize(3, 4), name="Pick"))


def test_resolve_pick_miss_is_none(display):
    assert display.resolve_pick(-1) is None
    assert display.resolve_pick(None) is None


def test_resolve_pick_hits_correct_cell(display):
    assert display.resolve_pick(0) == (0, 0)
    last_hex = 3 * 4 - 1
    assert display.resolve_pick(display.n_cells - 1) == divmod(last_hex, 4)


def test_cell_ids_for_belong_to_one_hex(display):
    ids = display.cell_ids_for(2, 1)
    assert len(ids) > 0
    # Every returned cell resolves back to the same (col, row).
    assert all(display.resolve_pick(int(i)) == (2, 1) for i in ids)


# --- MainWindow hover wiring (headless, stub viewport with the signal) ----


class _StubViewport(QWidget):
    hex_interaction = Signal(object, object, object)

    def __init__(self, session, parent=None):
        super().__init__(parent)


@pytest.fixture
def window(settings):
    win = MainWindow(settings=settings, viewport_factory=_StubViewport)
    yield win
    win.session.mark_saved()
    win.close()


def test_hover_updates_status_bar(window):
    window.session.project.set_level((1, 2), 5)
    window.viewport.hex_interaction.emit((1, 2), InteractionPhase.HOVER, MouseButton.NONE)
    text = window.status._hover.text()
    assert "(1, 2)" in text
    assert "5" in text


def test_hover_miss_clears_status_bar(window):
    window.viewport.hex_interaction.emit((1, 2), InteractionPhase.HOVER, MouseButton.NONE)
    window.viewport.hex_interaction.emit(None, InteractionPhase.HOVER, MouseButton.NONE)
    assert "—" in window.status._hover.text()
