"""Headless Qt fixtures for the GUI-shell tests.

A single offscreen ``QApplication`` exists for the whole session (Qt widgets need
one), and ``settings`` gives each test an isolated, file-backed ``QSettings`` so
geometry/recent-files round-trips don't touch the developer's real registry.
"""

import os

import pytest
from PySide6.QtCore import QSettings
from PySide6.QtWidgets import QApplication

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")


@pytest.fixture(scope="session", autouse=True)
def qapp():
    app = QApplication.instance() or QApplication([])
    yield app


@pytest.fixture
def settings(tmp_path):
    """An isolated ``QSettings`` backed by a temp INI file."""
    return QSettings(str(tmp_path / "settings.ini"), QSettings.Format.IniFormat)
