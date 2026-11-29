"""Domain validation errors."""

from __future__ import annotations


class ValidationError(ValueError):
    """Raised when a domain value object violates one of its invariants.

    Subclasses :class:`ValueError` so callers can catch either; messages always
    name the offending field.
    """
