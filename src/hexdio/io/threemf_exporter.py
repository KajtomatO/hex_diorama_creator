"""Colored 3MF export in PrusaSlicer's native multi-material layout.

PrusaSlicer does **not** read core-spec ``<basematerials>`` as per-triangle color. It
represents a multi-color object as one mesh split into **volumes** (contiguous triangle
ranges), each assigned an extruder in ``Metadata/Slic3r_PE_model.config``, with the
printer/extruder definitions in ``Metadata/Slic3r_PE.config``. We emit exactly that.

Two modes:

- **Template** (``template`` given — the ``.3mf`` colors were imported from) — copy the
  source project verbatim and replace only the geometry (``3D/3dmodel.model``) and the
  per-volume extruder map (``Metadata/Slic3r_PE_model.config``). This keeps the source's
  printer profile, filament colors, and full-spectrum **virtual extruders**, so painted
  imported colors land back on their original extruder slots (``import_index + 1``). This
  is the only way virtual/MMU "color-mixing" extruders survive the round-trip.
- **Standalone** (no template) — write a minimal project: one object grouped by color,
  ``<volume>`` per color with ``extruder = 1..N``, and ``extruder_colour`` /
  ``filament_colour`` listing the colors. The user picks a multi-material printer.

The mesh is the display mesh — a soup of per-hex solids (``body_count > 1``); the slicer
unions it on import. Units are mm, Z-up, resting on the plate. Stdlib only.
"""

from __future__ import annotations

import zipfile
from dataclasses import dataclass
from pathlib import Path
from xml.sax.saxutils import quoteattr

import numpy as np

from hexdio.geometry import GeometryError, build_colored_export
from hexdio.model import Project

from .stl_exporter import ExportError

__all__ = ["Export3MFResult", "export_3mf"]


@dataclass(frozen=True)
class Export3MFResult:
    """Summary of a successful colored 3MF export, for the UI status/message."""

    path: Path
    triangle_count: int
    material_count: int  # palette colors emitted as extruders
    size_mm: tuple[float, float, float]
    body_count: int  # > 1 -> the slicer unions the per-hex solids on import


_CONTENT_TYPES = (
    '<?xml version="1.0" encoding="UTF-8"?>'
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    '<Default Extension="rels"'
    ' ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
    '<Default Extension="model"'
    ' ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>'
    "</Types>"
)

_RELS = (
    '<?xml version="1.0" encoding="UTF-8"?>'
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    '<Relationship Id="rel0" Target="/3D/3dmodel.model"'
    ' Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>'
    "</Relationships>"
)

_MODEL_TEMPLATE = (
    '<?xml version="1.0" encoding="UTF-8"?>'
    '<model unit="millimeter" xml:lang="en-US"'
    ' xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"'
    ' xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06">'
    '<metadata name="slic3rpe:Version3mf">1</metadata>'
    "<resources>"
    '<object id="1" type="model"><mesh>'
    "<vertices>{vertices}</vertices>"
    "<triangles>{triangles}</triangles>"
    "</mesh></object>"
    "</resources>"
    '<build><item objectid="1"/></build>'
    "</model>"
)


def export_3mf(
    model: Project, path: str | Path, template: str | Path | None = None
) -> Export3MFResult:
    """Write ``model`` to a colored ``.3mf`` (PrusaSlicer layout) at ``path``.

    If ``template`` is an existing ``.3mf`` (the file colors were imported from), reuse
    it so its printer profile and virtual extruders are preserved. Raises
    :class:`ExportError` if the geometry can't be built or is empty.
    """
    path = Path(path)
    try:
        data = build_colored_export(model)
    except GeometryError as exc:
        raise ExportError(f"cannot export 3MF: {exc}") from exc
    if len(data.faces) == 0:
        raise ExportError("nothing to export (empty mesh)")

    template_path = Path(template) if template else None
    use_template = template_path is not None and template_path.is_file()

    # Group triangles by material so each color is a contiguous volume range.
    order = np.argsort(data.face_material, kind="stable")
    faces = data.faces[order]
    mats = data.face_material[order]
    ranges = _volume_ranges(mats)  # (material_index, firstid, lastid)

    extruders = _assign_extruders(
        data.materials, data.material_import_slots, preserve_slots=use_template
    )
    volumes = [(extruders[m], first, last, _name(data.names, m)) for m, first, last in ranges]
    model_xml = _model_xml(data.vertices, faces)
    object_config = _object_config(model.name, volumes)

    path.parent.mkdir(parents=True, exist_ok=True)
    if use_template:
        _write_with_template(template_path, path, model_xml, object_config)
    else:
        _write_standalone(path, model_xml, object_config, data.materials, extruders)

    verts = data.vertices
    size = (
        float(verts[:, 0].max() - verts[:, 0].min()),
        float(verts[:, 1].max() - verts[:, 1].min()),
        float(verts[:, 2].max() - verts[:, 2].min()),
    )
    return Export3MFResult(
        path=path,
        triangle_count=len(data.faces),
        material_count=len(data.materials),
        size_mm=size,
        body_count=data.body_count,
    )


