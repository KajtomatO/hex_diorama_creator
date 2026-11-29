"""Color palette — the ordered, editable set of colors a project paints with.

Hexes no longer store raw RGB; they store an integer **reference** into the palette
(see :mod:`hexdio.model.project`). This module owns the palette itself and the
reference sentinels.

References (an ``int`` stored per hex / slot):

- :data:`DEFAULT_REF` (``0``) — "the default": resolves to the first entry
  (``palette[0]``). Unpainted hexes and hexes whose color was removed point here, so
  they always track whatever color is first, not a pinned id.
- :data:`INHERIT_REF` (``-1``) — walls only: use the hex's own resolved face color.
- ``id >= 1`` — an explicit :class:`PaletteColor` (by stable id, not position).

A :class:`PaletteColor` has a stable ``id`` (monotonic, never reused — survives
reorder/edit) that is separate from its **position** in the list. Position sets
"default-ness" (slot 0) and the order of non-imported colors on export.
``import_index`` (imported colors only) pins an imported color's *export* slot to the
source 3MF's extruder slot, independently of palette position, so reordering the
palette never changes printer-setup compatibility (see the Phase 9 plan round-trip).
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

#: A hex/slot reference meaning "the default color" (resolves to ``palette[0]``).
DEFAULT_REF = 0

#: A wall reference meaning "inherit the hex's face color".
INHERIT_REF = -1

RGB = tuple[int, int, int]


class ColorSource(Enum):
    """Where a palette color came from."""

    BUILTIN = "builtin"  # part of the starting palette or user-added
    IMPORTED = "imported"  # read from a 3MF (badged in the UI; pins export slot)


@dataclass
class PaletteColor:
    """One entry in a :class:`Palette`."""

    id: int
    rgb: RGB
    name: str
    source: ColorSource = ColorSource.BUILTIN
    #: IMPORTED only: the source 3MF's extruder/material slot, fixing export order.
    import_index: int | None = None


#: The starting palette: green at slot 0 (the default), dark grey at slot 1 (the
#: default groove color — see :class:`hexdio.model.project.Project`), then presets.
_STARTING_COLORS: tuple[tuple[RGB, str], ...] = (
    ((63, 163, 77), "Green"),
    ((70, 70, 70), "Dark Grey"),
    ((200, 200, 200), "Light Grey"),
    ((110, 160, 90), "Light Green"),
    ((150, 120, 80), "Earth Brown"),
    ((90, 70, 50), "Dark Brown"),
    ((70, 110, 160), "Water Blue"),
    ((200, 180, 110), "Sand"),
    ((180, 70, 60), "Objective Red"),
    ((210, 210, 210), "Near White"),
)


def _norm_rgb(rgb) -> RGB:
    r, g, b = (max(0, min(255, int(c))) for c in rgb)
    return (r, g, b)


class Palette:
    """An ordered list of :class:`PaletteColor`; ``ordered()[0]`` is the default.

    ids are stable and monotonic. The palette never empties: :meth:`remove` refuses
    to drop the last entry.
    """

    def __init__(self, colors: list[PaletteColor], next_id: int) -> None:
        if not colors:
            raise ValueError("a palette must have at least one color")
        self._colors: list[PaletteColor] = list(colors)
        self._next_id = int(next_id)

    # --- construction ----------------------------------------------------

    @classmethod
    def default(cls) -> Palette:
        """The starting palette (green default + terrain presets, all BUILTIN)."""
        colors = [
            PaletteColor(i + 1, _norm_rgb(rgb), name, ColorSource.BUILTIN)
            for i, (rgb, name) in enumerate(_STARTING_COLORS)
        ]
        return cls(colors, next_id=len(colors) + 1)

    # --- queries ---------------------------------------------------------

    def __len__(self) -> int:
        return len(self._colors)

    @property
    def next_id(self) -> int:
        return self._next_id

    def ordered(self) -> list[PaletteColor]:
        """Entries in palette position order (a copy; mutate via the methods below)."""
        return list(self._colors)

    def contains(self, color_id: int) -> bool:
        return any(c.id == color_id for c in self._colors)

    def by_id(self, color_id: int) -> PaletteColor:
        for c in self._colors:
            if c.id == color_id:
                return c
        raise KeyError(f"no palette color with id {color_id}")

    def index_of(self, color_id: int) -> int:
        """Palette position of ``color_id``."""
        for i, c in enumerate(self._colors):
            if c.id == color_id:
                return i
        raise KeyError(f"no palette color with id {color_id}")

    def default_color(self) -> PaletteColor:
        """The default entry (position 0)."""
        return self._colors[0]

    def has_rgb(self, rgb) -> bool:
        return _norm_rgb(rgb) in {c.rgb for c in self._colors}

    def rgb(self, ref: int) -> RGB:
        """Resolve a (non-wall-INHERIT) reference to an RGB.

        ``DEFAULT_REF`` -> the default color; ``id`` -> that entry. Callers that may
        hold ``INHERIT_REF`` (walls) must resolve it to a face color first.
        """
        if ref == DEFAULT_REF:
            return self.default_color().rgb
        return self.by_id(ref).rgb

    # --- mutations -------------------------------------------------------

    def add(
        self,
        rgb,
        name: str,
        source: ColorSource = ColorSource.BUILTIN,
        import_index: int | None = None,
    ) -> int:
        """Append a new color; returns its fresh id."""
        color = PaletteColor(self._next_id, _norm_rgb(rgb), str(name), source, import_index)
        self._colors.append(color)
        self._next_id += 1
        return color.id

    def insert(self, color: PaletteColor, position: int) -> None:
        """Re-insert an existing entry at ``position`` (for undo); keeps id counter ahead."""
        position = max(0, min(int(position), len(self._colors)))
        self._colors.insert(position, color)
        self._next_id = max(self._next_id, color.id + 1)

    def remove(self, color_id: int) -> tuple[PaletteColor, int]:
        """Remove ``color_id``; returns ``(entry, old_position)``. Refuses the last entry."""
        if len(self._colors) <= 1:
            raise ValueError("cannot remove the last palette color")
        idx = self.index_of(color_id)
        return self._colors.pop(idx), idx

    def set_rgb(self, color_id: int, rgb) -> None:
        self.by_id(color_id).rgb = _norm_rgb(rgb)

    def rename(self, color_id: int, name: str) -> None:
        self.by_id(color_id).name = str(name)

    def move(self, color_id: int, new_position: int) -> None:
        """Reorder ``color_id`` to ``new_position`` (palette position only)."""
        idx = self.index_of(color_id)
        color = self._colors.pop(idx)
        new_position = max(0, min(int(new_position), len(self._colors)))
        self._colors.insert(new_position, color)
