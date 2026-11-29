# Phase 6 · Step 4 — Tool Palette & Color Picker

- **Phase:** 6 — GUI Shell
- **Step:** 4
- **Status:** Done
- **Depends on:** phase-6-step-3
- **Architecture refs:** "GUI Shell" (tool palette, color picker); "UI/UX" editing interactions.

## Goal

Add the tool palette (Raise/Lower, Paint-color, Select) and a color palette/picker that set the
engine's active tool and active color — the UI state the viewport will read in Phase 7.

## Context

- Active tool determines what a viewport click does (raise/lower vs paint vs select).
- Color is viewport-only readability; the picker chooses the RGB applied by the Paint tool.
- Tool/color are transient UI state owned by the shell/engine (not domain data).

## Tasks

- [ ] Create `hexdio/ui/panels/tool_palette.py` with mutually-exclusive tool buttons
      (Raise/Lower, Paint, Select) backed by a `QActionGroup` / `QButtonGroup`.
- [ ] Create `hexdio/ui/panels/color_palette.py`: a small swatch palette + `QColorDialog` for custom
      colors; exposes the current RGB.
- [ ] Store `active_tool` and `active_color` on the engine or a shared UI-state object; emit a
      signal on change so the viewport can react.
- [ ] Reflect the active tool in the status bar / button checked state.

## Deliverables

- `tool_palette.py`, `color_palette.py`, and active-tool/active-color state plumbing.

## Verification

- **Automated** (`tests/ui/test_tool_palette.py`, offscreen):
  - Selecting a tool updates `active_tool` and emits the change signal; tools are mutually exclusive.
  - Picking a swatch/custom color updates `active_color`.
- **Manual:** toggle tools and pick colors; confirm UI state reflects the choice.

## Verification — observed

- Automated `tests/ui/test_tool_palette.py` passes (6 tests): selecting a tool updates
  `Session.active_tool` and emits `toolChanged`; buttons are mutually exclusive (QButtonGroup);
  default is ELEVATE; a swatch and a custom `QColorDialog` color update `Session.active_color`
  (a cancelled custom pick leaves it unchanged).
- The three palette items are modelled as a `ToolMode` enum (ELEVATE / PAINT / SELECT) added to
  `editing/tools.py`; the Phase 7 viewport will map mode + mouse button to the concrete
  `AdjustTool(±1)` / `PaintTool(color)` / selection action. Active tool/color live on `Session`.
- Manual toggle/pick to be confirmed by the user.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes (automated; manual toggle/pick pending user).
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-6/`.
