# Phase 6 · Step 3 — Project Settings Panel

- **Phase:** 6 — GUI Shell
- **Step:** 3
- **Status:** Done
- **Depends on:** phase-6-step-2
- **Architecture refs:** "GUI Shell" (settings panel, read-only grid); Risks (param invalidates geometry).

## Goal

Build the live-editable Project Settings panel: the 5 parameters editable post-creation (pushed
through `ChangeParameter` so they undo), grid size shown read-only, with inline constraint feedback.

## Context

- Editable: `hex_width_mm`, `hex_height_mm`, `plate_min_thickness_mm`, `groove_width_mm`,
  `groove_depth_mm`. Grid cols/rows **read-only**.
- Constraints (show inline): groove width < hex width; groove depth < plate thickness; all > 0.
- Parameter edits go through the Editing Engine (`ChangeParameter`) → participate in undo →
  trigger geometry rescale.

## Tasks

- [ ] Create `hexdio/ui/panels/settings_panel.py` with labeled numeric fields (`QDoubleSpinBox`)
      for the 5 params + read-only grid size labels.
- [ ] On edit commit, push a `ChangeParameter` via the engine; reflect rejected/invalid values with
      an inline message and revert the field.
- [ ] Subscribe to model/undo changes to keep fields in sync after undo/redo or Open.
- [ ] Enforce sensible spin-box ranges/steps; show units (mm).

## Deliverables

- `hexdio/ui/panels/settings_panel.py`.

## Verification

- **Automated** (`tests/ui/test_settings_panel.py`, offscreen):
  - Changing a field pushes a `ChangeParameter`; undo restores the field and model value.
  - Entering an invalid value (groove ≥ hex width) is rejected with inline feedback; model unchanged.
  - Grid size fields are read-only/disabled.
- **Manual:** edit a parameter, watch the diorama rescale; Ctrl+Z reverts it.

## Verification — observed

- Automated `tests/ui/test_settings_panel.py` passes (5 tests): committing a field pushes one
  `ChangeParameter` and undo restores both the model and the field; an invalid value
  (groove width ≥ hex width) is rejected with inline feedback and the field reverts, model
  unchanged; grid size is shown as a read-only "C × R (fixed)" label; fields resync on Open.
- Added the BattleTech-scale hint under hex width ("8 mm = 25% BattleTech scale", 32 mm full).
- Manual rescale-on-edit + Ctrl+Z to be confirmed by the user (needs the Phase 7 viewport).

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated; manual rescale pending Phase 7 viewport).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-6/`.
