"""Helpers for user-typed search text in SQL LIKE patterns."""

from __future__ import annotations


def escape_like(text: str) -> str:
    """Escape LIKE wildcards so ``%`` and ``_`` in a search match literally.

    Use with ``column.ilike(f"%{escape_like(q)}%", escape="\\\\")``.
    """
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
