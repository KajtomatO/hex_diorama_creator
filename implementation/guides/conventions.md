# Conventions

Shared rules for the implementation plan. Read this once before touching any step.

## Naming

- **Phase folder:** `phase-<P>/` where `<P>` is the integer phase number (e.g. `phase-0`, `phase-7`).
- **Phase overview file:** `phase-<P>-overview.md`.
- **Step file:** `phase-<P>-step-<S>-<short-kebab-name>.md`
  - `<P>` phase number, `<S>` step number, `<short-kebab-name>` 2–5 words, kebab-case.
  - Example: `phase-2-step-3-grid-manifold-assembly.md`.

## Step numbering

- Steps are numbered sequentially within a phase, starting at 1.
- If you must insert a step between existing ones, append a letter is **not** allowed —
  instead renumber the later steps in the same phase and update their `Depends on:` links.
  Keep numbering dense and ordered.

## Status field

Every step file's frontmatter-style header has a `Status:` line with one of:

- `Not started`
- `In progress`
- `Done` (only set this the moment before you move the file to `finished/`)

## Tech + repo facts (from ARCHITECTURE.md)

- Language: **Python 3.12**.
- GUI: **PySide6** · 3D: **PyVista (VTK)** · Geometry/STL: **trimesh + numpy** ·
  optional fallback: **manifold3d** · packaging: **PyInstaller**.
- Env & deps: **`uv` (Astral)** — uv-managed venv + committed `uv.lock` (pip fallback via exported
  `requirements.txt`). Run project commands with `uv run …` (e.g. `uv run pytest`, `uv run hexdio`).
- **Layering rule:** Domain layer (`model`, `geometry`) must have **no Qt/VTK imports** so it stays
  headless-testable. Presentation → Application → Domain → I/O; never import "upward".
- Units: **millimetres**, **Z-up**, exported mesh translated so **min Z = 0**.
- Grid size is **immutable after creation**; all other parameters are live-editable.
- Colors are **viewport-only**, never written to STL.

## Suggested source layout (target of the plan)

```
src/hexdio/
├── model/         # Domain Model (pure python + numpy)
├── geometry/      # Geometry Builder
├── io/            # Persistence (JSON) + STL Exporter
├── editing/       # Editing Engine (commands, undo, selection)
├── ui/            # GUI Shell (PySide6)
│   └── viewport/  # 3D Viewport (PyVista)
└── app.py         # entry point
tests/             # pytest, mirrors src/ packages
```

(Exact layout is finalized in Phase 0; later steps may refine it but should not contradict the layering rule.)

## Testing

- Use **pytest**. Domain/geometry/io/editing must be testable **headless** (no display).
- GUI/viewport steps that cannot be fully automated must still list a concrete **manual** verification.
- A step is not "Done" until its Verification section passes.

## Commits

- One logical step ≈ one commit (or a small focused series). Reference the step in the message,
  e.g. `phase-2 step-3: grid manifold assembly`.
- Do not commit or push unless the human asks. Branch off `main` for real work.
