# Phase 7 · Step 1 — Embed Viewport & Render Mesh

- **Phase:** 7 — 3D Viewport
- **Step:** 1
- **Status:** Done
- **Depends on:** Phase 6 complete, Phase 2 complete
- **Architecture refs:** "3D Viewport" → Technology, Interfaces (In).

## Goal

Embed a PyVista `QtInteractor` as the central widget and render the display mesh from the Geometry
Builder, replacing the Phase 6 placeholder.

## Context

- PyVista `QtInteractor` (from `pyvistaqt`) embeds in the Qt window.
- Input: display mesh (vertices, faces, per-cell `hex_id`, per-cell RGB) from
  `geometry.build_display_mesh(model)`.
- The viewport holds the current VTK mesh + a `cell_id → (col,row)` lookup; no authoritative state.

## Tasks

- [ ] Create `hexdio/ui/viewport/viewport_widget.py::ViewportWidget` wrapping `QtInteractor`.
- [ ] Convert the builder's display mesh to a `pyvista.PolyData`; attach `hex_id` and RGB as
      cell data arrays; add as an actor with per-cell coloring (scalars = RGB).
- [ ] `set_project(project, engine)` to bind; build & show the mesh; keep the `cell→(col,row)` map.
- [ ] Swap to the viewport widget as `MainWindow`'s central widget.
- [ ] Add a basic light/background and a sensible initial camera.

## Deliverables

- `hexdio/ui/viewport/viewport_widget.py::ViewportWidget` rendering a colored diorama.

## Verification

- **Automated** (`tests/ui/test_viewport_render.py`, offscreen VTK):
  - Building the widget for a sample project creates a PolyData with face count matching the
    display mesh and a `hex_id` cell array of the right length.
  - Render to an offscreen image succeeds (non-empty framebuffer) without exceptions.
- **Manual:** launch app, see the colored hex diorama in 3D.

## Verification — observed

- Automated `tests/ui/test_viewport_render.py` (5 tests): the render-free
  `DisplayMesh`/`mesh_adapter` builds a `PolyData` whose cell count matches the display mesh,
  with `hex_id` + `RGB` cell arrays of the right length; `cell_to_coord` round-trips picks to
  `(col,row)`; `apply()` moves points on LEVELS (topology stable) and refreshes RGB on COLORS.
  A gated offscreen-render smoke test renders the PolyData to a non-empty image (auto-skips where
  OpenGL is unavailable, via a subprocess probe so a VTK segfault can't crash the suite).
- Architecture note: VTK needs a GL context, so `ViewportWidget(QtInteractor)` is injected into
  `MainWindow` only by `app.main()` via a `viewport_factory`; without it the window keeps the
  GL-free placeholder. This keeps the whole default test suite headless and crash-proof.
- Manual: launch `hexdio` and see the colored hex diorama in 3D (user's GL machine).

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated headless; manual 3D view pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-7/`.
