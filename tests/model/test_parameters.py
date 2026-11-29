"""Parameters: defaults, positivity, groove/plate constraints, with_changes."""

import dataclasses

import pytest

from hexdio.model import Parameters, ValidationError


def test_defaults_match_architecture():
    p = Parameters()
    assert p.hex_width_mm == 8.0
    assert p.hex_height_mm == 5.5
    assert p.plate_min_thickness_mm == 2.0
    assert p.groove_width_mm == 0.5
    assert p.groove_depth_mm == 0.4


def test_is_frozen():
    p = Parameters()
    with pytest.raises(dataclasses.FrozenInstanceError):
        p.hex_width_mm = 9.0  # type: ignore[misc]


@pytest.mark.parametrize(
    "field",
    [
        "hex_width_mm",
        "hex_height_mm",
        "plate_min_thickness_mm",
        "groove_width_mm",
        "groove_depth_mm",
    ],
)
@pytest.mark.parametrize("bad", [0, -1.0])
def test_rejects_non_positive_dims(field, bad):
    with pytest.raises(ValidationError, match=field):
        Parameters(**{field: bad})


def test_rejects_groove_width_ge_hex_width():
    with pytest.raises(ValidationError, match="groove_width_mm"):
        Parameters(hex_width_mm=2.0, groove_width_mm=2.0)
    with pytest.raises(ValidationError, match="groove_width_mm"):
        Parameters(hex_width_mm=2.0, groove_width_mm=3.0)


def test_rejects_groove_depth_ge_plate_thickness():
    with pytest.raises(ValidationError, match="groove_depth_mm"):
        Parameters(plate_min_thickness_mm=0.5, groove_depth_mm=0.5)
    with pytest.raises(ValidationError, match="groove_depth_mm"):
        Parameters(plate_min_thickness_mm=0.5, groove_depth_mm=1.0)


def test_with_changes_returns_validated_copy():
    p = Parameters()
    q = p.with_changes(groove_width_mm=0.7)
    assert q.groove_width_mm == 0.7
    assert p.groove_width_mm == 0.5  # original untouched
    assert q is not p


def test_with_changes_rejects_invalid_combination():
    p = Parameters()
    with pytest.raises(ValidationError):
        p.with_changes(groove_depth_mm=999)
    # original is unchanged because with_changes builds a fresh validated copy
    assert p.groove_depth_mm == 0.4


def test_with_changes_rejects_unknown_field():
    with pytest.raises(ValidationError, match="unknown"):
        Parameters().with_changes(nonexistent_mm=1.0)
