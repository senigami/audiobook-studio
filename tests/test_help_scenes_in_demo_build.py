"""Every scene a Help page shows has to be in the committed demo build, or the
public handbook and the in-app Help show an empty frame."""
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
