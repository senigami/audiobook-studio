"""Tests for scripts/check_hardcoded_styles.py's stylesheet check.

Mocks nothing: the script runs against a small temporary frontend/src tree.
"""
import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "check_hardcoded_styles.py"


def _load():
    spec = importlib.util.spec_from_file_location("check_hardcoded_styles", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


mod = _load()


def _tree(tmp_path: Path, css: str) -> Path:
    src = tmp_path / "src"
    components = src / "theme" / "components"
    components.mkdir(parents=True)
    (components / "probe.css").write_text(css, encoding="utf-8")
    return src


def test_issue_number_in_a_css_comment_is_not_a_colour(tmp_path):
    # #580: "#547" in a comment matched the 3-digit hex pattern and failed CI.
    src = _tree(tmp_path, "/* Voices M4 (#547, #548) */\n.row { color: var(--text); }\n")
    assert mod.run(src) == 0


def test_issue_number_inside_a_multi_line_comment_is_not_a_colour(tmp_path):
    src = _tree(tmp_path, "/*\n * Follow-up to #123 and #abc.\n */\n.row { color: var(--text); }\n")
    assert mod.run(src) == 0


def test_colour_outside_a_comment_is_still_caught(tmp_path, capsys):
    src = _tree(tmp_path, "/* header (#547) */\n.row {\n  color: #abc; /* was #123 */\n}\n")
    assert mod.run(src) == 1
    out = capsys.readouterr().out
    # Reported on its real line, with the original text, and only once.
    assert "theme/components/probe.css:3: hardcoded color literal" in out
    assert "1 hardcoded style violation(s)" in out


def test_colour_after_a_closed_comment_on_the_same_line_is_caught(tmp_path):
    src = _tree(tmp_path, ".row { /* note */ background: rgb(1, 2, 3); }\n")
    assert mod.run(src) == 1


def test_allow_tag_in_a_comment_still_exempts_the_line(tmp_path):
    src = _tree(tmp_path, ".knob { background: #fff; /* style-guard-allow: literal white */ }\n")
    assert mod.run(src) == 0


def test_comment_opener_inside_a_string_does_not_hide_a_colour(tmp_path):
    # A "/*" in a string is not a comment; blanking from it to the next "*/" would hide #ff0000.
    src = _tree(tmp_path, '.a::before { content: "/*"; color: #ff0000; }\n/* note */\n')
    assert mod.run(src) == 1
