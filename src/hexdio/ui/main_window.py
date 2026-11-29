"""The application main window — menus, toolbar, docks, and file actions.

:class:`MainWindow` owns the :class:`~hexdio.ui.session.Session` (current project +
engine + UI state), the left-dock panels (tools, colors, settings), and the status
bar, and wires File actions to Persistence (Phase 4) and STL export (Phase 3). The
central widget is a placeholder; the 3D viewport fills it in Phase 7.

User prompts (file/error dialogs, the New-Project dialog, the unsaved-changes
question) are isolated behind small ``_ask_*`` / ``_show_*`` methods so headless
tests can monkeypatch them without driving real modal dialogs.
"""

from __future__ import annotations

from collections.abc import Callable
from pathlib import Path

from PySide6.QtCore import QByteArray, QSettings, Qt
from PySide6.QtGui import QAction, QKeySequence
from PySide6.QtWidgets import (
    QDockWidget,
    QFileDialog,
    QFrame,
    QInputDialog,
    QLabel,
    QMainWindow,
    QMessageBox,
    QToolBar,
    QVBoxLayout,
    QWidget,
)

from .. import __version__
from ..editing.tools import ToolMode
from ..io import persistence
from ..io.persistence import HEXDIO_EXTENSION, PersistenceError
from ..io.stl_exporter import ExportError, export_stl
from ..io.threemf_exporter import export_3mf
from ..io.threemf_importer import merge_colors_from_3mf
from ..model.events import ChangeEvent, ChangeKind
from ..model.grid import GridSize
from ..model.project import Project
from .dialogs.new_project_dialog import NewProjectDialog
from .navigation_overlay import NavigationOverlay
from .panels.color_palette import ColorPalette
from .panels.settings_panel import SettingsPanel
from .panels.tool_palette import ToolPalette
from .selection_overlay import SelectionOverlay
from .session import Session
from .statusbar import StatusBarController, total_height_mm
from .viewport.interaction import InteractionPhase

__all__ = ["MainWindow"]

#: Organisation / application names used for QSettings scoping.
ORG_NAME = "HexDiorama"
APP_NAME = "HexDiorama"

#: Most-recent-files list cap.
MAX_RECENT_FILES = 8

#: Default grid for the project shown on a cold launch (before File ▸ New).
_DEFAULT_GRID = GridSize(8, 8)


def _log_viewport_error(exc: BaseException) -> str:
    """Write the viewport failure traceback to a temp log; return a short message.

    Lets a console-less (frozen) build still be diagnosed: the placeholder shows the
    exception, and the full traceback lands in ``%TEMP%/hexdio_startup.log``.
    """
    import tempfile
    import traceback
    from pathlib import Path

    log = Path(tempfile.gettempdir()) / "hexdio_startup.log"
    try:
        log.write_text(traceback.format_exc(), encoding="utf-8")
    except OSError:
        pass
    return f"{type(exc).__name__}: {exc}  (see {log})"


