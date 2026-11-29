# Phase 9 · Step 6 — Colored 3MF Export

- **Phase:** 9 — Palette-Based Color System + Colored 3MF Export/Import
- **Step:** 6
- **Status:** Planned
- **Depends on:** Step 3 (`build_colored_export`).
- **Architecture refs:** "I/O layer"; `io/stl_exporter.py` (sibling); Phase 8 packaging.

## Goal

Write a colored `.3mf` whose **base materials = palette entries in order**, so a slicer maps extruder
N to palette slot N. Add an `Export 3MF (color)…` action next to `Export STL…` (STL untouched).

## Context

A `.3mf` is an OPC (zip) package. Core-spec `<basematerials>` with `displaycolor`, plus per-triangle
`pid`/`p1`, is the portable encoding PrusaSlicer/Orca/Bambu read to create one filament per material
and assign triangles. `build_colored_export` (Step 3) already yields `materials` in **export order**
(imported colors first, pinned to their source `import_index` slots; then non-imported by palette
position), `names`, and a per-face `face_material` index into that list. The mesh is the display mesh:
**not watertight** by
design (the user accepted slicer union/repair on import). Stdlib `zipfile` + XML only — **no new
dependency**; `trimesh` (already bundled) is used only to *read* 3MF in tests.

## Design

New `src/hexdio/io/threemf_exporter.py`:

```python
@dataclass(frozen=True)
class Export3MFResult:
    path: Path
    triangle_count: int
    material_count: int        # == len(palette)
    size_mm: tuple[float,float,float]
    watertight: bool           # expected False; UI shows a repair note

def export_3mf(model: Project, path) -> Export3MFResult:
    data = build_colored_export(model)        # Step 3
    # guard empty mesh -> ExportError
    # 3D/3dmodel.model:
    #   <basematerials id="1"> one <base name=names[i] displaycolor="#RRGGBBFF"/> per material
    #   <object id="2" type="model" pid="1" pindex="0"> mesh
    #     <vertices> from data.vertices  (f"{v:.6g}")
    #     <triangles> each v1/v2/v3 + pid="1" p1=str(data.face_material[i])
    #   <build><item objectid="2"/>
    # write zip: [Content_Types].xml, _rels/.rels, 3D/3dmodel.model
    ...
```

- Material index = **export position** = extruder mapping: imported colors occupy their source
  `import_index` slots (printer-setup compatible, independent of palette order); non-imported colors
  follow. `DEFAULT` faces already resolved to the default entry's export position in Step 3.
- XML-escape static names; build the triangle/vertex bodies with `"".join(...)` (not `+=`).
- Reuse `ExportError` from `stl_exporter`; wrap `GeometryError`.
- OPC boilerplate constants: content types (`…relationships+xml`,
  `…3dmanufacturing-3dmodel+xml`), root rel `Target="/3D/3dmodel.model"`.

UI (`main_window.py`, mirroring `do_export`/`_ask_export_path` at lines 468/581):
- `action_export_3mf` "Export &3MF (color)…" → File menu after `action_export` + toolbar list.
- `_ask_export_3mf_path()` → `getSaveFileName(... "3MF (*.3mf)")`.
- `do_export_3mf()` calls `export_3mf`; success message reports triangles · `material_count` colors ·
  size, plus the not-watertight note when `watertight is False` ("your slicer will union/repair on
  import").

Packaging / release:
- Spec: no change (stdlib writer) — add a one-line comment so reviewers don't hunt for a hidden
  import.
- Version bump (feature → minor, e.g. `1.1.0`) in `__init__.py` + `pyproject.toml`; `CHANGELOG.md`
  entry; add a colored-export line to `RELEASE_CHECKLIST.md` (open in PrusaSlicer, N filaments, colors
  map, slices).

## Tasks

- [ ] `threemf_exporter.py` (`Export3MFResult`, `export_3mf`); export from `io/__init__.py`.
- [ ] `action_export_3mf` + `_ask_export_3mf_path` + `do_export_3mf` (+ menu/toolbar).
- [ ] Version bump + CHANGELOG + checklist + spec comment.

## Verification

- **Automated** (`tests/io/test_threemf_export.py` + `tests/ui/test_export_3mf.py`, headless/offscreen,
  no GL):
  - File is a valid zip with the three parts; model XML parses.
  - `<base>` count == `len(palette)`; `displaycolor`/names follow **export order** (imported by
    `import_index` first, then non-imported by position).
  - `<vertices>`/`<triangles>` counts match; every triangle `pid="1"`, `0 <= p1 < base_count`; min Z
    == 0; a hex painted with an imported color has cap triangles with `p1 == import_index`, unchanged
    after a palette reorder.
  - `trimesh.load(path)` round-trips geometry (triangle count); `material_count == len(palette)`.
  - UI: monkeypatched path → file written + success message; cancel → nothing; `ExportError` →
    `_show_error`.

## Definition of Done

- [ ] All tasks checked.
- [ ] Verification passes (automated; manual PrusaSlicer slice pending user).
- [ ] `Status:` set to `Done`.
- [ ] File moved to `implementation/finished/phase-9/`.
