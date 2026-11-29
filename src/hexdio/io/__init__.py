"""I/O layer — project persistence (JSON) and STL export."""

from .persistence import (
    FORMAT_VERSION,
    HEXDIO_EXTENSION,
    LoadResult,
    PersistenceError,
    hex_to_rgb,
    load,
    rgb_to_hex,
    save,
)
from .stl_exporter import ExportError, ExportResult, export_stl
from .threemf_exporter import Export3MFResult, export_3mf
from .threemf_importer import (
    ImportColorsResult,
    ImportedColor,
    merge_colors_from_3mf,
    read_3mf_colors,
)

__all__ = [
    "FORMAT_VERSION",
    "HEXDIO_EXTENSION",
    "Export3MFResult",
    "ExportError",
    "ExportResult",
    "ImportColorsResult",
    "ImportedColor",
    "LoadResult",
    "PersistenceError",
    "export_3mf",
    "export_stl",
    "hex_to_rgb",
    "load",
    "merge_colors_from_3mf",
    "read_3mf_colors",
    "rgb_to_hex",
    "save",
]
