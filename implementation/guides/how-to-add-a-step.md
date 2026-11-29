# How to add a new implementation step

Use this when scope grows or a phase needs a step the original plan missed.

## 1. Decide the phase

Place the step in the phase whose theme it matches (see
[../README.md](../README.md) build-order table). If it spans layers, pick the
phase of the **lowest** layer it touches (Domain before UI), because that is where
its dependencies live.

If the work does not fit any existing phase, you may add a **new phase**:
- Create `plan/phase-<P>/` and a `phase-<P>-overview.md` (copy an existing overview's shape).
- Add the phase to the build-order table in `../README.md`.

## 2. Pick the step number

- Append to the end of the phase → next sequential number.
- Inserting in the middle → **renumber** the later steps in that phase (rename their files
  and update each one's `Depends on:` references). Numbering stays dense; no `3a`/`3b`.

## 3. Create the file

- Name it `phase-<P>-step-<S>-<short-kebab-name>.md` per
  [conventions.md](conventions.md).
- Fill it from [step-template.md](step-template.md). **Every section is required**, especially:
  - **Depends on** — what must be `finished/` first.
  - **Verification** — automated where possible.
  - **Definition of Done** — must include "move file to `finished/`".

## 4. Wire up dependencies

- List the new step under `Depends on:` of any later step that needs it.
- If it changes a public interface, note the consumers so their steps can be updated.

## 5. Update the phase overview

- Add the step to the **Steps** list in `phase-<P>-overview.md`.
- If it affects what "phase complete" means, update the phase's **Manual Verification** checklist.

## Quality bar for a good step

- **Independently verifiable** — you can prove it works without finishing the whole phase.
- **Single responsibility** — one capability; if it has "and" in the goal, consider splitting.
- **Respects layering** — no Qt/VTK in Domain; no upward imports.
- **Sized to ~½–1 day** of focused work. Bigger → split it.
