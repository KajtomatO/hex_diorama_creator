"""Project persistence: lossless save/load of a ``Project`` as human-readable JSON.

File format (`.hexdio`, see ARCHITECTURE.md "Data Architecture"):

```json
{
  "format_version": 2,
  "name": "My Diorama",
  "grid": { "cols": 5, "rows": 5 },
  "parameters": { "hex_width_mm": 8.0, ... },
  "palette": [
    { "id": 1, "rgb": "#3FA34D", "name": "Green", "source": "builtin" },
    { "id": 7, "rgb": "#FFFFFF", "name": "Filament 1",
      "source": "imported", "import_index": 0 }
  ],
  "groove_ref": 1,
  "groove_color_enabled": true,
  "groove_color_depth_mm": 0.5,
  "levels":   [[0, 0, ...], ...],   // cols x rows ints
  "face_ref": [[0, 1, ...], ...],   // cols x rows; 0 = DEFAULT
  "wall_ref": [[-1, 7, ...], ...]   // cols x rows; -1 = INHERIT, 0 = DEFAULT
}
```

Color is **palette-referenced** (see :mod:`hexdio.model.palette`). Version 1 files
(raw per-hex ``#RRGGBB``) are **auto-migrated** on load: distinct RGBs become palette
entries and each hex becomes a reference. ``load`` is defensive: it clamps/repairs
out-of-range values and returns the collected warnings rather than crashing, but
raises :class:`PersistenceError` for structurally broken files (bad JSON, unknown
version, wrong grid/levels shape).
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np

from hexdio.model import (
    DEFAULT_COLOR,
    DEFAULT_GROOVE_COLOR,
    DEFAULT_REF,
    INHERIT_REF,
    ColorSource,
    GridSize,
    Palette,
    PaletteColor,
    Parameters,
    Project,
    ValidationError,
)

#: Canonical project file extension.
HEXDIO_EXTENSION = ".hexdio"

#: Current on-disk format version (bump + migrate on breaking changes).
FORMAT_VERSION = 2


class PersistenceError(RuntimeError):
    """Raised when a project file cannot be read as a structurally valid project."""


@dataclass
class LoadResult:
    """A loaded project plus any non-fatal repair warnings collected during load."""

    project: Project
    warnings: list[str] = field(default_factory=list)


def rgb_to_hex(rgb) -> str:
    """``(r, g, b)`` (0..255) -> ``"#RRGGBB"``."""
    r, g, b = (int(c) for c in rgb)
    return f"#{r:02X}{g:02X}{b:02X}"


def hex_to_rgb(value: str) -> tuple[int, int, int]:
    """``"#RRGGBB"`` -> ``(r, g, b)``. Raises ``ValueError`` on a malformed string."""
    if not isinstance(value, str):
        raise ValueError(f"not a color string: {value!r}")
    s = value.strip().lstrip("#")
    if len(s) != 6:
        raise ValueError(f"not a #RRGGBB color: {value!r}")
    return int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16)


def save(model: Project, path: str | Path) -> Path:
    """Write ``model`` to ``path`` as pretty JSON; marks the project clean. Returns the path."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(_to_dict(model), indent=2), encoding="utf-8")
    model.file_path = path
    model.mark_clean()
    return path


def load(path: str | Path) -> LoadResult:
    """Load a project file, repairing out-of-range data (and migrating v1) with warnings.

    Raises :class:`PersistenceError` for unreadable files, invalid JSON, an
    unsupported ``format_version``, or a grid/levels shape that cannot be honoured.
    """
    path = Path(path)
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise PersistenceError(f"cannot read {path}: {exc}") from exc
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise PersistenceError(f"{path} is not valid JSON: {exc}") from exc
    if not isinstance(data, dict):
        raise PersistenceError(f"{path}: top-level JSON must be an object")

    version = data.get("format_version")
    if version not in (1, FORMAT_VERSION):
        raise PersistenceError(
            f"unsupported format_version {version!r} (this build reads 1 and {FORMAT_VERSION})"
        )

    warnings: list[str] = []
    grid = _load_grid(data)
    params = _load_parameters(data)
    project = Project(grid, params, name=str(data.get("name", "Untitled")))

    _load_levels(data, project, warnings)
    if version == 1:
        _migrate_v1_colors(data, project, warnings)
    else:
        _load_palette(data, project, warnings)
        _load_refs(data, project, warnings)
        _load_groove_settings(data, project, warnings)

    project.file_path = path
    project.mark_clean()
    return LoadResult(project, warnings)


