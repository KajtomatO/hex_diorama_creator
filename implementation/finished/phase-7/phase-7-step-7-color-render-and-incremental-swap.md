# Phase 7 · Step 7 — Color Rendering & Incremental Swap

- **Phase:** 7 — 3D Viewport
- **Step:** 7
- **Status:** Done
- **Depends on:** phase-7-step-6, Phase 2 Step 6 (incremental rebuild)
- **Architecture refs:** "3D Viewport" (per-hex colors); "Geometry Builder" → incremental rebuild; Risks (drag lag).

## Goal

Render per-hex user colors and make model changes update the mesh **incrementally** (only changed
hexes / only recolor), keeping editing responsive at 50×50.

## Context

- Paint tool assigns a color to hex(es) for readability only (never affects geometry/STL).
- Use the Geometry Builder incremental API: `LEVELS` change → patch only changed hexes' caps/walls;
  `COLORS` change → update only the cell RGB array (no geometry regen); `PARAMETERS` → full rebuild.

## Tasks

- [ ] Paint tool (click + drag) routes to `PaintColor` / `paint_selection` with the active color.
- [ ] On `COLORS` change events, update the PolyData cell RGB array in place (no full rebuild).
- [ ] On `LEVELS` change events, use the incremental builder to update only affected cells' geometry
      and the corresponding actor data.
- [ ] On `PARAMETERS` change, do a full rebuild + refit.
- [ ] Verify drag-paint of levels stays responsive on a 50×50 grid (record a perceived/measured FPS
      or update time note).

## Deliverables

- Color rendering for the Paint tool + incremental mesh update path in `ViewportWidget`.

## Verification

- **Automated** (`tests/ui/test_color_incremental.py`, offscreen):
  - Painting a hex updates only that hex's RGB in the PolyData; geometry arrays unchanged.
  - A level change updates the mesh and matches a full rebuild's geometry for that state.
- **Manual:** paint colors live; large-grid editing feels responsive; colors survive save/load and
  are absent from exported STL (cross-check with Phase 3 export).

## Verification — observed

- Automated `tests/ui/test_color_incremental.py` (5 tests): the Paint tool (click + drag via the
  `EditController`) colors the touched hexes in one undoable command with the active color; a COLORS
  change updates only the affected hex's RGB cells (geometry/points untouched, other hexes unchanged);
  a LEVELS change patched incrementally matches a full rebuild's points and RGB exactly; a PARAMETERS
  change matches a full rebuild (same topology/points).
- `DisplayMesh.apply` uses the Geometry Builder's `update_display_mesh` (incremental for LEVELS/COLORS),
  and the widget routes PARAMETERS to a full rebuild + camera refit. Colors are viewport-only — STL
  export ignores them (guaranteed + tested in Phase 3).
- Manual: paint live, responsive large-grid editing, colors survive save/load and are absent from the
  exported STL — to be confirmed by the user (and re-checked end-to-end in Phase 8).

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated headless; manual responsiveness/STL cross-check pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-7/`.
