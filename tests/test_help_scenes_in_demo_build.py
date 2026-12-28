"""The committed demo build is the public handbook, so it has to hold every Help
page as it is now and every scene the pages show."""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGES = ROOT / "frontend" / "src" / "help" / "pages"
BUNDLE = ROOT / "docs" / "demo" / "assets"


def test_built_demo_has_every_scene_the_help_pages_show():
    wanted = {
        scene
        for page in PAGES.glob("*/*.md")
        for scene in re.findall(r"^!\[[^\]]*\]\(scene:([a-z0-9-]+)\)$", page.read_text(encoding="utf-8"), re.M)
    }
    assert wanted, "no Help page shows a scene"
    built = "".join(path.read_text(encoding="utf-8") for path in BUNDLE.glob("*.js"))
    quote = "[\"'`]"
    # The shape of a scene definition, which a page's own text cannot match.
    missing = sorted(
        scene
        for scene in wanted
        if not re.search(f"id:{quote}{scene}{quote},title:{quote}[^\"'`]*{quote},startAt:", built)
    )
    assert missing == [], "rebuild docs/demo: npm -C frontend run build:demo"


def _unescaped(js: str) -> str:
    """The text of the bundle's string literals, with the escapes undone."""
    def plain(match: re.Match) -> str:
        code = match[1]
        return chr(int(code[1:], 16)) if len(code) > 1 else {"n": "\n", "r": "\r", "t": "\t"}.get(code, code)

    return re.sub(r"\\(u[0-9a-fA-F]{4}|.)", plain, js)


def _one_line(text: str) -> str:
    return " ".join(text.split())


def test_built_demo_has_the_text_of_every_help_page():
    built = _one_line(_unescaped("".join(path.read_text(encoding="utf-8") for path in BUNDLE.glob("*.js"))))
    pages = sorted(PAGES.glob("*/*.md"))
    assert pages
    stale = [str(page.relative_to(PAGES)) for page in pages if _one_line(page.read_text(encoding="utf-8")) not in built]
    assert stale == [], "rebuild docs/demo: npm -C frontend run build:demo"
