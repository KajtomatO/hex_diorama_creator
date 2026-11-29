"""3MF color import: reading filament/material colors and the per-color merge."""

import json
import zipfile

from hexdio.editing import EditingEngine
from hexdio.io import export_3mf, merge_colors_from_3mf, read_3mf_colors
from hexdio.model import ColorSource, GridSize, Project


class _FakeSession:
    """Minimal session stand-in for the merge (no Qt widgets needed)."""

    def __init__(self, project):
        self.project = project
        self.engine = EditingEngine(project)


def _write_zip(path, files: dict[str, str]):
    with zipfile.ZipFile(path, "w") as zf:
        for name, content in files.items():
            zf.writestr(name, content)


# --- reading sources -----------------------------------------------------


def test_reads_prusaslicer_filament_colour(tmp_path):
    out = tmp_path / "ps.3mf"
    _write_zip(
        out,
        {
            "Metadata/Slic3r_PE.config": "; generated\nfilament_colour = #FF8000;#3030FF;#10A010\n",
            "3D/3dmodel.model": "<model/>",
        },
    )
    colors = read_3mf_colors(out)
    assert [c.rgb for c in colors] == [(0xFF, 0x80, 0x00), (0x30, 0x30, 0xFF), (0x10, 0xA0, 0x10)]
    assert [c.slot for c in colors] == [0, 1, 2]  # extruder order preserved


def test_reads_bambu_orca_json_filament_colour(tmp_path):
    out = tmp_path / "bambu.3mf"
    payload = json.dumps({"filament_colour": ["#FFFFFF", "#000000", "#FF0000"]})
    _write_zip(out, {"Metadata/project_settings.config": payload, "3D/3dmodel.model": "<model/>"})
    colors = read_3mf_colors(out)
    assert [c.rgb for c in colors] == [(255, 255, 255), (0, 0, 0), (255, 0, 0)]
    assert [c.slot for c in colors] == [0, 1, 2]


def test_reads_colors_from_our_own_export(tmp_path):
    p = Project(GridSize(2, 2))
    white = p.add_color((255, 255, 255), "W")
    p.set_face_ref((0, 0), white)
    out = tmp_path / "core.3mf"
    export_3mf(p, out)

    colors = read_3mf_colors(out)
    rgbs = {c.rgb for c in colors}
    assert (255, 255, 255) in rgbs  # painted color present
    assert p.palette.default_color().rgb in rgbs


# --- merge ---------------------------------------------------------------


def test_merge_keeps_used_drops_unused_appends_imported(tmp_path):
    project = Project(GridSize(3, 3))
    used = project.add_color((1, 2, 3), "Used")
    project.set_face_ref((0, 0), used)  # in use -> kept
    unused = project.add_color((9, 9, 9), "Unused")  # not on any hex -> dropped

    out = tmp_path / "src.3mf"
    _write_zip(
        out,
        {
            "Metadata/Slic3r_PE.config": "filament_colour = #112233;#445566\n",
            "3D/3dmodel.model": "<model/>",
        },
    )
    session = _FakeSession(project)
    result = merge_colors_from_3mf(session, out)

    palette = project.palette
    assert palette.contains(used)  # painted color kept
    assert not palette.contains(unused)  # unused dropped (along with unused builtins)
    # imported colors added and marked IMPORTED with their slot
    imported = [c for c in palette.ordered() if c.source is ColorSource.IMPORTED]
    assert {c.rgb for c in imported} == {(0x11, 0x22, 0x33), (0x44, 0x55, 0x66)}
    assert sorted(c.import_index for c in imported) == [0, 1]
    assert result.added == 2
    assert result.removed >= 1  # at least the named unused; starter builtins too


def test_merge_is_single_undo_step(tmp_path):
    project = Project(GridSize(2, 2))
    project.add_color((9, 9, 9), "Unused")
    out = tmp_path / "src.3mf"
    _write_zip(out, {"Metadata/Slic3r_PE.config": "filament_colour = #112233\n"})
    session = _FakeSession(project)

    before = session.engine.undo_stack.count()
    merge_colors_from_3mf(session, out)
    assert session.engine.undo_stack.count() == before + 1  # one macro


def test_merge_keeps_default_even_if_unused(tmp_path):
    project = Project(GridSize(2, 2))  # nothing painted -> all DEFAULT
    default_id = project.palette.default_color().id
    out = tmp_path / "src.3mf"
    _write_zip(out, {"Metadata/Slic3r_PE.config": "filament_colour = #112233\n"})
    session = _FakeSession(project)
    merge_colors_from_3mf(session, out)
    assert project.palette.contains(default_id)  # default (slot 0) never dropped


def test_export_then_read_round_trip_slots(tmp_path):
    project = Project(GridSize(2, 2))
    white = project.add_color((255, 255, 255), "White", ColorSource.IMPORTED, import_index=0)
    project.set_face_ref((0, 0), white)
    out = tmp_path / "rt.3mf"
    export_3mf(project, out)

    colors = read_3mf_colors(out)
    # the imported white is exported on slot 0 and read back on slot 0
    assert colors[0].rgb == (255, 255, 255)
    assert colors[0].slot == 0
