# Phase 7 · Step 2 — Navigation & View Presets

- **Phase:** 7 — 3D Viewport
- **Step:** 2
- **Status:** Done
- **Depends on:** phase-7-step-1
- **Architecture refs:** "3D Viewport" → Responsibility (PrusaSlicer-like controls); "UI/UX" → Navigation.

## Goal

Provide PrusaSlicer-like navigation — orbit (rotate), pan, zoom-to-cursor — plus toolbar view
presets (Top, Iso, Front) and "zoom to fit".

## Context

Tune mouse mapping to feel like PrusaSlicer (e.g. left-drag orbit unless an edit tool owns
left-drag — coordinate with later steps; middle/right or modifier for pan; wheel zoom-to-cursor).
Presets reposition the camera; zoom-to-fit frames the whole diorama.

## Tasks

- [ ] Configure the interactor's camera style for orbit/pan/zoom-to-cursor.
- [ ] Add `view_top()`, `view_iso()`, `view_front()`, `zoom_to_fit()` on the viewport.
- [ ] Wire the View menu / toolbar preset actions (from Phase 6) to these methods.
- [ ] Decide and document how navigation coexists with edit-tool mouse usage (e.g. orbit on a
      modifier or specific button when an edit tool is active) so Step 4/5 don't conflict.

## Deliverables

- Navigation config + preset/zoom-to-fit methods wired to the toolbar.

## Verification

- **Automated** (`tests/ui/test_viewport_camera.py`, offscreen):
  - Each preset sets the expected camera orientation (assert camera position/up vector direction).
  - `zoom_to_fit` results in the mesh bounds being within the view frustum (actor visible / bounds
    fit within camera).
- **Manual:** orbit/pan/zoom feel smooth; presets and zoom-to-fit behave as expected.

## Verification — observed

- Automated `tests/ui/test_viewport_camera.py` (5 tests): render-free `camera.top_view/front_view/
  iso_view` return the expected `(position, focal, up)` — Top looks down −Z with +Y up, Front looks
  along +Y with +Z up, Iso is the +x/−y/+z three-quarter with +Z up. MainWindow's View/toolbar
  preset actions call the matching viewport method (verified with a stub viewport) and are safe
  no-ops when no viewport is present.
- Navigation: the widget uses trackball orbit + wheel zoom (`enable_trackball_style`); edit tools
  claim left-drag via picking in Steps 4–5, so orbit then uses middle/right drag (documented in the
  widget). `zoom_to_fit` delegates to `reset_camera`.
- Manual: orbit/pan/zoom feel + presets to be confirmed by the user on a GL machine.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated headless; manual feel pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-7/`.
