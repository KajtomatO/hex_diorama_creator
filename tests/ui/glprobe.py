"""Detect whether real OpenGL rendering works — safely, in a child process.

A failed VTK/OpenGL init *segfaults* the process (it can't be caught), so we probe
in a subprocess and treat any non-zero exit as "no GL". This keeps the main pytest
process safe and lets GPU-dependent tests auto-skip on headless boxes while still
running on a developer machine. The result is cached for the session.
"""

from __future__ import annotations

import subprocess
import sys
from functools import lru_cache

_PROBE = (
    "import os; os.environ.setdefault('QT_QPA_PLATFORM','offscreen');"
    "import pyvista as pv;"
    "pl=pv.Plotter(off_screen=True); pl.add_mesh(pv.Sphere());"
    "img=pl.screenshot(return_img=True);"
    "import sys; sys.stdout.write('GL_OK' if (img is not None and img.any()) else 'GL_NO')"
)


@lru_cache(maxsize=1)
def opengl_available() -> bool:
    """True if a minimal offscreen VTK render succeeds in a child process."""
    try:
        result = subprocess.run(
            [sys.executable, "-c", _PROBE],
            capture_output=True,
            timeout=90,
        )
    except (subprocess.TimeoutExpired, OSError):
        return False
    return result.returncode == 0 and b"GL_OK" in result.stdout
