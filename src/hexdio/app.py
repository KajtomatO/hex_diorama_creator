"""Application entry point.

Creates the ``QApplication``, shows the :class:`~hexdio.ui.main_window.MainWindow`,
and runs the Qt event loop. The window opens on a default project; File ▸ New
starts a fresh one with a chosen grid size.
"""

from __future__ import annotations

import sys

from hexdio import __version__


def main() -> int:
    """Run the GUI application. Returns a process exit code (0 = success)."""
    from PySide6.QtWidgets import QApplication

    from hexdio.ui.main_window import APP_NAME, ORG_NAME, MainWindow

    app = QApplication.instance() or QApplication(sys.argv)
    app.setApplicationName(APP_NAME)
    app.setOrganizationName(ORG_NAME)
    app.setApplicationDisplayName(f"Hex Diorama Creator v{__version__}")

    factory, error = _viewport_factory()
    window = MainWindow(viewport_factory=factory, viewport_error=error)
    window.show()
    # Offer a fresh project on launch; dismissing it keeps the default project.
    window.do_new()
    return app.exec()


def _viewport_factory():
    """Return ``(ViewportWidget, None)`` or ``(None, reason)`` if the viewport can't load.

    Importing the PyVista viewport pulls in VTK/Qt-OpenGL; if that fails (a headless
    box, or a packaging gap in the frozen build) the window still opens with a
    placeholder. The full traceback is written to ``hexdio_startup.log`` in the temp
    dir so a frozen, console-less build can still be diagnosed.
    """
    try:
        from hexdio.ui.viewport.viewport_widget import ViewportWidget
    except Exception as exc:  # pragma: no cover - import guard / packaging diagnostics
        from hexdio.ui.main_window import _log_viewport_error

        return None, _log_viewport_error(exc)
    return ViewportWidget, None


if __name__ == "__main__":
    sys.exit(main())
