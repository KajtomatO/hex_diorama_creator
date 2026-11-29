"""Phase 6 · Step 2 — file actions, dirty tracking, unsaved-changes guard."""

from __future__ import annotations

import pytest
from PySide6.QtWidgets import QMessageBox

from hexdio.editing.commands import AdjustLevels
from hexdio.io import persistence
from hexdio.model.grid import GridSize
from hexdio.model.parameters import Parameters
from hexdio.model.project import Project
from hexdio.ui.main_window import MainWindow


@pytest.fixture
def window(settings):
    win = MainWindow(settings=settings)
    yield win
    # Mark clean so closeEvent's unsaved-changes guard never pops a modal dialog
    # during teardown (monkeypatched prompts are already undone at this point).
    win.session.mark_saved()
    win.close()


def _make_project() -> Project:
    project = Project(GridSize(3, 4), Parameters(), name="Test")
    project.set_level((1, 1), 2)
    return project


def _edit(window) -> None:
    """Push one undoable edit so the session is dirty."""
    project = window.session.project
    window.session.engine.push(AdjustLevels(project, (0, 0), 1))


def test_new_then_save_reloads_equal(window, tmp_path, monkeypatch):
    target = tmp_path / "proj.hexdio"
    monkeypatch.setattr(window, "_ask_new_project", lambda: _make_project())
    monkeypatch.setattr(window, "_ask_save_path", lambda: str(target))

    window.do_new()
    assert window.session.project.name == "Test"

    assert window.do_save() is True
    assert target.exists()

    reloaded = persistence.load(target).project
    assert reloaded.grid == GridSize(3, 4)
    assert reloaded.level_at(1, 1) == 2
    assert reloaded.parameters == Parameters()


def test_editing_sets_dirty_save_clears(window, tmp_path, monkeypatch):
    monkeypatch.setattr(window, "_ask_save_path", lambda: str(tmp_path / "p.hexdio"))
    assert not window.session.is_dirty()

    _edit(window)
    assert window.session.is_dirty()
    assert window.windowTitle().count("*") == 1

    assert window.do_save() is True
    assert not window.session.is_dirty()
    assert "*" not in window.windowTitle()


def test_maybe_save_discard_proceeds(window, monkeypatch):
    _edit(window)
    monkeypatch.setattr(window, "_ask_unsaved", lambda: QMessageBox.StandardButton.Discard)
    assert window.maybe_save() is True


def test_maybe_save_cancel_blocks(window, monkeypatch):
    _edit(window)
    monkeypatch.setattr(window, "_ask_unsaved", lambda: QMessageBox.StandardButton.Cancel)
    assert window.maybe_save() is False


def test_maybe_save_save_writes_and_proceeds(window, tmp_path, monkeypatch):
    _edit(window)
    target = tmp_path / "saved.hexdio"
    monkeypatch.setattr(window, "_ask_unsaved", lambda: QMessageBox.StandardButton.Save)
    monkeypatch.setattr(window, "_ask_save_path", lambda: str(target))

    assert window.maybe_save() is True
    assert target.exists()
    assert not window.session.is_dirty()


def test_maybe_save_clean_proceeds_without_prompt(window):
    # Not dirty → no prompt, just proceed.
    assert window.maybe_save() is True


def test_open_loads_and_adds_recent(window, tmp_path, monkeypatch):
    saved = persistence.save(_make_project(), tmp_path / "open_me.hexdio")
    monkeypatch.setattr(window, "_ask_open_path", lambda: str(saved))
    monkeypatch.setattr(window, "_ask_unsaved", lambda: QMessageBox.StandardButton.Discard)

    window.do_open()
    assert window.session.project.level_at(1, 1) == 2
    assert str(saved.resolve()) in window._recent_files()
