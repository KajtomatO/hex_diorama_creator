"""Import colors from a 3MF into a project's palette.

"Extruder colors" live in several places; we look in priority order:

1. **PrusaSlicer full spectrum** — ``Metadata/Prusa_Slicer_full_spectrum.json`` lists
   every ``physical_extruders`` **and** ``virtual_extruders`` entry with an ``id`` and
   ``color``. This is the complete list (incl. the MMU "virtual" extruders the user
   sees), so it wins when present.
2. **Slicer config** — ``Metadata/Slic3r_PE.config`` (PrusaSlicer/SuperSlicer) holds
   ``extruder_colour = #…;#…`` (the per-extruder display colors) and
   ``filament_colour = …`` (often all the same filament default). We take whichever has
   more distinct colors. Bambu/Orca ``Metadata/project_settings.config`` is JSON with
   ``"filament_colour": [...]``.
3. **Core 3MF** ``<basematerials>`` ``displaycolor`` (incl. our own export).

Each imported color records its source **slot** (extruder/material index), which becomes
the palette entry's ``import_index`` and pins its *export* slot regardless of palette
position. Stdlib only (``zipfile`` + ``xml`` + ``json`` + a regex).

The merge rule (per the Phase 9 plan): keep colors currently used by a hex (and the
default), drop the rest, and append the imported colors (deduped, marked IMPORTED) — all
as a single undo step.
"""

from __future__ import annotations

import json
import re
import zipfile
from dataclasses import dataclass
from pathlib import Path
from xml.etree import ElementTree as ET

from hexdio.model import DEFAULT_REF, ColorSource

from .persistence import hex_to_rgb

__all__ = ["ImportedColor", "ImportColorsResult", "read_3mf_colors", "merge_colors_from_3mf"]

RGB = tuple[int, int, int]


@dataclass(frozen=True)
class ImportedColor:
    rgb: RGB
    name: str
    slot: int  # source extruder/material index -> PaletteColor.import_index


@dataclass(frozen=True)
class ImportColorsResult:
    imported: int  # colors found in the file
    added: int  # new palette entries created
    removed: int  # unused palette entries dropped


def read_3mf_colors(path: str | Path) -> list[ImportedColor]:
    """Return the ordered, de-duplicated colors from a 3MF, each with its source slot.

    Looks for the PrusaSlicer full-spectrum extruder list, then slicer config colors,
    then core base materials. Raises ``OSError``/``ValueError`` on an unreadable file.
    """
    path = Path(path)
    with zipfile.ZipFile(path) as zf:
        names = zf.namelist()
        full = _full_spectrum(zf, names)
        if full:
            return _dedup(full)
        hexes = _config_colours(zf, names) or _basematerials_colours(zf, names)
    return _dedup(
        ImportedColor(rgb, f"Filament {i + 1}", i) for i, rgb in enumerate(_parse_hexes(hexes))
    )


def _parse_hexes(values: list[str]):
    for value in values:
        try:
            yield hex_to_rgb(value.strip()[:7])  # tolerate #RRGGBBAA
        except ValueError:
            continue


def _dedup(colors) -> list[ImportedColor]:
    """Drop entries whose rgb already appeared (keeping the first / its slot)."""
    out: list[ImportedColor] = []
    seen: set[RGB] = set()
    for c in colors:
        if c.rgb not in seen:
            seen.add(c.rgb)
            out.append(c)
    return out


