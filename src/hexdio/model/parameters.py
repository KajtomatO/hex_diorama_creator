"""Physical parameters value object.

All dimensions are in **millimetres**. ``Parameters`` is a frozen, self-validating
dataclass; edits go through :meth:`Parameters.with_changes`, which returns a new
validated instance (used later by the ``ChangeParameter`` command).

Invariants (ARCHITECTURE.md "Validation"):

- every physical dimension is strictly ``> 0``;
- ``groove_width_mm < hex_width_mm`` (a groove cannot be as wide as the hex);
- ``groove_depth_mm < plate_min_thickness_mm`` (the base plate stays solid).
"""

from __future__ import annotations

from dataclasses import dataclass, fields, replace

from .errors import ValidationError


@dataclass(frozen=True)
class Parameters:
    """Editable physical parameters of the diorama, in millimetres."""

    hex_width_mm: float = 8.0  # flat-to-flat width of one hex
    hex_height_mm: float = 5.5  # vertical rise per level
    plate_min_thickness_mm: float = 2.0  # minimum solid base under any hex
    groove_width_mm: float = 0.5  # width of the shallow channel around each hex top edge
    groove_depth_mm: float = 0.4  # depth the channel cuts below the hex top

    def __post_init__(self) -> None:
        self.validate()

    def validate(self) -> None:
        """Raise :class:`ValidationError` (naming the field) if any invariant fails."""
        for f in fields(self):
            value = getattr(self, f.name)
            if value <= 0:
                raise ValidationError(f"{f.name} must be > 0, got {value}")
        if self.groove_width_mm >= self.hex_width_mm:
            raise ValidationError(
                "groove_width_mm must be < hex_width_mm "
                f"({self.groove_width_mm} >= {self.hex_width_mm})"
            )
        if self.groove_depth_mm >= self.plate_min_thickness_mm:
            raise ValidationError(
                "groove_depth_mm must be < plate_min_thickness_mm "
                f"({self.groove_depth_mm} >= {self.plate_min_thickness_mm})"
            )

    def with_changes(self, **changes: float) -> Parameters:
        """Return a new validated ``Parameters`` with the given fields replaced.

        Raises :class:`ValidationError` for unknown field names or invariant
        violations; the original instance is never mutated.
        """
        valid = {f.name for f in fields(self)}
        unknown = set(changes) - valid
        if unknown:
            raise ValidationError(f"unknown parameter(s): {sorted(unknown)}")
        return replace(self, **changes)  # __post_init__ re-validates
