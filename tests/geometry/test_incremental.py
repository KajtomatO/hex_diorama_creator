"""Incremental display-mesh updates match a full rebuild."""

import numpy as np

from hexdio.geometry import build_display_mesh, build_export_mesh, update_display_mesh
from hexdio.model import GridSize, Project


def _capture(project):
    events = []
    project.subscribe(events.append)
    return events


def test_incremental_level_update_equals_full_rebuild():
    project = Project(GridSize(5, 5))
    mesh, face_hex_id, face_rgb = build_display_mesh(project)

    events = _capture(project)
    project.set_level([(1, 1), (2, 3)], 4)
    project.adjust_level([(0, 4)], 2)

    for event in events:
        mesh, face_hex_id, face_rgb = update_display_mesh(
            project, mesh, face_hex_id, face_rgb, event
        )

    full_mesh, full_ids, _ = build_display_mesh(project)
    assert np.allclose(mesh.vertices, full_mesh.vertices)
    assert np.array_equal(mesh.faces, full_mesh.faces)
    assert np.array_equal(face_hex_id, full_ids)
    # the export build of the same state is still a valid printable solid.
    assert build_export_mesh(project).is_watertight


def test_color_event_matches_full_rebuild_without_moving_geometry():
    project = Project(GridSize(5, 5))
    mesh, face_hex_id, face_rgb = build_display_mesh(project)
    verts_before = mesh.vertices.copy()
    faces_before = mesh.faces.copy()

    events = _capture(project)
    face = project.add_color((10, 200, 40), "Face")
    wall = project.add_color((5, 6, 7), "Wall")
    groove = project.add_color((1, 2, 3), "Groove")
    project.set_face_ref((2, 3), face)
    project.set_wall_ref((2, 3), wall)
    project.set_groove_ref(groove)

    for event in events:
        mesh, face_hex_id, face_rgb = update_display_mesh(
            project, mesh, face_hex_id, face_rgb, event
        )

    # color-only changes don't move vertices/faces
    assert np.array_equal(mesh.vertices, verts_before)
    assert np.array_equal(mesh.faces, faces_before)
    # and the incremental colors equal a full rebuild
    _, _, full_rgb = build_display_mesh(project)
    assert np.array_equal(face_rgb, full_rgb)


def test_groove_color_depth_change_repositions_wall_split():
    project = Project(GridSize(4, 4))
    project.set_level([(1, 1)], 3)
    mesh, face_hex_id, face_rgb = build_display_mesh(project)

    events = _capture(project)
    project.set_groove_color_depth(1.5)
    (event,) = events
    mesh, face_hex_id, face_rgb = update_display_mesh(project, mesh, face_hex_id, face_rgb, event)

    full_mesh, _, _ = build_display_mesh(project)
    assert np.allclose(mesh.vertices, full_mesh.vertices)


def test_parameter_event_falls_back_to_full_rebuild():
    project = Project(GridSize(4, 4))
    mesh, face_hex_id, face_rgb = build_display_mesh(project)

    events = _capture(project)
    project.set_parameter("hex_width_mm", 10.0)
    (event,) = events

    mesh, face_hex_id, face_rgb = update_display_mesh(project, mesh, face_hex_id, face_rgb, event)
    full_mesh, _, _ = build_display_mesh(project)
    assert np.allclose(mesh.vertices, full_mesh.vertices)


def test_incremental_is_faster_than_full_rebuild():
    import time

    project = Project(GridSize(50, 50))
    mesh, face_hex_id, face_rgb = build_display_mesh(project)

    events = _capture(project)
    project.set_level([(c, c) for c in range(10)], 3)
    (event,) = events

    t0 = time.perf_counter()
    update_display_mesh(project, mesh, face_hex_id, face_rgb, event)
    incremental = time.perf_counter() - t0

    t0 = time.perf_counter()
    build_display_mesh(project)
    full = time.perf_counter() - t0

    assert incremental < full
