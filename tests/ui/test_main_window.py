"""Phase 6 · Step 1 — main window skeleton."""

from __future__ import annotations

import pytest

from hexdio.ui.main_window import MainWindow


@pytest.fixture
def window(settings):
    win = MainWindow(settings=settings)
    yield win
    win.session.mark_saved()  # avoid an unsaved-changes modal during teardown
    win.close()


def test_window_constructs(window):
    assert window.objectName() == "MainWindow"
    assert window.centralWidget() is not None


def test_expected_actions_exist(window):
    expected = {
        "actionNew",
        "actionOpen",
        "actionSave",
        "actionSaveAs",
        "actionExport",
        "actionUndo",
        "actionRedo",
    }
    found = {a.objectName() for a in window.findChildren(type(window.action_new))}
    assert expected <= found


def test_menus_present(window):
    menu_names = {m.objectName() for m in window.menuBar().findChildren(type(window._recent_menu))}
    # The four top-level menus exist.
    assert {"menuFile", "menuEdit", "menuView", "menuHelp"} <= menu_names


def test_toolbar_and_central_and_docks(window):
    from PySide6.QtWidgets import QDockWidget

    assert window._toolbar is not None
    assert window.centralWidget().objectName() == "viewportContainer"
    docks = {d.objectName() for d in window.findChildren(QDockWidget)}
    assert {"dockTools", "dockColors", "dockSettings"} <= docks


def test_status_bar_present(window):
    assert window.statusBar() is not None
    assert window.status is not None
