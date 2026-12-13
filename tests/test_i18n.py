"""Response-message localisation: Accept-Language parsing, catalogue lookup,
placeholders and the English fallback."""

from __future__ import annotations

import json
import re
from collections.abc import Iterator
from pathlib import Path

import pytest

from app.core import i18n


@pytest.fixture
def bangla() -> Iterator[None]:
    token = i18n._language.set("bn")
    yield
    i18n._language.reset(token)


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        (None, "en"),
        ("", "en"),
        ("bn", "bn"),
        ("bn-BD,bn;q=0.9,en;q=0.8", "bn"),
        ("en-US,en;q=0.9", "en"),
        ("fr-FR", "en"),
    ],
)
def test_parse_accept_language(header: str | None, expected: str) -> None:
    assert i18n.parse_accept_language(header) == expected


def test_english_is_returned_unchanged() -> None:
    assert i18n.translate("Product created") == "Product created"


def test_bangla_translation(bangla: None) -> None:
    assert i18n.translate("Product created") == "প্রোডাক্ট তৈরি হয়েছে"


def test_placeholders_are_filled_after_translation(bangla: None) -> None:
    message = i18n.translate(
        "Not enough stock: only {available} {unit} available", {"available": 3, "unit": "pcs"}
    )
    assert message == "যথেষ্ট স্টক নেই: মাত্র ৩ pcs আছে"  # Bangla digits


def test_unknown_message_falls_back_to_english(bangla: None) -> None:
    assert i18n.translate("Some new message") == "Some new message"


def test_validation_message_by_type(bangla: None) -> None:
    assert i18n.translate_validation("missing", "Field required", None) == "এই ঘর পূরণ করতে হবে"
    assert (
        i18n.translate_validation("string_too_short", "too short", {"min_length": 3})
        == "কমপক্ষে 3 অক্ষর হতে হবে"
    )
    assert (
        i18n.translate_validation(
            "value_error", "Value error, x", {"error": ValueError("Name is required")}
        )
        == "নাম দিতে হবে"
    )


def test_catalogue_placeholders_match_the_english_template() -> None:
    catalogue = json.loads(
        (Path(i18n.__file__).parent.parent / "locales" / "bn.json").read_text("utf-8")
    )
    for english, bangla in catalogue.items():
        if english.startswith("pydantic:"):
            continue
        assert set(re.findall(r"{(\w+)}", english)) == set(re.findall(r"{(\w+)}", bangla)), english
