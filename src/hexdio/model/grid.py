"""Grid dimensions value object.

``GridSize`` is fixed at project creation and never changes afterwards (the grid
is immutable; see ARCHITECTURE.md "Key invariants"). It is a frozen dataclass so
attempts to mutate it raise :class:`dataclasses.FrozenInstanceError`.
"""

from __future__ import annotations

from dataclasses import dataclass

from .errors import ValidationError

#: Inclusive upper bound on either grid dimension (max target board is 50x50).
MAX_GRID_DIM = 50


@dataclass(frozen=True)
class GridSize:
    """Immutable hex-grid dimensions, ``cols`` x ``rows``.

    Both dimensions must be integers in ``1..MAX_GRID_DIM`` inclusive.
    """

    cols: int
    rows: int

    def __post_init__(self) -> None:
        for name, value in (("cols", self.cols), ("rows", self.rows)):
            # bool is an int subclass; reject it explicitly to avoid True == 1 surprises.
            if not isinstance(value, int) or isinstance(value, bool):
                raise ValidationError(f"GridSize.{name} must be an int, got {value!r}")
            if not (1 <= value <= MAX_GRID_DIM):
                raise ValidationError(f"GridSize.{name} must be in 1..{MAX_GRID_DIM}, got {value}")
