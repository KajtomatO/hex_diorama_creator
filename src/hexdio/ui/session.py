"""The editing session: the single source of truth the GUI shell binds to.

A :class:`Session` owns the *current* :class:`~hexdio.model.project.Project`, its
:class:`~hexdio.editing.engine.EditingEngine` (undo stack + selection), and the
transient UI state the viewport reads — the active tool and active palette reference.

New / Open replace the project wholesale, so panels must not cache a project
reference; they connect to :data:`Session.projectReplaced` and re-read. All Qt
signals are emitted on the main thread. This object imports Qt but never VTK.
"""

from __future__ import annotations

from enum import Enum, auto

from PySide6.QtCore import QObject, Signal

from ..editing.engine import EditingEngine
from ..editing.tools import ToolMode
from ..model.events import ChangeEvent, ChangeKind
from ..model.palette import DEFAULT_REF
from ..model.project import Project

__all__ = ["PaintTarget", "Session"]


class PaintTarget(Enum):
    """Which slot the Paint tool colors: the hex face (default) or its outer walls."""

    FACE = auto()
    WALL = auto()


class Session(QObject):
    """Holds the active project, its editing engine, and transient UI state."""

    #: Emitted after the current project (and its engine) has been replaced.
    projectReplaced = Signal()
    #: Emitted with the new dirty state whenever it changes.
    dirtyChanged = Signal(bool)
    #: Forwards the domain :class:`ChangeEvent` of the current project.
    modelChanged = Signal(object)
    #: Emitted with the new active :class:`ToolMode` when the tool changes.
    toolChanged = Signal(object)
    #: Emitted with the new active palette reference (id or ``DEFAULT_REF``) when it changes.
    activeRefChanged = Signal(int)
    #: Emitted with the new :class:`PaintTarget` when the paint slot (face/wall) changes.
    paintTargetChanged = Signal(object)

    def __init__(self, project: Project) -> None:
        super().__init__()
        self._active_tool: ToolMode = ToolMode.ELEVATE
        self._active_ref: int = DEFAULT_REF
        self._paint_target: PaintTarget = PaintTarget.FACE
        #: The ``.3mf`` colors were last imported from, reused as the export template so
        #: its printer profile / virtual extruders survive a colored export.
        self.imported_3mf_template = None
        self._unsubscribe = None
        self.project: Project
        self.engine: EditingEngine
        self._bind(project)

    # --- current project -------------------------------------------------

    def set_project(self, project: Project) -> None:
        """Replace the current project + engine and notify all listeners."""
        self._bind(project)
        self.imported_3mf_template = None  # a new/opened project has no source template
        self.set_active_ref(DEFAULT_REF)  # new palette: reset to default
        self.projectReplaced.emit()
        self.dirtyChanged.emit(self.is_dirty())

    def _bind(self, project: Project) -> None:
        if self._unsubscribe is not None:
            self._unsubscribe()
            self.engine.undo_stack.cleanChanged.disconnect(self._on_clean_changed)
        self.project = project
        self.engine = EditingEngine(project)
        self._unsubscribe = project.subscribe(self._on_model_event)
        stack = self.engine.undo_stack
        # Parent the stack to this Session so Qt tears the connection down in order
        # (avoids a benign "slot not found" warning when the Session is collected).
        stack.setParent(self)
        stack.cleanChanged.connect(self._on_clean_changed)

    def _on_model_event(self, event: ChangeEvent) -> None:
        # If the active color was removed from the palette, fall back to DEFAULT.
        if (
            event.kind is ChangeKind.COLORS
            and self._active_ref != DEFAULT_REF
            and not self.project.palette.contains(self._active_ref)
        ):
            self.set_active_ref(DEFAULT_REF)
        self.modelChanged.emit(event)

    def _on_clean_changed(self, clean: bool) -> None:  # noqa: FBT001 - Qt slot signature
        self.dirtyChanged.emit(not clean)

    # --- dirty state -----------------------------------------------------

    def is_dirty(self) -> bool:
        """True when there are edits since the last save / load / new."""
        return not self.engine.undo_stack.isClean()

    def mark_saved(self) -> None:
        """Mark the current undo state as the saved (clean) baseline."""
        self.engine.undo_stack.setClean()

    # --- active tool / color (transient UI state) ------------------------

    @property
    def active_tool(self) -> ToolMode:
        """The active editing :class:`ToolMode` a viewport click applies."""
        return self._active_tool

    def set_active_tool(self, mode: ToolMode) -> None:
        """Set the active tool mode; emits :data:`toolChanged` if it changed."""
        if mode is self._active_tool:
            return
        self._active_tool = mode
        self.toolChanged.emit(mode)

    @property
    def active_ref(self) -> int:
        """The palette reference (id or ``DEFAULT_REF``) the Paint tool applies."""
        return self._active_ref

    def set_active_ref(self, ref: int) -> None:
        """Set the palette reference the Paint tool applies; emits :data:`activeRefChanged`."""
        ref = int(ref)
        if ref == self._active_ref:
            return
        self._active_ref = ref
        self.activeRefChanged.emit(ref)

    def active_rgb(self) -> tuple[int, int, int]:
        """Resolve the active reference to an RGB through the current project palette."""
        try:
            return self.project.palette.rgb(self._active_ref)
        except KeyError:
            return self.project.palette.default_color().rgb

    @property
    def paint_target(self) -> PaintTarget:
        """Whether the Paint tool colors the hex face or its outer walls."""
        return self._paint_target

    def set_paint_target(self, target: PaintTarget) -> None:
        """Set the paint slot (face/wall); emits :data:`paintTargetChanged` if it changed."""
        if target is self._paint_target:
            return
        self._paint_target = target
        self.paintTargetChanged.emit(target)
