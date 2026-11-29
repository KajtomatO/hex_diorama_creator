# Phase 7 — 3D Viewport (PyVista / VTK)

## Goal

Render the live diorama and handle all 3D interaction inside the Qt window: PrusaSlicer-like
orbit/pan/zoom + view presets, hover highlight, click/drag-paint editing, box/multi-select, and
per-hex colors. Picks resolve to `hex_id → (col,row)` and route through the Editing Engine; the
display mesh comes from the Geometry Builder and swaps (incrementally) on model changes.

## Steps

1. `phase-7-step-1-embed-and-render.md` — embed `QtInteractor`, render the display mesh.
2. `phase-7-step-2-navigation-and-presets.md` — orbit/pan/zoom-to-cursor + Top/Iso/Front + zoom-to-fit.
3. `phase-7-step-3-hover-and-click-pick.md` — cell picking → hex_id → (col,row); hover highlight.
4. `phase-7-step-4-click-raise-lower.md` — left=+1 / right=−1 via engine commands; live mesh update.
5. `phase-7-step-5-drag-paint-stroke.md` — drag accumulates cells → one coalesced command.
6. `phase-7-step-6-box-and-multi-select.md` — rubber-band/area select + modifier multi-select.
7. `phase-7-step-7-color-render-and-incremental-swap.md` — per-hex colors + incremental mesh swap.

## Manual Verification (phase exit)

Run the app with a real project and confirm:

- [ ] Orbit/pan/zoom feel PrusaSlicer-like; Top/Iso/Front presets and zoom-to-fit work.
- [ ] Hovering highlights the correct hex; status bar shows its `(col,row)` and level.
- [ ] Left-click raises a hex +1, right-click lowers −1 (clamped at 0); the mesh updates immediately.
- [ ] Drag with Raise/Lower paints a stroke; **one** Ctrl+Z undoes the whole stroke.
- [ ] Box-select a group; "set level to N" / nudge / color applies to all selected.
- [ ] Paint tool colors hexes (screen only); colors persist through save/load and are **absent** from STL.
- [ ] Picking stays accurate near grooves/edges and at grazing camera angles.

When all boxes pass, move this file and all phase-7 step files to `finished/phase-7/`.
