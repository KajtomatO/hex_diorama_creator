"""Headless Qt fixture for the end-to-end integration tests.

The Editing Engine owns a ``QUndoStack`` (a ``QObject``), so a single offscreen
``QApplication`` must exist for the process — the same pattern as the other suites.
"""

import os

import pytest
from PySide6.QtWidgets import QApplication

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")


@pytest.fixture(scope="session", autouse=True)
def qapp():
    app = QApplication.instance() or QApplication([])
    yield app