# --- save helpers --------------------------------------------------------


def _to_dict(model: Project) -> dict:
    grid = model.grid
    return {
        "format_version": FORMAT_VERSION,
        "name": model.name,
        "grid": {"cols": grid.cols, "rows": grid.rows},
        "parameters": asdict(model.parameters),
        "palette": [_color_to_dict(c) for c in model.palette.ordered()],
        "groove_ref": int(model.groove_ref),
        "groove_color_enabled": bool(model.groove_color_enabled),
        "groove_color_depth_mm": float(model.groove_color_depth_mm),
        "levels": model.levels.tolist(),
        "face_ref": model.face_ref.tolist(),
        "wall_ref": model.wall_ref.tolist(),
    }


def _color_to_dict(color: PaletteColor) -> dict:
    out = {
        "id": int(color.id),
        "rgb": rgb_to_hex(color.rgb),
        "name": color.name,
        "source": color.source.value,
    }
    if color.import_index is not None:
        out["import_index"] = int(color.import_index)
    return out


# --- load helpers --------------------------------------------------------


def _load_grid(data: dict) -> GridSize:
    try:
        grid_data = data["grid"]
        return GridSize(int(grid_data["cols"]), int(grid_data["rows"]))
    except (KeyError, TypeError, ValueError, ValidationError) as exc:
        raise PersistenceError(f"invalid grid: {exc}") from exc


def _load_parameters(data: dict) -> Parameters:
    try:
        return Parameters(**data["parameters"])
    except (KeyError, TypeError, ValidationError) as exc:
        raise PersistenceError(f"invalid parameters: {exc}") from exc


def _load_levels(data: dict, project: Project, warnings: list[str]) -> None:
    grid = project.grid
    levels = np.asarray(data.get("levels", []))
    if levels.shape != (grid.cols, grid.rows):
        raise PersistenceError(
            f"levels shape {tuple(levels.shape)} does not match grid {(grid.cols, grid.rows)}"
        )
    negative = levels < 0
    if negative.any():
        warnings.append(f"clamped {int(negative.sum())} negative level(s) to 0")
        levels = np.maximum(levels, 0)
    project.levels = levels.astype(np.int64)


def _load_palette(data: dict, project: Project, warnings: list[str]) -> None:
    raw = data.get("palette")
    colors: list[PaletteColor] = []
    if isinstance(raw, list):
        for entry in raw:
            try:
                colors.append(
                    PaletteColor(
                        id=int(entry["id"]),
                        rgb=hex_to_rgb(entry["rgb"]),
                        name=str(entry.get("name", "")),
                        source=ColorSource(entry.get("source", "builtin")),
                        import_index=(
                            int(entry["import_index"])
                            if entry.get("import_index") is not None
                            else None
                        ),
                    )
                )
            except (KeyError, TypeError, ValueError):
                warnings.append("ignored a malformed palette entry")
    if not colors:
        warnings.append("missing/empty palette; using default green")
        project.palette = Palette.default()
        return
    next_id = max(c.id for c in colors) + 1
    project.palette = Palette(colors, next_id=next_id)


def _load_refs(data: dict, project: Project, warnings: list[str]) -> None:
    grid = project.grid
    shape = (grid.cols, grid.rows)
    project.face_ref = _ref_grid(
        data.get("face_ref"), shape, project, allow_inherit=False, warnings=warnings, kind="face"
    )
    project.wall_ref = _ref_grid(
        data.get("wall_ref"), shape, project, allow_inherit=True, warnings=warnings, kind="wall"
    )
    groove = data.get("groove_ref", DEFAULT_REF)
    project.groove_ref = _valid_ref(groove, project, allow_inherit=False)