class MainWindow(QMainWindow):
    """Top-level window hosting all non-3D UI and the file/edit actions."""

    def __init__(
        self,
        session: Session | None = None,
        settings: QSettings | None = None,
        parent: QWidget | None = None,
        viewport_factory: Callable[[Session], QWidget] | None = None,
        viewport_error: str | None = None,
    ) -> None:
        super().__init__(parent)
        self.setObjectName("MainWindow")
        self._settings = settings or QSettings(ORG_NAME, APP_NAME)
        self.session = session or Session(Project(_DEFAULT_GRID))
        # The viewport needs an OpenGL context, so it is injected only by the running
        # app (see app.main). Without a factory the central widget is a GL-free
        # placeholder, which keeps the window headless-testable.
        self._viewport_factory = viewport_factory
        self._viewport_error = viewport_error

        self._create_actions()
        self._create_menus()
        self._create_toolbar()
        self._create_central()
        self._create_docks()
        self.status = StatusBarController(self.statusBar())

        # React to session changes.
        self.session.projectReplaced.connect(self._on_project_replaced)
        self.session.dirtyChanged.connect(self._on_dirty_changed)
        self.session.modelChanged.connect(self._on_model_changed)

        # Viewport hover picks feed the status bar (editing is owned by the viewport).
        if self.viewport is not None and hasattr(self.viewport, "hex_interaction"):
            self.viewport.hex_interaction.connect(self._on_hex_interaction)

        # Selection group-ops float top-left over the view, only in Select mode.
        self._selection_overlay = SelectionOverlay(
            [
                self.action_raise_sel,
                self.action_lower_sel,
                self.action_set_level,
                self.action_paint_sel,
                self.action_clear_sel,
            ],
            parent=self.centralWidget(),
        )
        # Navigation legend + presets + rotate arrows float top-right, always visible.
        self._nav_overlay = NavigationOverlay(
            [
                self.action_view_top,
                self.action_view_iso,
                self.action_view_front,
                self.action_zoom_fit,
            ],
            [
                self.action_rotate_left,
                self.action_rotate_right,
                self.action_tilt_up,
                self.action_tilt_down,
            ],
            parent=self.centralWidget(),
        )
        self._nav_overlay.show()
        self.session.toolChanged.connect(self._on_tool_changed)
        self._on_tool_changed(self.session.active_tool)
        self._place_overlays()

        self._restore_settings()
        self._rebuild_recent_menu()
        self._on_project_replaced()

    # --- construction ----------------------------------------------------

    def _create_actions(self) -> None:
        self.action_new = self._make_action("actionNew", "&New Project…", QKeySequence.New)
        self.action_open = self._make_action("actionOpen", "&Open…", QKeySequence.Open)
        self.action_save = self._make_action("actionSave", "&Save", QKeySequence.Save)
        self.action_save_as = self._make_action("actionSaveAs", "Save &As…", QKeySequence.SaveAs)
        self.action_export = self._make_action("actionExport", "&Export STL…")
        self.action_export_3mf = self._make_action("actionExport3mf", "Export &3MF (color)…")
        self.action_import_colors = self._make_action(
            "actionImportColors", "&Import colors from 3MF…"
        )
        self.action_quit = self._make_action("actionQuit", "&Quit", QKeySequence.Quit)

        self.action_undo = self._make_action("actionUndo", "&Undo", QKeySequence.Undo)
        self.action_redo = self._make_action("actionRedo", "&Redo", QKeySequence.Redo)
        self.action_about = self._make_action("actionAbout", "&About")

        self.action_view_top = self._make_action("actionViewTop", "&Top")
        self.action_view_iso = self._make_action("actionViewIso", "&Iso")
        self.action_view_front = self._make_action("actionViewFront", "&Front")
        self.action_zoom_fit = self._make_action("actionZoomFit", "&Zoom to Fit")

        self.action_view_top.triggered.connect(lambda: self._apply_view("view_top"))
        self.action_view_iso.triggered.connect(lambda: self._apply_view("view_iso"))
        self.action_view_front.triggered.connect(lambda: self._apply_view("view_front"))
        self.action_zoom_fit.triggered.connect(lambda: self._apply_view("zoom_to_fit"))

        self.action_rotate_left = self._make_action("actionRotateLeft", "⟲ 90°")
        self.action_rotate_right = self._make_action("actionRotateRight", "⟳ 90°")
        self.action_tilt_up = self._make_action("actionTiltUp", "⮝ 90°")
        self.action_tilt_down = self._make_action("actionTiltDown", "⮟ 90°")
        self.action_rotate_left.triggered.connect(lambda: self._apply_view("rotate_left"))
        self.action_rotate_right.triggered.connect(lambda: self._apply_view("rotate_right"))
        self.action_tilt_up.triggered.connect(lambda: self._apply_view("tilt_up"))
        self.action_tilt_down.triggered.connect(lambda: self._apply_view("tilt_down"))

        # Group operations on the current selection (Select tool).
        self.action_raise_sel = self._make_action("actionRaiseSelection", "&Raise Selection")
        self.action_lower_sel = self._make_action("actionLowerSelection", "&Lower Selection")
        self.action_set_level = self._make_action("actionSetSelectionLevel", "&Set Level…")
        self.action_paint_sel = self._make_action("actionPaintSelection", "&Paint Selection")
        self.action_clear_sel = self._make_action(
            "actionClearSelection", "&Clear Selection", Qt.Key.Key_Escape
        )

        self.action_raise_sel.triggered.connect(lambda: self.session.engine.adjust_selection(1))
        self.action_lower_sel.triggered.connect(lambda: self.session.engine.adjust_selection(-1))
        self.action_set_level.triggered.connect(self._set_selection_level)
        self.action_paint_sel.triggered.connect(self._paint_selection)
        self.action_clear_sel.triggered.connect(self._clear_selection)

        self.action_new.triggered.connect(self.do_new)
        self.action_open.triggered.connect(self.do_open)
        self.action_save.triggered.connect(self.do_save)
        self.action_save_as.triggered.connect(self.do_save_as)
        self.action_export.triggered.connect(self.do_export)
        self.action_export_3mf.triggered.connect(self.do_export_3mf)
        self.action_import_colors.triggered.connect(self.do_import_colors)
        self.action_quit.triggered.connect(self.close)
        self.action_undo.triggered.connect(lambda: self.session.engine.undo())
        self.action_redo.triggered.connect(lambda: self.session.engine.redo())
        self.action_about.triggered.connect(self._show_about)

    def _make_action(self, name: str, text: str, shortcut: object | None = None) -> QAction:
        action = QAction(text, self)
        action.setObjectName(name)
        if shortcut is not None:
            action.setShortcut(QKeySequence(shortcut))
        return action

    def _create_menus(self) -> None:
        menu_bar = self.menuBar()

        file_menu = menu_bar.addMenu("&File")
        file_menu.setObjectName("menuFile")
        file_menu.addAction(self.action_new)
        file_menu.addAction(self.action_open)
        file_menu.addSeparator()
        file_menu.addAction(self.action_save)
        file_menu.addAction(self.action_save_as)
        file_menu.addSeparator()
        file_menu.addAction(self.action_export)
        file_menu.addAction(self.action_export_3mf)
        file_menu.addAction(self.action_import_colors)
        file_menu.addSeparator()
        self._recent_menu = file_menu.addMenu("Open &Recent")
        self._recent_menu.setObjectName("menuRecent")
        file_menu.addSeparator()
        file_menu.addAction(self.action_quit)

        edit_menu = menu_bar.addMenu("&Edit")
        edit_menu.setObjectName("menuEdit")
        edit_menu.addAction(self.action_undo)
        edit_menu.addAction(self.action_redo)
        edit_menu.addSeparator()
        edit_menu.addAction(self.action_raise_sel)
        edit_menu.addAction(self.action_lower_sel)
        edit_menu.addAction(self.action_set_level)
        edit_menu.addAction(self.action_paint_sel)
        edit_menu.addAction(self.action_clear_sel)

        view_menu = menu_bar.addMenu("&View")
        view_menu.setObjectName("menuView")
        view_menu.addAction(self.action_view_top)
        view_menu.addAction(self.action_view_iso)
        view_menu.addAction(self.action_view_front)
        view_menu.addAction(self.action_zoom_fit)
        view_menu.addSeparator()
        view_menu.addAction(self.action_rotate_left)
        view_menu.addAction(self.action_rotate_right)
        view_menu.addAction(self.action_tilt_up)
        view_menu.addAction(self.action_tilt_down)
        view_menu.addSeparator()
        self._view_menu = view_menu  # dock toggles appended in _create_docks

        help_menu = menu_bar.addMenu("&Help")
        help_menu.setObjectName("menuHelp")
        help_menu.addAction(self.action_about)

    def _create_toolbar(self) -> None:
        toolbar = QToolBar("Main", self)
        toolbar.setObjectName("mainToolBar")
        for action in (
            self.action_new,
            self.action_open,
            self.action_save,
            self.action_export,
            self.action_export_3mf,
        ):
            toolbar.addAction(action)
        toolbar.addSeparator()
        toolbar.addAction(self.action_undo)
        toolbar.addAction(self.action_redo)
        toolbar.addSeparator()
        toolbar.addAction(self.action_view_top)
        toolbar.addAction(self.action_view_iso)
        toolbar.addAction(self.action_view_front)
        toolbar.addAction(self.action_zoom_fit)
        self.addToolBar(toolbar)
        self._toolbar = toolbar

    def _create_central(self) -> None:
        if self._viewport_factory is not None:
            try:
                self.viewport = self._viewport_factory(self.session)
                self.viewport.setObjectName("viewport")
                self.setCentralWidget(self.viewport)
                self._viewport_container = self.viewport
                return
            except Exception as exc:  # noqa: BLE001 - GL/driver/packaging: degrade, don't crash
                self._viewport_error = _log_viewport_error(exc)
        # GL-free placeholder (tests, or the viewport failed to load/construct).
        self.viewport = None
        container = QFrame()
        container.setObjectName("viewportContainer")
        container.setFrameShape(QFrame.Shape.StyledPanel)
        layout = QVBoxLayout(container)
        text = "3D viewport unavailable"
        if self._viewport_error:
            text += f"\n\n{self._viewport_error}"
        placeholder = QLabel(text)
        placeholder.setObjectName("viewportPlaceholder")
        placeholder.setMinimumSize(480, 360)
        placeholder.setStyleSheet("color: #999;")
        placeholder.setWordWrap(True)
        placeholder.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        placeholder.setAlignment(Qt.AlignmentFlag.AlignCenter)
        layout.addWidget(placeholder)
        self.setCentralWidget(container)
        self._viewport_container = container

    def _create_docks(self) -> None:
        self.tool_palette = ToolPalette(self.session)
        self.color_palette = ColorPalette(self.session)
        self.settings_panel = SettingsPanel(self.session)

        self._add_dock("Tools", "dockTools", self.tool_palette)
        self._add_dock("Colors", "dockColors", self.color_palette)
        self._add_dock("Project Settings", "dockSettings", self.settings_panel)

    def _add_dock(self, title: str, name: str, widget: QWidget) -> QDockWidget:
        dock = QDockWidget(title, self)
        dock.setObjectName(name)
        dock.setWidget(widget)
        self.addDockWidget(Qt.DockWidgetArea.LeftDockWidgetArea, dock)
        self._view_menu.addAction(dock.toggleViewAction())
        return dock

    # --- view presets ----------------------------------------------------

    def _apply_view(self, method: str) -> None:
        """Invoke a viewport camera preset, if a real viewport is present."""
        if self.viewport is not None:
            getattr(self.viewport, method)()

    # --- viewport interaction -------------------------------------------

    def _on_hex_interaction(self, cell, phase, button) -> None:
        """Hover updates the status bar; press/drag/release are handled in the viewport."""
        if phase is InteractionPhase.HOVER:
            if cell is None:
                self.status.set_hover(None)
            else:
                col, row = cell
                self.status.set_hover(cell, self.session.project.level_at(col, row))

    # --- selection group operations -------------------------------------

    def _set_selection_level(self) -> None:
        level = self._ask_level()
        if level is not None:
            self.session.engine.set_selection_level(level)

    def _paint_selection(self) -> None:
        self.session.engine.paint_selection(self.session.active_ref)

    def _clear_selection(self) -> None:
        self.session.engine.selection.clear()
        if self.viewport is not None and hasattr(self.viewport, "refresh_selection"):
            self.viewport.refresh_selection()

    def _ask_level(self) -> int | None:
        value, ok = QInputDialog.getInt(self, "Set Selection Level", "Level:", 0, 0, 9999)
        return value if ok else None

    def _on_tool_changed(self, mode) -> None:
        """Toggle the selection overlay; clear the selection when leaving Select mode."""
        is_select = mode is ToolMode.SELECT
        if not is_select:
            self.session.engine.selection.clear()
            if self.viewport is not None and hasattr(self.viewport, "refresh_selection"):
                self.viewport.refresh_selection()
        self._selection_overlay.setVisible(is_select)
        if is_select:
            self._selection_overlay.place()

    def _place_overlays(self) -> None:
        """Keep the floating overlays pinned (selection top-left, navigation top-right)."""
        self._selection_overlay.place()
        self._nav_overlay.place()

    def resizeEvent(self, event) -> None:  # noqa: N802 - Qt override
        super().resizeEvent(event)
        self._place_overlays()

    # --- session reactions ----------------------------------------------

    def _on_project_replaced(self) -> None:
        self._bind_undo_actions()
        self.status.set_hex_count(self.session.project.hex_count)
        self.status.set_total_height_mm(total_height_mm(self.session.project))
        self._on_dirty_changed(self.session.is_dirty())

    def _bind_undo_actions(self) -> None:
        stack = self.session.engine.undo_stack
        self.action_undo.setEnabled(stack.canUndo())
        self.action_redo.setEnabled(stack.canRedo())
        stack.canUndoChanged.connect(self.action_undo.setEnabled)
        stack.canRedoChanged.connect(self.action_redo.setEnabled)

    def _on_model_changed(self, event: ChangeEvent) -> None:
        if event.kind in (ChangeKind.LEVELS, ChangeKind.PARAMETERS):
            self.status.set_total_height_mm(total_height_mm(self.session.project))

    def _on_dirty_changed(self, dirty: bool) -> None:
        self.status.set_dirty(dirty)
        self._update_title()

    def _update_title(self) -> None:
        project = self.session.project
        star = " *" if self.session.is_dirty() else ""
        where = f" — {project.file_path.name}" if project.file_path else ""
        self.setWindowTitle(f"{project.name}{star}{where} — Hex Diorama Creator")

    # --- file actions ----------------------------------------------------

    def do_new(self) -> None:
        if not self.maybe_save():
            return
        project = self._ask_new_project()
        if project is not None:
            self.session.set_project(project)

    def do_open(self) -> None:
        if not self.maybe_save():
            return
        path = self._ask_open_path()
        if not path:
            return
        try:
            result = persistence.load(path)
        except PersistenceError as exc:
            self._show_error("Open failed", str(exc))
            return
        self.session.set_project(result.project)
        self._add_recent(path)
        if result.warnings:
            self._show_message("Project loaded with repairs", "\n".join(result.warnings))

    def do_save(self) -> bool:
        if self.session.project.file_path is None:
            return self.do_save_as()
        return self._write(self.session.project.file_path)

    def do_save_as(self) -> bool:
        path = self._ask_save_path()
        if not path:
            return False
        return self._write(path)

    def _write(self, path: str | Path) -> bool:
        try:
            saved = persistence.save(self.session.project, path)
        except OSError as exc:
            self._show_error("Save failed", str(exc))
            return False
        self.session.mark_saved()
        self._add_recent(saved)
        self._update_title()
        return True

    def do_export(self) -> None:
        path = self._ask_export_path()
        if not path:
            return
        try:
            result = export_stl(self.session.project, path)
        except ExportError as exc:
            self._show_error("Export failed", str(exc))
            return
        x, y, z = result.size_mm
        self._show_message(
            "Export complete",
            f"Wrote {result.path.name}\n"
            f"{result.triangle_count} triangles · "
            f"{x:.1f} × {y:.1f} × {z:.1f} mm · {result.volume_mm3:.0f} mm³",
        )

    def do_export_3mf(self) -> None:
        path = self._ask_export_3mf_path()
        if not path:
            return
        template = self.session.imported_3mf_template
        try:
            result = export_3mf(self.session.project, path, template=template)
        except ExportError as exc:
            self._show_error("Export failed", str(exc))
            return
        x, y, z = result.size_mm
        note = ""
        if template is not None:
            note = f"\n\nReused {Path(template).name} as the printer/extruder template."
        elif result.body_count > 1:
            note = (
                "\n\nNote: the colored mesh is made of separate per-hex solids; "
                "your slicer will union/repair them on import."
            )
        self._show_message(
            "Export complete",
            f"Wrote {result.path.name}\n"
            f"{result.triangle_count} triangles · {result.material_count} colors · "
            f"{x:.1f} × {y:.1f} × {z:.1f} mm{note}",
        )

    def do_import_colors(self) -> None:
        path = self._ask_import_3mf_path()
        if not path:
            return
        try:
            result = merge_colors_from_3mf(self.session, path)
        except (ExportError, OSError, ValueError) as exc:
            self._show_error("Import failed", str(exc))
            return
        self._show_message(
            "Colors imported",
            f"Imported {result.imported} color(s) from {Path(path).name} "
            f"({result.added} new, {result.removed} unused removed).",
        )

    def maybe_save(self) -> bool:
        """Guard for New/Open/close. Returns True to proceed, False to cancel."""
        if not self.session.is_dirty():
            return True
        decision = self._ask_unsaved()
        if decision == QMessageBox.StandardButton.Save:
            return self.do_save()
        if decision == QMessageBox.StandardButton.Discard:
            return True
        return False

    # --- recent files ----------------------------------------------------

    def _recent_files(self) -> list[str]:
        stored = self._settings.value("recentFiles", [])
        if isinstance(stored, str):
            return [stored]
        return list(stored) if stored else []

    def _add_recent(self, path: str | Path) -> None:
        resolved = str(Path(path).resolve())
        files = [f for f in self._recent_files() if f != resolved]
        files.insert(0, resolved)
        del files[MAX_RECENT_FILES:]
        self._settings.setValue("recentFiles", files)
        self._rebuild_recent_menu()

    def _rebuild_recent_menu(self) -> None:
        self._recent_menu.clear()
        files = [f for f in self._recent_files() if Path(f).exists()]
        if files != self._recent_files():
            self._settings.setValue("recentFiles", files)
        if not files:
            empty = self._recent_menu.addAction("(none)")
            empty.setEnabled(False)
            return
        for path in files:
            action = self._recent_menu.addAction(Path(path).name)
            action.setData(path)
            action.triggered.connect(lambda _checked=False, p=path: self._open_recent(p))

    def _open_recent(self, path: str) -> None:
        if not self.maybe_save():
            return
        try:
            result = persistence.load(path)
        except PersistenceError as exc:
            self._show_error("Open failed", str(exc))
            self._rebuild_recent_menu()
            return
        self.session.set_project(result.project)
        self._add_recent(path)
        if result.warnings:
            self._show_message("Project loaded with repairs", "\n".join(result.warnings))

    # --- QSettings persistence ------------------------------------------

    def _restore_settings(self) -> None:
        geometry = self._settings.value("windowGeometry")
        if isinstance(geometry, QByteArray):
            self.restoreGeometry(geometry)
        state = self._settings.value("windowState")
        if isinstance(state, QByteArray):
            self.restoreState(state)

    def _save_settings(self) -> None:
        self._settings.setValue("windowGeometry", self.saveGeometry())
        self._settings.setValue("windowState", self.saveState())

    def closeEvent(self, event) -> None:  # noqa: N802 - Qt override
        if self.maybe_save():
            self._save_settings()
            event.accept()
        else:
            event.ignore()

    # --- user-prompt seams (monkeypatched in tests) ----------------------

    def _ask_new_project(self) -> Project | None:
        dialog = NewProjectDialog(self)
        if dialog.exec() == NewProjectDialog.DialogCode.Accepted:
            return dialog.project()
        return None

    def _ask_open_path(self) -> str | None:
        path, _ = QFileDialog.getOpenFileName(
            self, "Open Project", "", f"Hex Diorama (*{HEXDIO_EXTENSION})"
        )
        return path or None

    def _ask_save_path(self) -> str | None:
        path, _ = QFileDialog.getSaveFileName(
            self, "Save Project", "", f"Hex Diorama (*{HEXDIO_EXTENSION})"
        )
        return path or None

    def _ask_export_path(self) -> str | None:
        path, _ = QFileDialog.getSaveFileName(self, "Export STL", "", "STL (*.stl)")
        return path or None

    def _ask_export_3mf_path(self) -> str | None:
        path, _ = QFileDialog.getSaveFileName(self, "Export 3MF", "", "3MF (*.3mf)")
        return path or None

    def _ask_import_3mf_path(self) -> str | None:
        path, _ = QFileDialog.getOpenFileName(self, "Import colors from 3MF", "", "3MF (*.3mf)")
        return path or None

    def _ask_unsaved(self) -> QMessageBox.StandardButton:
        return QMessageBox.question(
            self,
            "Unsaved changes",
            f"Save changes to “{self.session.project.name}” before continuing?",
            QMessageBox.StandardButton.Save
            | QMessageBox.StandardButton.Discard
            | QMessageBox.StandardButton.Cancel,
        )

    def _show_message(self, title: str, text: str) -> None:
        QMessageBox.information(self, title, text)

    def _show_error(self, title: str, text: str) -> None:
        QMessageBox.critical(self, title, text)

    def _show_about(self) -> None:
        QMessageBox.about(
            self,
            "About Hex Diorama Creator",
            f"Hex Diorama Creator v{__version__}\n"
            "Design hex-based terrain and export watertight STL.",
        )
