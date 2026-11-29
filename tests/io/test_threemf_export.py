"""Colored 3MF export: PrusaSlicer multi-volume layout (config + per-volume extruder)."""

import re
import xml.etree.ElementTree as ET
import zipfile

import pytest

from hexdio.geometry import build_colored_export
from hexdio.io import ExportError, export_3mf
from hexdio.model import ColorSource, GridSize, Project

_CORE = "{http://schemas.microsoft.com/3dmanufacturing/core/2015/02}"


def _read(path, name):
    with zipfile.ZipFile(path) as zf:
        return zf.read(name).decode("utf-8")


def _painted_project():
    p = Project(GridSize(3, 3))
    red = p.add_color((200, 30, 30), "Red")
    p.set_face_ref((1, 1), red)
    return p, red


def test_writes_prusaslicer_package(tmp_path):
    p, _ = _painted_project()
    out = tmp_path / "d.3mf"
    export_3mf(p, out)
    with zipfile.ZipFile(out) as zf:
        names = set(zf.namelist())
    assert {"[Content_Types].xml", "_rels/.rels", "3D/3dmodel.model"} <= names
    assert "Metadata/Slic3r_PE_model.config" in names
    assert "Metadata/Slic3r_PE.config" in names


def test_config_lists_extruder_colours_in_export_order(tmp_path):
    p, _ = _painted_project()
    out = tmp_path / "d.3mf"
    export_3mf(p, out)
    cfg = _read(out, "Metadata/Slic3r_PE.config")
    data = build_colored_export(p)
    expected = ";".join(f"#{r:02X}{g:02X}{b:02X}" for r, g, b in data.materials)
    assert f"extruder_colour = {expected}" in cfg
    assert f"filament_colour = {expected}" in cfg


def test_model_config_has_one_volume_per_used_color_with_extruder(tmp_path):
    p, _ = _painted_project()
    out = tmp_path / "d.3mf"
    export_3mf(p, out)
    cfg = _read(out, "Metadata/Slic3r_PE_model.config")
    data = build_colored_export(p)
    # one <volume> per material, each with an extruder index 1..N
    extruders = [int(m) for m in re.findall(r'key="extruder" value="(\d+)"', cfg)]
    assert extruders == list(range(1, len(data.materials) + 1))
    # volumes tile the whole triangle range contiguously
    ranges = [(int(a), int(b)) for a, b in re.findall(r'firstid="(\d+)" lastid="(\d+)"', cfg)]
    assert ranges[0][0] == 0
    assert ranges[-1][1] == len(data.faces) - 1
    for (_, prev_last), (next_first, _) in zip(ranges, ranges[1:], strict=False):
        assert next_first == prev_last + 1


def test_triangles_grouped_by_material_match_count(tmp_path):
    p, _ = _painted_project()
    out = tmp_path / "d.3mf"
    export_3mf(p, out)
    root = ET.fromstring(_read(out, "3D/3dmodel.model"))
    tris = root.findall(f".//{_CORE}triangle")
    verts = root.findall(f".//{_CORE}vertex")
    data = build_colored_export(p)
    assert len(tris) == len(data.faces)
    assert len(verts) == len(data.vertices)
    zs = [float(v.get("z")) for v in verts]
    assert min(zs) == 0.0


def test_imported_color_maps_to_first_extruder(tmp_path):
    p = Project(GridSize(2, 2))
    white = p.add_color((255, 255, 255), "White", ColorSource.IMPORTED, import_index=0)
    p.set_face_ref((0, 0), white)
    out = tmp_path / "d.3mf"
    export_3mf(p, out)
    cfg = _read(out, "Metadata/Slic3r_PE.config")
    # imported color is exported first -> extruder 1 is white
    assert "extruder_colour = #FFFFFF" in cfg


def test_template_reuse_preserves_files_and_imported_extruder(tmp_path):
    # a fake imported "project": extra metadata files + a config to preserve
    template = tmp_path / "src.3mf"
    with zipfile.ZipFile(template, "w") as zf:
        zf.writestr("[Content_Types].xml", "<Types/>")
        zf.writestr("_rels/.rels", "<Relationships/>")
        zf.writestr("3D/3dmodel.model", "<model/>")  # replaced on export
        zf.writestr("Metadata/Slic3r_PE.config", "; printer_settings_id = MyPrinter\n")
        zf.writestr("Metadata/Prusa_Slicer_full_spectrum.json", '{"virtual_extruders": []}')
        zf.writestr("Metadata/thumbnail.png", b"PNGDATA")

    p = Project(GridSize(2, 2))
    white = p.add_color((255, 255, 255), "White", ColorSource.IMPORTED, import_index=2)
    p.set_face_ref((0, 0), white)
    out = tmp_path / "out.3mf"
    export_3mf(p, out, template=template)

    with zipfile.ZipFile(out) as zf:
        names = set(zf.namelist())
        cfg_kept = zf.read("Metadata/Slic3r_PE.config").decode()
        model_replaced = zf.read("3D/3dmodel.model").decode()
        mcfg = zf.read("Metadata/Slic3r_PE_model.config").decode()
    # source printer + full-spectrum kept; thumbnail dropped; geometry replaced
    assert "MyPrinter" in cfg_kept
    assert "Metadata/Prusa_Slicer_full_spectrum.json" in names
    assert "Metadata/thumbnail.png" not in names
    assert "<vertices>" in model_replaced
    # the imported white (import_index 2) keeps its source extruder slot (3)
    assert 'key="extruder" value="3"' in mcfg


def test_empty_mesh_raises(tmp_path, monkeypatch):
    p, _ = _painted_project()
    import numpy as np

    from hexdio.geometry.builder import ColoredExport

    def _empty(_project):
        return ColoredExport(
            vertices=np.zeros((0, 3)),
            faces=np.zeros((0, 3), dtype=np.int64),
            materials=[(0, 0, 0)],
            names=["X"],
            material_import_slots=[None],
            face_material=np.zeros((0,), dtype=np.int64),
            body_count=0,
        )

    monkeypatch.setattr("hexdio.io.threemf_exporter.build_colored_export", _empty)
    with pytest.raises(ExportError):
        export_3mf(p, tmp_path / "empty.3mf")
