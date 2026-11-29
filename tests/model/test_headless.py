"""Domain layering guards: the model must stay headless (no Qt/VTK)."""

import subprocess
import sys


def test_importing_model_pulls_in_no_qt_or_vtk():
    # Run in a *fresh* interpreter so the check reflects only the model's own
    # imports, independent of whatever the rest of the suite (e.g. the Qt-using
    # editing tests) has already loaded into this process's sys.modules.
    code = (
        "import sys, importlib; importlib.import_module('hexdio.model'); "
        "bad = sorted(n for n in sys.modules "
        "if n.split('.', 1)[0] in {'PySide6', 'vtk', 'pyvista', 'pyvistaqt'}); "
        "assert not bad, bad"
    )
    result = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True)
    assert result.returncode == 0, f"domain model imported GUI/VTK modules:\n{result.stderr}"
