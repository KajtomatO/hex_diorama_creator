"""The embedded 3D viewport (PyVista ``QtInteractor``).

``ViewportWidget`` renders the live diorama and owns all 3D interaction: hover
highlight, click/drag editing, and box/multi-select. It holds **no authoritative
state** — geometry comes from the Geometry Builder via
:class:`~hexdio.ui.viewport.mesh_adapter.DisplayMesh` and every edit routes through
the Editing Engine via :class:`~hexdio.ui.viewport.edit_controller.EditController`.

Mouse model (left button reserved for the tool so editing never fights the camera):

- **Left-drag**: the active tool — raise/paint stroke, or click / rubber-band select.
- **Shift/Ctrl + left-drag**: orbit.
- **Right-drag**: pan. **Right-click** (no drag): lower (Raise/Lower) or deselect (Select).
- **Wheel**: zoom.

Edits apply on press and once per newly entered hex (snappy), coalesced to one undo.

This widget needs an OpenGL context, so it is created only in the running app
(``MainWindow`` injects it as a factory). Its render-free logic (mesh adapter, edit
controller, camera, selection maths) lives in sibling modules the tests cover.
"""

from __future__ import annotations

from PySide6.QtCore import QPoint, QRect, QSize, Signal
from PySide6.QtWidgets import QRubberBand
from pyvistaqt import QtInteractor

# Import the concrete VTK classes from vtkmodules rather than the top-level ``vtk``
# meta-package: the meta-package is a single ``vtk.py`` that PyInstaller misses in the
# frozen build, which would silently disable the viewport.
from vtkmodules.vtkRenderingCore import vtkCellPicker, vtkCoordinate

from ...editing.tools import ToolMode
from ...model.events import ChangeEvent, ChangeKind
from ..session import Session
from . import camera
from .edit_controller import EditController
from .interaction import InteractionPhase, MouseButton
from .mesh_adapter import DisplayMesh
from .selection_ops import cells_in_rect

try:  # pyvista's style is observer-driven (its base actually dispatches Python overrides)
    from pyvista.plotting.render_window_interactor import (
        InteractorStyleTrackballCamera as _PvTrackballStyle,
    )
except Exception:  # pragma: no cover - older/newer pyvista layout
    _PvTrackballStyle = None

__all__ = ["ViewportWidget"]

_BACKGROUND_TOP = "#3a3f44"
_BACKGROUND_BOTTOM = "#23262a"

#: Overlay tints — hover (warm) vs selection (cyan), drawn as translucent surfaces.
_HIGHLIGHT_COLOR = "#ffd000"
_SELECTION_COLOR = "#22d3ee"
_HOVER_OPACITY = 0.55
_SELECTION_OPACITY = 0.45

#: Pixels of motion before a press counts as a drag (vs a click).
_DRAG_THRESHOLD_PX = 4


if _PvTrackballStyle is not None:

    class _NavStyle(_PvTrackballStyle):
        """Camera style that frees the **left button** for editing tools.

        VTK does **not** dispatch Python overrides of the ``On*Button*`` virtuals via
        its event callback, but pyvista's style calls ``_press``/``_release`` directly
        (so overriding those works) and *adding* an observer for a button event
        bypasses that button's built-in handler. So:

        - plain left / right: nothing (the active tool owns both buttons),
        - Shift + left: orbit; Ctrl + left: pan; Ctrl + Shift + left: spin (roll about
          the view axis — a different rotation axis) — we override ``_press``/``_release``,
        - middle drag: pan,
        - mouse-move motion + wheel zoom: inherited defaults (driven by the state we set).
        """

        def __init__(self, render_window_interactor) -> None:
            super().__init__(render_window_interactor)
            # Observing right (and doing nothing) bypasses the default right=dolly so the
            # right button is free for the secondary tool action.
            self.add_observer("RightButtonPressEvent", self._noop)
            self.add_observer("RightButtonReleaseEvent", self._noop)
            self.add_observer("MiddleButtonPressEvent", self._middle_press)
            self.add_observer("MiddleButtonReleaseEvent", self._middle_release)

        def _poke(self) -> bool:
            iren = self.GetInteractor()
            if iren is None:
                return False
            x, y = iren.GetEventPosition()
            self.FindPokedRenderer(x, y)
            return self.GetCurrentRenderer() is not None

        def _noop(self, *_):
            pass

        # Override pyvista's left-button capture: plain left does nothing;
        # Shift+left orbits, Ctrl+left pans, Ctrl+Shift+left spins (roll).
        def _press(self, *_):
            iren = self.GetInteractor()
            if iren is None or not self._poke():
                return
            shift, ctrl = iren.GetShiftKey(), iren.GetControlKey()
            if shift and ctrl:
                self.StartSpin()
            elif shift:
                self.StartRotate()
            elif ctrl:
                self.StartPan()

        def _release(self, *_):
            self.EndRotate()
            self.EndPan()
            self.EndSpin()

        def _middle_press(self, *_):
            if self._poke():
                self.StartPan()

        def _middle_release(self, *_):
            self.EndPan()