# --- internals -----------------------------------------------------------


def _name(names: list[str], index: int) -> str:
    return names[index] if index < len(names) else f"Color {index + 1}"


def _assign_extruders(
    materials: list[tuple[int, int, int]],
    import_slots: list[int | None],
    *,
    preserve_slots: bool,
) -> list[int]:
    """Per-material extruder number.

    Template mode pins imported colors to ``import_index + 1`` (their source extruder) and
    maps each non-imported color to its **nearest imported extruder** (by RGB), so every
    extruder is one the reused printer profile actually defines. Standalone mode numbers
    all colors ``1..N`` in order so ``extruder_colour`` lines up.
    """
    if not preserve_slots:
        return list(range(1, len(materials) + 1))
    extruders: list[int] = [0] * len(materials)
    imported = [(materials[i], slot + 1) for i, slot in enumerate(import_slots) if slot is not None]
    for i, slot in enumerate(import_slots):
        if slot is not None:
            extruders[i] = slot + 1
        elif imported:
            extruders[i] = min(imported, key=lambda t: _rgb_dist(materials[i], t[0]))[1]
        else:
            extruders[i] = 1
    return extruders


def _rgb_dist(a: tuple[int, int, int], b: tuple[int, int, int]) -> int:
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2


def _write_standalone(path, model_xml, object_config, materials, extruders) -> None:
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", _CONTENT_TYPES)
        zf.writestr("_rels/.rels", _RELS)
        zf.writestr("3D/3dmodel.model", model_xml)
        zf.writestr("Metadata/Slic3r_PE_model.config", object_config)
        zf.writestr("Metadata/Slic3r_PE.config", _print_config(materials))


def _write_with_template(template: Path, path: Path, model_xml: str, object_config: str) -> None:
    """Copy ``template`` verbatim, replacing only the geometry and the volume->extruder map."""
    with zipfile.ZipFile(template) as src:
        entries = [(item.filename, src.read(item.filename)) for item in src.infolist()]
    replacements = {
        "3D/3dmodel.model": model_xml.encode("utf-8"),
        "Metadata/Slic3r_PE_model.config": object_config.encode("utf-8"),
    }
    seen: set[str] = set()
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zf:
        for name, payload in entries:
            if name == "Metadata/thumbnail.png":
                continue  # the template's preview would mislead
            zf.writestr(name, replacements.get(name, payload))
            seen.add(name)
        for name, payload in replacements.items():
            if name not in seen:
                zf.writestr(name, payload)


def _volume_ranges(mats: np.ndarray) -> list[tuple[int, int, int]]:
    """Contiguous ``(material_index, firstid, lastid)`` ranges over sorted materials."""
    volumes: list[tuple[int, int, int]] = []
    n = len(mats)
    i = 0
    while i < n:
        m = int(mats[i])
        j = i
        while j < n and int(mats[j]) == m:
            j += 1
        volumes.append((m, i, j - 1))
        i = j
    return volumes


def _model_xml(vertices: np.ndarray, faces: np.ndarray) -> str:
    verts = "".join(f'<vertex x="{v[0]:.6g}" y="{v[1]:.6g}" z="{v[2]:.6g}"/>' for v in vertices)
    triangles = "".join(
        f'<triangle v1="{int(f[0])}" v2="{int(f[1])}" v3="{int(f[2])}"/>' for f in faces
    )
    return _MODEL_TEMPLATE.format(vertices=verts, triangles=triangles)


def _object_config(name: str, volumes: list[tuple[int, int, int, str]]) -> str:
    """``volumes`` are ``(extruder, firstid, lastid, name)`` tuples."""
    parts = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        "<config>",
        ' <object id="1" instances_count="1">',
        f'  <metadata type="object" key="name" value={quoteattr(name)}/>',
    ]
    for extruder, first, last, vol_name in volumes:
        parts += [
            f'  <volume firstid="{first}" lastid="{last}">',
            f'   <metadata type="volume" key="name" value={quoteattr(vol_name)}/>',
            '   <metadata type="volume" key="volume_type" value="ModelPart"/>',
            f'   <metadata type="volume" key="extruder" value="{extruder}"/>',
            "  </volume>",
        ]
    parts += [" </object>", "</config>"]
    return "\n".join(parts)


def _print_config(materials: list[tuple[int, int, int]]) -> str:
    colors = ";".join(f"#{r:02X}{g:02X}{b:02X}" for r, g, b in materials)
    # PrusaSlicer writes config lines as "; key = value".
    return f"; extruder_colour = {colors}\n; filament_colour = {colors}\n"
