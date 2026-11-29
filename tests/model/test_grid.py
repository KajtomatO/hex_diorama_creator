"""GridSize: bounds and immutability."""

import dataclasses

import pytest

from hexdio.model import MAX_GRID_DIM, GridSize, ValidationError


def test_valid_grid_constructs():
    g = GridSize(5, 7)
    assert g.cols == 5
    assert g.rows == 7


def test_min_and_max_bounds_accepted():
    assert GridSize(1, 1).cols == 1
    assert GridSize(MAX_GRID_DIM, MAX_GRID_DIM).rows == MAX_GRID_DIM


@pytest.mark.parametrize("cols,rows", [(0, 5), (5, 0), (-1, 5), (5, -3)])
def test_rejects_zero_and_negative(cols, rows):
    with pytest.raises(ValidationError):
        GridSize(cols, rows)


@pytest.mark.parametrize("cols,rows", [(51, 5), (5, 51), (1000, 1000)])
def test_rejects_above_max(cols, rows):
    with pytest.raises(ValidationError):
        GridSize(cols, rows)


def test_rejects_non_int():
    with pytest.raises(ValidationError):
        GridSize(5.0, 5)  # type: ignore[arg-type]
    with pytest.raises(ValidationError):
        GridSize(True, 5)  # bool is an int subclass but must be rejected


def test_is_frozen():
    g = GridSize(3, 3)
    with pytest.raises(dataclasses.FrozenInstanceError):
        g.cols = 4  # type: ignore[misc]


def test_error_message_names_field():
    with pytest.raises(ValidationError, match="cols"):
        GridSize(0, 5)
    with pytest.raises(ValidationError, match="rows"):
        GridSize(5, 99)
