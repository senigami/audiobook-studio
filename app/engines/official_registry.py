"""Official Plugin Registry for Studio 2.0.

The registry stays empty until the project names plugin repositories it owns
and pins each one to a commit. An entry that points at a location this project
does not control would be installed under an "official" label, so none ships.
"""

from typing import Any


def get_official_registry() -> list[dict[str, Any]]:
    """Return the official plugins: only entries with an owned, commit-pinned repo."""
    return []
