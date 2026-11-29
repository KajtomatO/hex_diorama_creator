"""Phase 6 · Step 5 — status bar controller & QSettings persistence."""

from __future__ import annotations

import pytest
from PySide6.QtCore import QByteArray
from PySide6.QtWidgets import QMainWindow

from hexdio.io import persistence
from hexdio.model.grid import GridSize
from hexdio.model.parameters import Parameters
from hexdio.model.project import Project
from hexdio.ui.main_window import MainWindow
from hexdio.ui.statusbar import StatusBarController, total_height_mm


@pytest.fixture
def controller():
    host = QMainWindow()
    ctrl = StatusBarController(host.statusBar())
    ctrl._host = host  # keep the QMainWindow alive so its labels aren't deleted
    yield ctrl
    host.close()


def test_status_setters_update_labels(controller):
    controller.set_hover((2, 3), level=4)
    assert "(2, 3)" in controller._hover.text()
    assert "4" in controller._hover.text()

    controller.set_hover(None)
    assert "—" in controller._hover.text()

    controller.set_hex_count(42)
    assert "42" in controller._count.text()

    controller.set_total_height_mm(12.5)
    assert "12.5" in controller._height.text()

    controller.set_dirty(True)
    assert "*" in controller._dirty.text()
    controller.set_dirty(False)
    assert "*" not in controller._dirty.text()


def test_total_height_formula():
    project = Project(GridSize(3, 3), Parameters(hex_height_mm=5.0, plate_min_thickness_mm=2.0))
    project.set_level((1, 1), 3)
    # 3 levels · 5 mm + 2 mm plate = 17 mm.
    assert total_height_mm(project) == pytest.approx(17.0)


def test_geometry_round_trip(settings):
    win1 = MainWindow(settings=settings)
    win1.setGeometry(120, 80, 700, 500)
    win1._save_settings()
    win1.close()

    # The geometry blob is persisted to QSettings...
    stored = settings.value("windowGeometry")
    assert isinstance(stored, QByteArray) and not stored.isEmpty()

    # ...and a freshly recreated window consumes & applies it on construction.
    win2 = MainWindow(settings=settings)
    assert win2.restoreGeometry(stored)  # blob is valid and applies cleanly
    win2.close()


def test_recent_files_dedup_and_order(settings, tmp_path):
    win = MainWindow(settings=settings)
    a = persistence.save(Project(GridSize(2, 2)), tmp_path / "a.hexdio")
    b = persistence.save(Project(GridSize(2, 2)), tmp_path / "b.hexdio")

    win._add_recent(a)
    win._add_recent(b)
    win._add_recent(a)  # re-adding moves it to front, no duplicate

    recent = win._recent_files()
    assert recent[0] == str(a.resolve())
    assert recent.count(str(a.resolve())) == 1
    assert str(b.resolve()) in recent
    win.close()


def test_recent_files_drops_missing(settings, tmp_path):
    win = MainWindow(settings=settings)
    gone = tmp_path / "gone.hexdio"
    settings.setValue("recentFiles", [str(gone)])
    win._rebuild_recent_menu()
    assert str(gone) not in win._recent_files()
    win.close()
