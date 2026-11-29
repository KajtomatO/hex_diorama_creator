# Step file template

Copy everything in the fenced block below into a new step file and fill it in.
Keep the section headings exactly — tooling and other agents rely on them.

````markdown
# Phase <P> · Step <S> — <Step Name>

- **Phase:** <P> — <phase theme>
- **Step:** <S>
- **Status:** Not started
- **Depends on:** <e.g. "Phase 1 complete", or "phase-2-step-2"> 
- **Architecture refs:** <sections/lines in ARCHITECTURE.md this implements>

## Goal

One or two sentences: what capability exists after this step that did not before.

## Context

Relevant facts pulled from ARCHITECTURE.md (formulas, constraints, interfaces) so the
implementer does not have to re-derive them. Quote concrete numbers/signatures.

## Tasks

- [ ] Concrete, ordered, checkable tasks.
- [ ] Name the modules/functions to create or change.
- [ ] Note any new dependencies.

## Deliverables

- Files/modules created or modified.
- Public functions/classes with their signatures.

## Verification

How to prove this step works. Prefer automated checks.

- **Automated:** commands to run (e.g. `pytest tests/...`), expected result, key assertions.
- **Manual (only if unavoidable):** exact click-path / observation and the expected outcome.

## Definition of Done

- [ ] All tasks checked.
- [ ] Verification passes.
- [ ] `Status:` set to `Done`.
- [ ] File moved to `implementation/finished/phase-<P>/`.
````
