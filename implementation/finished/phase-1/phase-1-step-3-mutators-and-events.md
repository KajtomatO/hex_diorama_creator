# Phase 1 · Step 3 — Mutators & Change Events

> **AMENDED 2026-06-04.** Added `set_groove_color(rgb)` mutator (emits a global `COLORS`
> event with no specific cells) for the configurable groove color.

- **Phase:** 1 — Domain Model
- **Step:** 3
- **Status:** Done
- **Depends on:** phase-1-step-2
- **Architecture refs:** "Domain Model" → Interfaces & Validation; "Geometry Builder" → incremental rebuild.

## Goal

Add the mutation API and a change-notification mechanism that reports **which cells changed**,
so the Geometry Builder can rebuild incrementally and the GUI can refresh.

## Context

- Mutators (used later by commands): `set_level(cells, value)`, `adjust_level(cells, delta)`
  (clamp at 0 on the low end), `set_color(cells, rgb)`, `set_parameter(name, value)` (re-validates
  via `Parameters.with_changes`).
- Change events must carry enough info for incremental rebuild: e.g. a list/array of changed
  `(col,row)` cells, and a separate signal kind for "parameters changed" (whole-mesh rescale) vs
  "levels changed" (those columns) vs "colors changed" (display-only).
- Keep the notification mechanism **framework-free** (plain callback/observer list — NOT Qt
  signals), so the domain stays headless.

## Tasks

- [x] Add a lightweight observer: e.g. `Project.subscribe(callback)` where callbacks receive a
      small `ChangeEvent` (kind + changed cells / changed param name). — returns an unsubscribe callable.
- [x] Implement `set_level`, `adjust_level` (clamp ≥ 0), `set_color`, `set_parameter`.
  - Accept a single cell or an iterable of cells; operate vectorized on the numpy arrays.
  - Each mutator sets `dirty = True` and emits a `ChangeEvent`.
- [x] `set_parameter` validates the whole `Parameters` set and rejects invalid combinations
      without mutating state. — uses `Parameters.with_changes`, which validates before assignment.
- [x] Define a `ChangeKind` enum (`LEVELS`, `COLORS`, `PARAMETERS`).

## Deliverables

- Mutator methods on `Project`.
- `hexdio/model/events.py::ChangeEvent`, `ChangeKind`, and subscribe/notify plumbing.

## Verification

- **Automated** (`tests/model/test_mutators.py`):
  - `adjust_level([(0,0)], -5)` on a level-0 hex clamps to 0.
  - `set_level` over a list of cells updates exactly those cells.
  - `set_color` changes only `colors`, emits a `COLORS` event, does not touch `levels`.
  - `set_parameter("groove_depth_mm", 999)` raises and leaves `Parameters` unchanged.
  - A subscribed callback receives events with the correct `kind` and changed-cell set.
  - Any mutation sets `dirty = True`.

## Definition of Done

- [x] All tasks checked.
- [x] Verification passes. — `uv run pytest tests/model/test_mutators.py` green.
- [x] `Status:` set to `Done`.
- [x] File moved to `implementation/finished/phase-1/`.
