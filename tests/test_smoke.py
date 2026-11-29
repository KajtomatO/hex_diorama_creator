"""Smoke tests — the package imports and the GUI shell builds headlessly.

``hexdio.app.main`` now creates a ``QApplication`` and runs the Qt event loop
(blocking) — so it cannot be called from a test. Instead we smoke-test that the
entry point's window constructs cleanly offscreen.
"""

import os

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")

import hexdio  # noqa: E402 - import after setting the Qt platform


def test_version_is_non_empty_string():
    assert isinstance(hexdio.__version__, str)
    assert hexdio.__version__


def test_main_window_builds_headless():
    from PySide6.QtWidgets import QApplication

    from hexdio.ui.main_window import MainWindow

    QApplication.instance() or QApplication([])
    window = MainWindow()
    try:
        assert window.centralWidget() is not None
    finally:
        window.session.mark_saved()  # avoid an unsaved-changes modal on close
        window.close()
