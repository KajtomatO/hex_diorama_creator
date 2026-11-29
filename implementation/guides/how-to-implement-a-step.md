# How to implement a step (and where it goes when done)

The canonical workflow for an agent picking up work.

## 1. Choose the next step

- Look in `implementation/plan/`. Anything still there is unfinished.
- Pick the lowest-numbered step whose **`Depends on:`** items are all already in
  `implementation/finished/`. Do not start a step whose dependencies are unmet.
- If unsure which is next, read the relevant `phase-<P>-overview.md`.

## 2. Read before coding

- Read the step file end to end.
- Read the **Architecture refs** it points to in [../../ARCHITECTURE.md](../../ARCHITECTURE.md).
- Read [conventions.md](conventions.md) (layering, units, naming).

## 3. Mark it in progress

- Set the step file's `Status:` to `In progress`.

## 4. Implement

- Do the **Tasks** in order. Keep to the target source layout in `conventions.md`.
- Honour the hard constraints: Domain has no Qt/VTK; units are mm; mesh is Z-up, min Z = 0;
  grid size immutable; colors never exported.
- Write tests **as you go**, not after. Domain/geometry/io/editing must pass headless.

## 5. Verify

- Run the step's **Verification** section.
  - Automated checks must pass (e.g. `pytest tests/...`).
  - If there is a manual check, perform it and record the observed result in the step file
    (a short note under Verification is fine).
- If verification fails, the step is **not** done — fix and re-run. Do not move the file.

## 6. Close it out

- Check every box in **Definition of Done**.
- Set `Status:` to `Done`.
- **Move** the step file:
  `implementation/plan/phase-<P>/<file>.md` → `implementation/finished/phase-<P>/<file>.md`
  (create the destination `finished/phase-<P>/` folder if it does not exist).
  Use a real move (e.g. `git mv` if tracked) — do not duplicate it.

## 7. Closing out a phase

When the last step of a phase has moved to `finished/`:

1. Run the **Manual Verification** checklist in `phase-<P>-overview.md`.
2. If it passes, **move** `phase-<P>-overview.md` into `finished/phase-<P>/` too.
3. The now-empty `plan/phase-<P>/` folder may be deleted.
4. If the phase manual verification fails, the gap becomes a **new step**
   (see [how-to-add-a-step.md](how-to-add-a-step.md)) — do not move the overview until it passes.

## Quick reference: move command

```powershell
# from repo root, for a tracked file:
git mv implementation/plan/phase-2/phase-2-step-3-grid-manifold-assembly.md `
       implementation/finished/phase-2/
```

If `finished/phase-2/` does not exist yet, create it first
(`New-Item -ItemType Directory -Force implementation/finished/phase-2`).
