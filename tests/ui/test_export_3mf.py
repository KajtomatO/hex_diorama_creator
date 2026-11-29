"""3MF color export/import actions on the main window (offscreen, no viewport/GL)."""

from __future__ import annotations

import zipfile

import pytest

from hexdio.ui.main_window import MainWindow


@pytest.fixture
def window(settings):
    win = MainWindow(settings=settings)
    yield win
    win.session.mark_saved()
    win.close()


def test_export_3mf_writes_file_and_reports(window, tmp_path, monkeypatch):
    out = tmp_path / "out.3mf"
    monkeypatch.setattr(window, "_ask_export_3mf_path", lambda: str(out))
    seen: list[tuple[str, str]] = []
    monkeypatch.setattr(window, "_show_message", lambda t, m: seen.append((t, m)))

    window.do_export_3mf()

    assert out.exists()
    assert zipfile.is_zipfile(out)
    assert seen and "colors" in seen[0][1]


def test_export_3mf_cancel_writes_nothing(window, tmp_path, monkeypatch):
    monkeypatch.setattr(window, "_ask_export_3mf_path", lambda: None)
    called: list[int] = []
    monkeypatch.setattr(window, "_show_message", lambda t, m: called.append(1))
    window.do_export_3mf()
    assert not called
    assert not list(tmp_path.glob("*.3mf"))


def test_export_3mf_error_routes_to_show_error(window, monkeypatch):
    from hexdio.io import ExportError

    monkeypatch.setattr(window, "_ask_export_3mf_path", lambda: "x.3mf")

    def _boom(*a, **k):
        raise ExportError("nope")

    monkeypatch.setattr("hexdio.ui.main_window.export_3mf", _boom)
    errors: list[tuple[str, str]] = []
    monkeypatch.setattr(window, "_show_error", lambda t, m: errors.append((t, m)))
    window.do_export_3mf()
    assert errors and errors[0][0] == "Export failed"


def test_import_colors_adds_imported_swatches(window, tmp_path, monkeypatch):
    import zipfile as _zip

    project = window.session.project
    # a slicer-style 3MF with brand-new filament colors
    src = tmp_path / "src.3mf"
    with _zip.ZipFile(src, "w") as zf:
        zf.writestr("Metadata/Slic3r_PE.config", "filament_colour = #112233;#445566\n")

    monkeypatch.setattr(window, "_ask_import_3mf_path", lambda: str(src))
    seen: list[tuple[str, str]] = []
    monkeypatch.setattr(window, "_show_message", lambda t, m: seen.append((t, m)))

    window.do_import_colors()
    rgbs = {c.rgb for c in project.palette.ordered()}
    assert (0x11, 0x22, 0x33) in rgbs and (0x44, 0x55, 0x66) in rgbs
    assert seen and "Imported" in seen[0][1]
