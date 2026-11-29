# Hex Diorama Creator (`hexdio`)

A Windows desktop GUI application for designing hex-based, BattleTech-inspired terrain
dioramas (display models, not game-scale) and exporting clean, watertight STL files ready
for slicers like PrusaSlicer.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the design and
[implementation/](implementation/) for the phased build plan.

## Requirements

- Windows
- [`uv`](https://docs.astral.sh/uv/) (manages the Python 3.12 toolchain, the virtual
  environment, and dependencies)

## Development setup

This project uses **`uv`** as the primary environment & dependency manager. The exact,
reproducible dependency set is pinned in `uv.lock` (committed).

```powershell
# 1. Install uv (once), then restart the shell so it is on PATH:
#    powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"

# 2. Provision the pinned Python interpreter:
uv python install 3.12

# 3. Create the venv and install everything (runtime + dev) from uv.lock:
uv sync --extra dev

# 4. Run the app / tooling inside the locked environment:
uv run hexdio
uv run pytest
uv run ruff check .
uv run ruff format --check .
```

### pip fallback

For environments without `uv`, a pip-installable `requirements.txt` is exported from the
lockfile:

```powershell
# Regenerate after dependency changes:
uv export --format requirements-txt --all-extras > requirements.txt

# Install with plain pip into an activated venv:
pip install -r requirements.txt
```
