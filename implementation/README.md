# Implementation Plan — Hex Diorama Creator

This folder holds the **phased implementation plan** derived from [ARCHITECTURE.md](../ARCHITECTURE.md).
It is the working backlog for agents and humans building the app.

## Folder layout

```
implementation/
├── README.md                  ← you are here
├── guides/                    ← how-to docs for agents (read these first)
│   ├── how-to-add-a-step.md
│   ├── how-to-implement-a-step.md
│   ├── conventions.md
│   └── step-template.md
├── plan/                      ← work not yet finished
│   ├── phase-0/
│   │   ├── phase-0-overview.md
│   │   ├── phase-0-step-1-....md
│   │   └── ...
│   ├── phase-1/
│   └── ...
└── finished/                  ← completed phases/steps are MOVED here
    └── (mirrors plan/ structure)
```

## The golden rules

1. **Every step is its own file** named `phase-<P>-step-<S>-<short-name>.md`.
2. **Every step ends with a Verification section** (automated where possible).
3. **Every phase has a `phase-<P>-overview.md`** with a **Manual Verification** checklist.
4. **When a step is fully done and verified, MOVE its file** from
   `plan/phase-<P>/` to `finished/phase-<P>/` (do not copy, do not delete — move).
5. **When all steps of a phase are in `finished/` and the phase manual verification passes,
   MOVE the phase overview file too.** A phase folder under `plan/` should end up empty and can be removed.

See [guides/how-to-implement-a-step.md](guides/how-to-implement-a-step.md) for the exact workflow.

## Build order (dependency-driven)

The plan follows the architecture's layering (Domain → Application → Presentation → Packaging),
so the pure, testable core is built and verified before any GUI exists.

| Phase | Theme | Depends on |
|-------|-------|-----------|
| 0 | Project scaffolding & tooling | — |
| 1 | Domain Model (core state + validation) | 0 |
| 2 | Geometry Builder (model → manifold mesh) | 1 |
| 3 | STL Exporter | 2 |
| 4 | Project Persistence (JSON) | 1 |
| 5 | Editing Engine (commands + undo) | 1 |
| 6 | GUI Shell (PySide6 window, menus, panels) | 4, 5 |
| 7 | 3D Viewport (PyVista, picking, painting) | 2, 5, 6 |
| 8 | Integration, packaging & release | all |

Phases 3 and 4 can proceed in parallel once Phase 2 / Phase 1 are done, respectively.

## Status tracking

Each step file carries a `Status:` field (`Not started` → `In progress` → `Done`).
The source of truth for "what is left" is simply: **whatever still lives under `plan/`.**
