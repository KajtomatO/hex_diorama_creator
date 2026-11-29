"""Headless Qt fixtures for the editing-engine tests.

``QUndoStack`` is a ``QObject`` and the commands live in the Qt application layer, so
a single ``QApplication`` must exist for the process. We run it offscreen so the suite
needs no display.
"""

import os

import pytest
from PySide6.QtWidgets import QApplication

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")


@pytest.fixture(scope="session", autouse=True)
def qapp():
    app = QApplication.instance() or QApplication([])
    yield app