def _ref_grid(raw, shape, project, *, allow_inherit, warnings, kind):
    default = INHERIT_REF if allow_inherit else DEFAULT_REF
    grid = np.full(shape, default, dtype=np.int64)
    if raw is None:
        return grid
    arr = np.asarray(raw)
    if arr.shape != shape:
        warnings.append(f"{kind}_ref shape {tuple(arr.shape)} != grid {shape}; using defaults")
        return grid
    bad = 0
    for c in range(shape[0]):
        for r in range(shape[1]):
            ref = _valid_ref(arr[c, r], project, allow_inherit=allow_inherit, default=default)
            if int(arr[c, r]) != ref:
                bad += 1
            grid[c, r] = ref
    if bad:
        warnings.append(f"repaired {bad} invalid {kind} reference(s)")
    return grid


def _valid_ref(value, project: Project, *, allow_inherit: bool, default: int = DEFAULT_REF) -> int:
    try:
        ref = int(value)
    except (TypeError, ValueError):
        return default
    if ref == DEFAULT_REF:
        return DEFAULT_REF
    if ref == INHERIT_REF:
        return INHERIT_REF if allow_inherit else default
    if project.palette.contains(ref):
        return ref
    return default


def _load_groove_settings(data: dict, project: Project, warnings: list[str]) -> None:
    project.groove_color_enabled = bool(data.get("groove_color_enabled", True))
    depth = data.get("groove_color_depth_mm", project.groove_color_depth_mm)
    try:
        depth = float(depth)
    except (TypeError, ValueError):
        depth = project.groove_color_depth_mm
    if depth < 0:
        warnings.append(f"clamped negative groove_color_depth_mm ({depth}) to 0")
        depth = 0.0
    project.groove_color_depth_mm = depth


# --- v1 migration --------------------------------------------------------


def _migrate_v1_colors(data: dict, project: Project, warnings: list[str]) -> None:
    """Convert v1 raw-RGB colors into a palette + references on ``project``."""
    grid = project.grid
    cols, rows = grid.cols, grid.rows

    # Slot 0 = the v1 default fill, so v1 "untouched" hexes map to DEFAULT cleanly.
    palette = Palette([PaletteColor(1, DEFAULT_COLOR, "Default", ColorSource.BUILTIN)], next_id=2)
    rgb_to_id: dict[tuple[int, int, int], int] = {DEFAULT_COLOR: DEFAULT_REF}

    def ensure(rgb: tuple[int, int, int]) -> int:
        if rgb in rgb_to_id:
            return rgb_to_id[rgb]
        cid = palette.add(rgb, f"Color {len(palette) + 1}")
        rgb_to_id[rgb] = cid
        return cid

    colors_raw = data.get("colors")
    walls_raw = data.get("wall_colors")
    face_ref = np.full((cols, rows), DEFAULT_REF, dtype=np.int64)
    wall_ref = np.full((cols, rows), INHERIT_REF, dtype=np.int64)
    bad = 0

    for c in range(cols):
        for r in range(rows):
            rgb = _safe_hex(colors_raw, c, r, default=DEFAULT_COLOR)
            if rgb is None:
                bad += 1
                rgb = DEFAULT_COLOR
            if rgb != DEFAULT_COLOR:
                face_ref[c, r] = ensure(rgb)
            wall = _safe_hex(walls_raw, c, r, default=None)
            if wall is not None:
                wall_ref[c, r] = ensure(wall)

    groove_hex = data.get("groove_color")
    if groove_hex is not None:
        try:
            project.groove_ref = ensure(hex_to_rgb(groove_hex))
        except (TypeError, ValueError):
            project.groove_ref = ensure(DEFAULT_GROOVE_COLOR)
    else:
        project.groove_ref = DEFAULT_REF

    project.palette = palette
    project.face_ref = face_ref
    project.wall_ref = wall_ref
    _load_groove_settings(data, project, warnings)
    if bad:
        warnings.append(f"repaired {bad} invalid hex color(s) during migration")
    warnings.append(f"migrated v1 project to palette format ({len(palette)} colors)")


def _safe_hex(raw, c, r, *, default):
    """Parse ``raw[c][r]`` as ``#RRGGBB`` -> rgb tuple, or ``default`` on any failure/None."""
    if raw is None:
        return default
    try:
        cell = raw[c][r]
    except (IndexError, TypeError, KeyError):
        return default
    if cell is None:
        return default if default is not None else None
    try:
        return hex_to_rgb(cell)
    except (TypeError, ValueError):
        return default