def merge_colors_from_3mf(session, path: str | Path) -> ImportColorsResult:
    """Merge a 3MF's colors into ``session``'s project palette as one undo step.

    Keeps colors used by a hex (and the default/slot 0), removes the rest, then appends
    the imported colors (deduped against survivors), marked IMPORTED with their slot.
    """
    from ..editing.commands import AddColor, RemoveColor

    imported = read_3mf_colors(path)
    project = session.project
    palette = project.palette

    used = _used_ids(project)
    to_remove = [
        c.id
        for i, c in enumerate(palette.ordered())
        if i != 0 and c.id not in used  # never the default (slot 0)
    ]
    existing_rgbs = {c.rgb for c in palette.ordered()}
    to_add = [c for c in imported if c.rgb not in existing_rgbs]

    stack = session.engine.undo_stack
    stack.beginMacro(f"Import colors from {Path(path).name}")
    for color_id in to_remove:
        session.engine.push(RemoveColor(project, color_id))
    for c in to_add:
        session.engine.push(
            AddColor(project, c.rgb, c.name, ColorSource.IMPORTED, import_index=c.slot)
        )
    stack.endMacro()

    # Remember the source so a colored export can reuse it as a template (preserving the
    # printer profile and virtual extruders).
    if hasattr(session, "imported_3mf_template"):
        session.imported_3mf_template = Path(path)

    return ImportColorsResult(imported=len(imported), added=len(to_add), removed=len(to_remove))


# --- internals -----------------------------------------------------------


def _used_ids(project) -> set[int]:
    ids = {int(v) for v in project.face_ref.ravel()}
    ids |= {int(v) for v in project.wall_ref.ravel()}
    ids.add(int(project.groove_ref))
    ids.discard(DEFAULT_REF)
    return ids


def _full_spectrum(zf: zipfile.ZipFile, names: list[str]) -> list[ImportedColor]:
    """PrusaSlicer ``full_spectrum.json``: physical + virtual extruders, ordered by id."""
    name = next((n for n in names if n.endswith("full_spectrum.json")), None)
    if name is None:
        return []
    try:
        data = json.loads(zf.read(name).decode("utf-8", "ignore"))
    except (KeyError, ValueError):
        return []
    if not isinstance(data, dict):
        return []
    entries = []
    for key, label in (("physical_extruders", "Extruder"), ("virtual_extruders", "Virtual")):
        for item in data.get(key, []) or []:
            if not isinstance(item, dict) or "color" not in item:
                continue
            entries.append((item.get("id", 0), item["color"], label))
    out: list[ImportedColor] = []
    for slot, (eid, color, label) in enumerate(sorted(entries, key=lambda e: e[0])):
        try:
            rgb = hex_to_rgb(str(color).strip()[:7])
        except ValueError:
            continue
        out.append(ImportedColor(rgb, f"{label} {eid}", slot))
    return out


def _config_colours(zf: zipfile.ZipFile, names: list[str]) -> list[str]:
    """Slicer config colors: prefer the key with the most distinct values."""
    best: list[str] = []
    for name in names:
        low = name.lower()
        if not low.startswith("metadata/") or "config" not in low:
            continue
        try:
            text = zf.read(name).decode("utf-8", "ignore")
        except KeyError:
            continue
        candidates: list[list[str]] = []
        # Bambu/Orca JSON: "filament_colour": ["#FFFFFF", ...]
        if name.endswith(".json") or '"filament_colour"' in text:
            candidates.append(_json_list(text, "filament_colour"))
        # PrusaSlicer ini-like (lines may be prefixed "; "): extruder_colour / filament_colour
        for key in ("extruder_colour", "filament_colour"):
            match = re.search(rf"{key}\s*=\s*(.+)", text)
            if match:
                candidates.append([v.strip() for v in match.group(1).split(";") if v.strip()])
        for cand in candidates:
            if len({c.upper() for c in cand}) > len({c.upper() for c in best}):
                best = cand
    return best


def _json_list(text: str, key: str) -> list[str]:
    try:
        data = json.loads(text)
    except ValueError:
        return []
    value = data.get(key) if isinstance(data, dict) else None
    return [str(v) for v in value] if isinstance(value, list) else []


def _basematerials_colours(zf: zipfile.ZipFile, names: list[str]) -> list[str]:
    model = next((n for n in names if n.endswith("3dmodel.model")), None)
    if model is None:
        return []
    try:
        root = ET.fromstring(zf.read(model))
    except (KeyError, ET.ParseError):
        return []
    colours: list[str] = []
    for base in root.iter():
        if base.tag.endswith("}base") or base.tag == "base":
            color = base.get("displaycolor")
            if color:
                colours.append(color)
    return colours
