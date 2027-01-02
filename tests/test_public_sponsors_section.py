"""The public Sponsors section (#803): an invitation with no sponsors yet, apart from the publisher credit."""
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SPONSORS_URL = "https://github.com/sponsors/senigami"
REVIEWED = "Every request is reviewed first, and anything built goes into the free app for everyone."
INPUT = [
    "Send suggestions any time",
    "Your suggestions are looked at first when a release is planned",
    "one request at a time gets priority for the next release",
]
LEVELS = [("Supporter", "$25"), ("Backer", "$100"), ("Sponsor", "$500")]


def _readme_section() -> str:
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    match = re.search(r"^## Sponsors\n(.*?)(?=^## )", readme, re.S | re.M)
    assert match, "README.md has no Sponsors section"
    return match.group(1)


def _site_section() -> str:
    page = (ROOT / "docs" / "index.html").read_text(encoding="utf-8")
    match = re.search(r'<section class="sponsors".*?</section>', page, re.S)
    assert match, "docs/index.html has no Sponsors section"
    return match.group(0)


@pytest.mark.parametrize("section", [_readme_section, _site_section], ids=["readme", "site"])
def test_the_section_invites_companies_names_three_levels_and_gives_each_its_input(section):
    text = section()

    assert SPONSORS_URL in text
    for name, amount in LEVELS:
        assert re.search(rf"{name}\b.{{0,80}}{re.escape(amount)}\b", text, re.S), f"{name} at {amount} a month"
    for promise in INPUT:
        assert promise in text
    assert REVIEWED in text


@pytest.mark.parametrize("section", [_readme_section, _site_section], ids=["readme", "site"])
def test_the_section_shows_no_sponsor_yet_and_no_logo(section):
    text = section()

    assert "No company sponsors Audiobook Studio yet." in text
    assert "<img" not in text and "![" not in text
    assert "Bright Oddity" not in text, "the publisher credit stays apart from sponsors"


@pytest.mark.parametrize("path", ["README.md", "docs/index.html"])
def test_the_publisher_is_credited_as_before_and_never_called_sponsored(path):
    text = (ROOT / path).read_text(encoding="utf-8")

    assert "sponsored" not in text.lower()
    credit = {
        "README.md": "Audiobook Studio is made by Steven L. Dunn and published by "
                     "[Bright Oddity Press](https://brightodditypress.com/audiobook-studio/).",
        "docs/index.html": '<p>Published by <a href="https://brightodditypress.com/audiobook-studio/">Bright Oddity Press</a>.</p>',
    }[path]
    assert credit in text
