<#
.SYNOPSIS
    Developer task runner for hexdio (Windows / PowerShell).

.DESCRIPTION
    Thin wrappers over the uv-managed environment. All commands run inside the
    locked .venv via `uv run`.

.EXAMPLE
    .\tasks.ps1 help      # list available tasks
    .\tasks.ps1 sync      # create/update the venv from uv.lock
    .\tasks.ps1 test      # run pytest
    .\tasks.ps1 lint      # ruff check
    .\tasks.ps1 format    # ruff format (rewrite)
    .\tasks.ps1 check     # lint + format --check + tests (CI-equivalent)
    .\tasks.ps1 run       # launch the app
    .\tasks.ps1 build     # build the Windows .exe (PyInstaller)
#>
param(
    [Parameter(Position = 0)]
    [ValidateSet("help", "sync", "test", "lint", "format", "format-check", "check", "run", "build")]
    [string]$Task = "check"
)

$ErrorActionPreference = "Stop"

switch ($Task) {
    "help" {
        @"
Usage: .\tasks.ps1 [task]   (default: check)

Tasks:
  help          Show this help.
  sync          Create/update the .venv from uv.lock (uv sync --extra dev).
  test          Run the test suite (uv run pytest).
  lint          Lint with ruff (uv run ruff check .).
  format        Reformat files in place (uv run ruff format .).
  format-check  Check formatting without writing (uv run ruff format --check .).
  check         CI gate: lint + format-check + test.
  run           Launch the app (uv run hexdio).
  build         Build the one-dir Windows .exe with PyInstaller.
"@ | Write-Output
    }
    "sync"         { uv sync --extra dev }
    "test"         { uv run pytest }
    "lint"         { uv run ruff check . }
    "format"       { uv run ruff format . }
    "format-check" { uv run ruff format --check . }
    "run"          { uv run hexdio }
    "check" {
        uv run ruff check .
        uv run ruff format --check .
        uv run pytest
    }
    "build" {
        # Clean prior output so a stale bundle never lingers, then build from the spec.
        Remove-Item -Recurse -Force -ErrorAction SilentlyContinue build, dist
        uv run pyinstaller HexDioramaCreator.spec
        $exe = Join-Path $PSScriptRoot "dist\HexDioramaCreator\HexDioramaCreator.exe"
        if (Test-Path $exe) {
            Write-Output "Built: $exe"
        }
        else {
            throw "Build finished but $exe was not produced."
        }
    }
}