else:  # pragma: no cover - fallback when pyvista's style class isn't importable
    _NavStyle = None


class ViewportWidget(QtInteractor):
    """Embeds a VTK render window, shows the display mesh, and drives editing."""

    #: ``(cell_or_None, InteractionPhase, MouseButton)`` — emitted for hover (status bar).
    hex_interaction = Signal(object, object, object)

    def __init__(self, session: Session, parent=None) -> None:
        super().__init__(parent)
        self._session = session
        self._controller = EditController(session)
        self._display: DisplayMesh | None = None
        self._actor = None
        self._highlight_actor = None
        self._selection_actor = None
        self._button: MouseButton = MouseButton.NONE
        self._last_cell: tuple[int, int] | None = None
        self._press_xy: tuple[int, int] | None = None
        self._dragged = False
        self._left_is_nav = False
        self._rubber_band: QRubberBand | None = None
        self._rubber_origin: QPoint | None = None

        self.set_background(_BACKGROUND_TOP, top=_BACKGROUND_BOTTOM)
        self.add_axes()
        self.enable_lightkit()
        self._install_style()

        self._picker = vtkCellPicker()
        self._picker.SetTolerance(0.0005)
        self.track_mouse_position()
        self.iren.add_observer("MouseMoveEvent", self._on_mouse_move)
        self.iren.add_observer("LeftButtonPressEvent", self._on_left_press)
        self.iren.add_observer("LeftButtonReleaseEvent", self._on_button_release)
        self.iren.add_observer("RightButtonPressEvent", self._on_right_press)
        self.iren.add_observer("RightButtonReleaseEvent", self._on_button_release)

        session.projectReplaced.connect(self._rebuild)
        session.modelChanged.connect(self._on_model_changed)
        self._rebuild()

    def _install_style(self) -> None:
        """Left reserved for tools; Shift/Ctrl+left orbit, right/middle pan, wheel zoom.

        ``enable_custom_trackball_style`` can't disable a button (it rejects ``None``),
        and raw VTK style subclasses don't get their ``On*`` overrides dispatched. So we
        subclass pyvista's observer-driven style and assign it the pyvista way.
        """
        if _NavStyle is None:  # pragma: no cover - defensive fallback
            self.enable_trackball_style()
            return
        try:
            self._style = _NavStyle(self.iren)
            self.iren.style = self._style
        except Exception:  # pragma: no cover - keep navigation working if VTK refuses
            self.enable_trackball_style()

    # --- view presets ----------------------------------------------------

    def _bounds(self) -> camera.Bounds:
        return tuple(self._display.polydata.bounds)  # type: ignore[return-value]

    def view_top(self) -> None:
        self.camera_position = camera.top_view(self._bounds())
        self.render()

    def view_front(self) -> None:
        self.camera_position = camera.front_view(self._bounds())
        self.render()

    def view_iso(self) -> None:
        self.camera_position = camera.iso_view(self._bounds())
        self.render()

    def zoom_to_fit(self) -> None:
        self.reset_camera()
        self.render()

    def rotate_left(self) -> None:
        self._orbit_azimuth(90.0)

    def rotate_right(self) -> None:
        self._orbit_azimuth(-90.0)

    def tilt_up(self) -> None:
        self._orbit_elevation(90.0)

    def tilt_down(self) -> None:
        self._orbit_elevation(-90.0)

    def _orbit_azimuth(self, degrees: float) -> None:
        self.camera.Azimuth(degrees)
        self.reset_camera_clipping_range()
        self.render()

    def _orbit_elevation(self, degrees: float) -> None:
        self.camera.Elevation(degrees)
        self.camera.OrthogonalizeViewUp()
        self.reset_camera_clipping_range()
        self.render()

    # --- picking / modifiers --------------------------------------------

    def _pick_cell(self) -> tuple[int, int] | None:
        if self._display is None:
            return None
        x, y = self.iren.get_event_position()
        self._picker.Pick(x, y, 0, self.renderer)
        return self._display.resolve_pick(self._picker.GetCellId())

    def _nav_modifier(self) -> bool:
        iren = self.iren.interactor
        return bool(iren.GetShiftKey() or iren.GetControlKey())

    # --- mouse handlers --------------------------------------------------

    def _on_left_press(self, *_args) -> None:
        self._begin_button(MouseButton.LEFT)

    def _on_right_press(self, *_args) -> None:
        self._begin_button(MouseButton.RIGHT)

    def _begin_button(self, button: MouseButton) -> None:
        self._button = button
        self._press_xy = self.iren.get_event_position()
        self._dragged = False
        self._last_cell = self._pick_cell()
        # Only the left button doubles as a camera control (Shift=orbit, Ctrl=pan).
        self._left_is_nav = button is MouseButton.LEFT and self._nav_modifier()
        if self._left_is_nav:
            return
        if self._session.active_tool is ToolMode.SELECT:
            self._begin_rubber_band()
        else:
            self._controller.handle(self._last_cell, InteractionPhase.PRESS, button)

    def _on_mouse_move(self, *_args) -> None:
        x, y = self.iren.get_event_position()
        if self._button is not MouseButton.NONE and self._press_xy is not None:
            if (
                abs(x - self._press_xy[0]) > _DRAG_THRESHOLD_PX
                or abs(y - self._press_xy[1]) > _DRAG_THRESHOLD_PX
            ):
                self._dragged = True

        cell = self._pick_cell()
        if self._button is MouseButton.NONE:
            if cell != self._last_cell:
                self._last_cell = cell
                self._set_highlight(cell)
                self.hex_interaction.emit(cell, InteractionPhase.HOVER, MouseButton.NONE)
            return

        if self._left_is_nav:
            return  # a camera orbit/pan is in progress

        if self._session.active_tool is ToolMode.SELECT:
            self._update_rubber_band()
            return

        # Left/right drag paints the primary/secondary stroke across entered hexes.
        if cell != self._last_cell:
            self._last_cell = cell
            self._controller.handle(cell, InteractionPhase.DRAG, self._button)

    def _on_button_release(self, *_args) -> None:
        if self._button is MouseButton.NONE:
            return
        button, self._button = self._button, MouseButton.NONE
        cell = self._pick_cell()

        if not (button is MouseButton.LEFT and self._left_is_nav):
            if self._session.active_tool is ToolMode.SELECT:
                self._finish_select(cell, button)
            else:
                self._controller.handle(cell, InteractionPhase.RELEASE, button)

        self._end_rubber_band()
        self._press_xy = None
        self._dragged = False
        self._left_is_nav = False

    # --- selection -------------------------------------------------------

    def _finish_select(self, cell, button: MouseButton) -> None:
        add = button is not MouseButton.RIGHT  # left adds, right removes
        if self._dragged and self._press_xy is not None:
            x1, y1 = self.iren.get_event_position()
            x0, y0 = self._press_xy
            cells, centers = self._display.hex_centers()
            idx = cells_in_rect(self._project(centers), x0, y0, x1, y1)
            picked = [cells[i] for i in idx]
            (self._controller.box_select if add else self._controller.box_deselect)(picked)
        elif add:
            self._controller.select_add(cell)
        else:
            self._controller.select_remove(cell)
        self.refresh_selection()

    # --- rubber-band (Select drag) --------------------------------------

    def _begin_rubber_band(self) -> None:
        if self._rubber_band is None:
            self._rubber_band = QRubberBand(QRubberBand.Shape.Rectangle, self)
        self._rubber_origin = self._qt_point(self._press_xy)
        self._rubber_band.setGeometry(QRect(self._rubber_origin, QSize(0, 0)))
        self._rubber_band.show()

    def _update_rubber_band(self) -> None:
        if self._rubber_band is None or self._rubber_origin is None:
            return
        current = self._qt_point(self.iren.get_event_position())
        self._rubber_band.setGeometry(QRect(self._rubber_origin, current).normalized())

    def _end_rubber_band(self) -> None:
        if self._rubber_band is not None:
            self._rubber_band.hide()
        self._rubber_origin = None

    def _qt_point(self, vtk_xy) -> QPoint:
        # VTK display coords are bottom-left origin; Qt widget coords are top-left.
        x, y = vtk_xy
        return QPoint(int(x), int(self.height() - y))

    def _project(self, world_points):
        coord = vtkCoordinate()
        coord.SetCoordinateSystemToWorld()
        screen = []
        for p in world_points:
            coord.SetValue(float(p[0]), float(p[1]), float(p[2]))
            screen.append(coord.GetComputedDoubleDisplayValue(self.renderer))
        return screen

    def refresh_selection(self) -> None:
        """Redraw the selection overlay from the engine's current selection."""
        self._selection_actor = self._swap_overlay(
            self._selection_actor,
            list(self._session.engine.selection.current()),
            _SELECTION_COLOR,
            _SELECTION_OPACITY,
            "selection",
        )
        self.render()

    def _set_highlight(self, cell: tuple[int, int] | None) -> None:
        cells = [cell] if cell is not None else []
        self._highlight_actor = self._swap_overlay(
            self._highlight_actor, cells, _HIGHLIGHT_COLOR, _HOVER_OPACITY, "hover_highlight"
        )
        self.render()

    def _swap_overlay(self, actor, cells, color, opacity, name):
        """Replace an overlay actor with a translucent surface over ``cells``' faces."""
        if actor is not None:
            self.remove_actor(actor)
            actor = None
        if not cells or self._display is None:
            return None
        ids = self._display.cell_ids_for_many(cells)
        if len(ids) == 0:
            return None
        overlay = self._display.polydata.extract_cells(ids)
        actor = self.add_mesh(
            overlay,
            color=color,
            opacity=opacity,
            show_edges=False,
            pickable=False,
            name=name,
            reset_camera=False,
        )
        # Pull the overlay slightly toward the camera so it doesn't z-fight the hex.
        try:
            actor.mapper.SetResolveCoincidentTopologyToPolygonOffset()
            actor.mapper.SetRelativeCoincidentTopologyPolygonOffsetParameters(-2.0, -2.0)
        except Exception:  # pragma: no cover - best-effort depth bias
            pass
        return actor

    # --- mesh lifecycle --------------------------------------------------

    def _rebuild(self) -> None:
        for actor in (self._actor, self._highlight_actor, self._selection_actor):
            if actor is not None:
                self.remove_actor(actor)
        self._actor = None
        self._highlight_actor = None
        self._selection_actor = None
        self._display = DisplayMesh(self._session.project)
        self._actor = self.add_mesh(
            self._display.polydata,
            scalars="RGB",
            rgb=True,
            show_edges=False,
            smooth_shading=False,
            name="diorama",
        )
        self.reset_camera()
        self.refresh_selection()
        self.render()

    def _on_model_changed(self, event: ChangeEvent) -> None:
        if self._display is None:
            return
        if event.kind is ChangeKind.PARAMETERS:
            self._rebuild()
            return
        self._display.apply(self._session.project, event)
        self._refresh_scalars()
        # Re-extract the hover highlight from the updated mesh so it follows the hex
        # as it rises/lowers instead of leaving a ghost at the old height.
        self._set_highlight(self._last_cell)
        self.refresh_selection()
        self.render()

    def _refresh_scalars(self) -> None:
        pd = self._display.polydata
        pd.cell_data.active_scalars_name = "RGB"
        pd.Modified()
