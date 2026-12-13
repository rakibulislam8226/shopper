"""Response-message localisation (English and Bangla).

The client sends its chosen language in ``Accept-Language``; the request
middleware stores it in a context variable for the request. Messages are
written in English in the code, as before, and translated when the response
envelope is built: ``app/locales/bn.json`` maps each English message (or
template, for messages with ``{placeholders}``) to Bangla. A message without
a translation falls back to English, so a missing entry never breaks a
response.
"""

from __future__ import annotations

import json
from contextvars import ContextVar
from decimal import Decimal
from functools import cache
from pathlib import Path
from typing import Any, Literal

Language = Literal["en", "bn"]
SUPPORTED_LANGUAGES: tuple[Language, ...] = ("en", "bn")
DEFAULT_LANGUAGE: Language = "en"

_LOCALES_DIR = Path(__file__).resolve().parent.parent / "locales"
_language: ContextVar[Language] = ContextVar("language", default=DEFAULT_LANGUAGE)


def parse_accept_language(header: str | None) -> Language:
    """First supported language in an ``Accept-Language`` header, else English."""
    for part in (header or "").split(","):
        tag = part.split(";")[0].strip().lower()
        if tag.startswith("bn"):
            return "bn"
        if tag.startswith("en"):
            return "en"
    return DEFAULT_LANGUAGE


def set_language(language: Language) -> None:
    _language.set(language)


def current_language() -> Language:
    return _language.get()


@cache
def _catalog(language: Language) -> dict[str, str]:
    if language == DEFAULT_LANGUAGE:
        return {}
    data: dict[str, str] = json.loads((_LOCALES_DIR / f"{language}.json").read_text("utf-8"))
    return data


def _format(template: str, params: dict[str, Any] | None) -> str:
    return template.format(**params) if params else template


_BANGLA_DIGITS = str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯")


def _localize_numbers(params: dict[str, Any] | None) -> dict[str, Any] | None:
    """Numbers in a Bangla message use Bangla digits; text values stay as they are."""
    if not params:
        return params
    return {
        key: str(value).translate(_BANGLA_DIGITS)
        if isinstance(value, int | float | Decimal) and not isinstance(value, bool)
        else value
        for key, value in params.items()
    }


def translate(text: str, params: dict[str, Any] | None = None) -> str:
    """``text`` in the request's language, with ``params`` filled in."""
    language = current_language()
    translated = _catalog(language).get(text)
    if translated is not None:
        try:
            return _format(translated, _localize_numbers(params) if language == "bn" else params)
        except (KeyError, IndexError, ValueError):
            pass  # a broken translation falls back to English
    try:
        return _format(text, params)
    except (KeyError, IndexError, ValueError):
        return text


def translate_validation(error_type: str, english: str, ctx: dict[str, Any] | None) -> str:
    """A pydantic validation message in the request's language, keyed by its
    error type (``string_too_short``, ``missing``, ...)."""
    if error_type == "value_error" and ctx and "error" in ctx:
        return translate(str(ctx["error"]))
    template = _catalog(current_language()).get(f"pydantic:{error_type}")
    if template is None:
        return english
    try:
        return _format(template, ctx)
    except (KeyError, IndexError, ValueError):
        return english
