"""Domain Model — authoritative, framework-free project state (no Qt/VTK imports)."""

from .errors import ValidationError
from .events import ChangeEvent, ChangeKind
from .grid import MAX_GRID_DIM, GridSize
from .palette import DEFAULT_REF, INHERIT_REF, ColorSource, Palette, PaletteColor
from .parameters import Parameters
from .project import DEFAULT_COLOR, DEFAULT_GROOVE_COLOR, Project

__all__ = [
    "DEFAULT_COLOR",
    "DEFAULT_GROOVE_COLOR",
    "DEFAULT_REF",
    "INHERIT_REF",
    "MAX_GRID_DIM",
    "ChangeEvent",
    "ChangeKind",
    "ColorSource",
    "GridSize",
    "Palette",
    "PaletteColor",
    "Parameters",
    "Project",
    "ValidationError",
]
