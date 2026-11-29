"""Phase 6 · Step 4 — tool palette (color palette has its own test module)."""

from __future__ import annotations

import pytest

from hexdio.editing.tools import ToolMode
from hexdio.model.grid import GridSize
from hexdio.model.project import Project
from hexdio.ui.panels.tool_palette import ToolPalette
from hexdio.ui.session import Session


@pytest.fixture
def session():
    return Session(Project(GridSize(4, 4)))


def test_selecting_tool_updates_state_and_signal(session):
    palette = ToolPalette(session)
    seen: list[object] = []
    session.toolChanged.connect(seen.append)

    palette.button_for(ToolMode.PAINT).click()
    assert session.active_tool is ToolMode.PAINT
    assert seen == [ToolMode.PAINT]


def test_tools_mutually_exclusive(session):
    palette = ToolPalette(session)
    palette.button_for(ToolMode.PAINT).click()
    palette.button_for(ToolMode.SELECT).click()

    assert palette.button_for(ToolMode.SELECT).isChecked()
    assert not palette.button_for(ToolMode.PAINT).isChecked()
    assert not palette.button_for(ToolMode.ELEVATE).isChecked()


def test_default_tool_is_elevate_and_checked(session):
    palette = ToolPalette(session)
    assert session.active_tool is ToolMode.ELEVATE
    assert palette.button_for(ToolMode.ELEVATE).isChecked()
