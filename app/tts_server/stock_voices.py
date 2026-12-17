"""Stock voices: an engine that declares the ``stock_voices`` feature lists its own voices.

Optional and additive (plugin-contract.md): the feature is a manifest string and
``list_voices(settings)`` an optional method, so no contract version moves.
"""

from __future__ import annotations

from typing import Any

FEATURE = "stock_voices"


class StockVoicesNotOffered(Exception):
    """The engine does not declare the feature or does not implement the method."""


def offers_stock_voices(plugin: Any) -> bool:
    features = (getattr(plugin, "manifest", None) or {}).get("behavior", {}).get("features") or []
    return FEATURE in features and callable(getattr(plugin.engine, "list_voices", None))


def _clean_voice(raw: Any) -> dict[str, Any] | None:
    """Keep only the picker's fields, so an engine cannot push arbitrary data to the UI."""
    if not isinstance(raw, dict) or not str(raw.get("id") or "").strip():
        return None
    labels = raw.get("labels") if isinstance(raw.get("labels"), dict) else {}
    preview = raw.get("preview_url")
    return {
        "id": str(raw["id"]),
        "name": str(raw.get("name") or raw["id"]),
        "labels": {str(k): str(v) for k, v in labels.items()},
        "preview_url": str(preview) if preview else None,
        "category": str(raw.get("category") or ""),
    }


def list_stock_voices(plugin: Any, settings: dict[str, Any]) -> list[dict[str, Any]]:
    if not offers_stock_voices(plugin):
        raise StockVoicesNotOffered(plugin.engine_id)
    raw = plugin.engine.list_voices(settings)
    return [v for v in (_clean_voice(item) for item in raw or []) if v]
