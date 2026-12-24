"""Tests for scripts/check_plan_status_evidence.py (#197).

Mocks nothing: the matcher is driven with literal lines, and the diff path runs real git in a
throwaway repo under tmp_path.
"""
import importlib.util
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "check_plan_status_evidence.py"


def _load():
    spec = importlib.util.spec_from_file_location("check_plan_status_evidence", SCRIPT)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = mod  # dataclasses look the module up while the class is built
    spec.loader.exec_module(mod)
    return mod


mod = _load()

PATH = "design-docs/plans/active/x.md"


def _flagged(lines, added=None, removed=()):
    """Line numbers the checker flags when `added` (default: every line) is new."""
    added = list(range(1, len(lines) + 1)) if added is None else added
    return [f.line for f in mod.check_file(PATH, lines, added, list(removed))]


# Each done form, without evidence (flagged) and with each kind of evidence (passes).
DONE_FORMS = [
    "- [x] Wire the collector",
    "* [X] Wire the collector",
    "1. [x] Wire the collector",
    "  - [x] nested step",
    "> - [x] quoted tick",
    "Status: done",
    "**Status:** shipped (2026-12-24)",
    "- STATUS: complete",
    "status: built",
    "Status: ✅ Done",
    "| 005 | Invariants | **DONE (2026-07-03).** Stitch-order barrier |",
    "| 007 | Thing | DONE |",
    "| 008 | Thing | Shipped 2026-12-01 |",
    "| 009 | Thing | ✅ |",
    "| P0 | ~~**P0**~~ ✅ |",
    "**Workstream:** W-PAR · **Risk:** low · **Status:** DONE (2026-06-26)",
    "> **Status (2026-12-19): shipped.**",
    "## BE-4 Remove duplicate timing math: DONE (2026-07-04)",
    "### Milestone 1, safe base, **DONE (2026-06-20)**",
]

EVIDENCE_SUFFIXES = [
    " (#602)",
    " (PR #12)",
    " https://github.com/senigami/audiobook-studio/pull/602",
    " commit 3e3067ed",
    " c6b974cd8a1f",
    " `app/tts_server/server.py:493`",
    " StatusOrb.tsx:197",
    " see 09_logic_audit.md:44-52",
]


@pytest.mark.parametrize("line", DONE_FORMS)
def test_done_form_without_evidence_is_flagged(line):
    assert _flagged([line]) == [1]


@pytest.mark.parametrize("suffix", EVIDENCE_SUFFIXES)
@pytest.mark.parametrize("line", DONE_FORMS)
def test_done_form_with_evidence_on_the_line_passes(line, suffix):
    if line.endswith("|"):
        line = line[:-1].rstrip() + suffix + " |"
    else:
        line = line + suffix
    assert _flagged([line]) == []


@pytest.mark.parametrize("line", [f for f in DONE_FORMS if not f.startswith("|")])
def test_evidence_on_a_continuation_line_passes(line):
    assert _flagged([line, "  shipped in #602"], added=[1]) == []


def test_evidence_on_a_nested_sub_item_passes():
    assert _flagged(["- [x] Wire it", "  - merged in #602"], added=[1]) == []


@pytest.mark.parametrize(
    "lines",
    [
        ["- [x] Wire it", "- [x] Next item (#602)"],  # sibling item
        ["- [x] Wire it", "- [ ] Next item (#602)"],
        ["  - [x] nested", "- parent sibling (#602)"],
        ["| 1 | DONE |", "| 2 | DONE (#602) |"],  # next table row
        ["- [x] Wire it", "## Section (#602)"],  # heading
        ["## Part: DONE", "## Next part (#602)"],
        ["- [x] Wire it", ""],
    ],
)
def test_next_line_of_another_item_is_not_evidence(lines):
    assert _flagged(lines, added=[1]) == [1]


def test_evidence_two_lines_down_does_not_count():
    assert _flagged(["- [x] Wire it", "  more prose", "  (#602)"], added=[1]) == [1]


@pytest.mark.parametrize(
    "line",
    [
        "- [ ] Not done yet",
        "Status: not done",
        "Status: partly built (2026-12-24)",
        "Status: pending",
        "**Status:** DRAFT, awaiting review",
        "| Done row must never be promoted to finalizing | yes |",
        "| `isDoneStatus` | helper |",
        "The work is done and shipped.",
        "See the `- [x]` convention above.",
        "### B1 SHIPPED feature: repoint the citing spec",
        "## Done criteria",
        "| Status: Ready | label |",
    ],
)
def test_lines_that_do_not_mark_done_pass(line):
    assert _flagged([line]) == []


@pytest.mark.parametrize(
    "text",
    [
        "date 2026-12-24 only",  # a date is not a sha
        "1234567 widgets",  # digits only is a count, not a sha
        "issue #abc anchor",
        "time 12:30",
        "v2.0 release",
        "see [the plan](#3-the-plan)",  # a heading link, not issue 3
    ],
)
def test_things_that_look_like_evidence_but_are_not(text):
    assert _flagged([f"- [x] Wire it, {text}"]) == [1]


def test_escape_with_a_reason_passes():
    assert _flagged(["- [x] Owner listened to the render. evidence: none (owner ear check, no artifact)"]) == []


@pytest.mark.parametrize(
    "line",
    [
        "- [x] Wire it evidence: none",
        "- [x] Wire it evidence: none ()",
        "- [x] Wire it evidence: none (   )",
    ],
)
def test_escape_without_a_reason_is_still_flagged(line):
    assert _flagged([line]) == [1]


def test_escape_on_the_next_line_does_not_count():
    assert _flagged(["- [x] Wire it", "evidence: none (because)"], added=[1]) == [1]


def test_only_added_lines_are_checked():
    lines = ["- [x] old tick with nothing", "- [x] new tick with nothing"]
    assert _flagged(lines, added=[2]) == [2]


def test_lines_inside_a_code_fence_are_ignored():
    lines = ["```", "- [x] an example of the rule", "Status: done", "```", "- [x] real"]
    assert _flagged(lines) == [5]


@pytest.mark.parametrize(
    "lines",
    [
        ["```x```", "- [x] after inline code"],  # one-line backticks are not a fence
        ["```", "~~~", "```", "- [x] after the block"],  # ~~~ inside a ``` block does not close it
        ["````", "```", "````", "- [x] after the block"],  # a shorter run does not close a longer one
        ["```", "``` not a close", "```", "- [x] after the block"],
    ],
)
def test_fence_edges_follow_commonmark(lines):
    assert _flagged(lines) == [len(lines)]


def test_next_line_inside_a_fence_is_not_evidence():
    assert _flagged(["- [x] Wire it", "```", "#602", "```"], added=[1]) == [1]


def test_reworded_old_done_marker_is_carried_over():
    removed = ["- [x] Wire the collector (2026-12-19)"]
    assert _flagged(["- [x] Wire the collector queue (2026-12-19)"], removed=removed) == []


def test_tick_flip_is_not_carried_over():
    removed = ["- [ ] Wire the collector"]
    assert _flagged(["- [x] Wire the collector"], removed=removed) == [1]


def test_one_removed_marker_carries_over_only_one_added_line():
    removed = ["- [x] Wire the collector"]
    assert _flagged(["- [x] Wire the collector", "- [x] Wire the collector"], removed=removed) == [2]


def test_carry_over_pairs_with_the_closest_removed_marker():
    # The first line is close to both removed lines but closest to the second. Paired with the
    # first instead, the second added line (an unchanged copy of it) would be left unmatched.
    removed = ["- [x] Wire the collector queue", "- [x] Wire the collector queue and the batching layer"]
    added = ["- [x] Wire the collector queue and batch", "- [x] Wire the collector queue"]
    assert _flagged(added, removed=removed) == []


def test_unrelated_removed_marker_does_not_carry_over():
    removed = ["- [x] Delete the old theme file"]
    assert _flagged(["- [x] Wire the collector queue"], removed=removed) == [1]


# ---- the diff path, against real git ----


def _clean_env():
    # Inside a git hook (the pre-push gate runs this file) git exports GIT_DIR, GIT_INDEX_FILE
    # and friends. Inherited, they point every git call below at the REAL repository: an
    # `init` there flips core.bare and a `config` writes into its .git/config. Drop them all.
    return {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}


def _git(repo, *args):
    return subprocess.run(
        ["git", "-C", str(repo), *args], check=True, capture_output=True, text=True, env=_clean_env()
    ).stdout


def _commit(repo, rel, text, message):
    path = repo / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    _git(repo, "add", "-A")
    _git(repo, "commit", "-q", "-m", message)
    return _git(repo, "rev-parse", "HEAD").strip()


@pytest.fixture
def repo(tmp_path, monkeypatch):
    # The script under test calls git from this process, so it must not inherit them either.
    for key in [k for k in os.environ if k.startswith("GIT_")]:
        monkeypatch.delenv(key)
    _git(tmp_path, "init", "-q", "-b", "studio-2.0")
    git_dir = Path(_git(tmp_path, "rev-parse", "--absolute-git-dir").strip()).resolve()
    assert git_dir == (tmp_path / ".git").resolve(), f"refusing to configure {git_dir}: not the throwaway repo"
    _git(tmp_path, "config", "user.email", "t@example.com")
    _git(tmp_path, "config", "user.name", "t")
    _git(tmp_path, "config", "commit.gpgsign", "false")
    monkeypatch.chdir(tmp_path)
    return tmp_path


def test_unchanged_old_lines_are_ignored_and_new_ones_flagged(repo):
    old = "# Plan\n\n- [x] old tick, no evidence\nStatus: done\n- [ ] todo\n"
    base = _commit(repo, "design-docs/plans/a.md", old, "base")
    _git(repo, "checkout", "-q", "-b", "work")
    new = old.replace("- [ ] todo", "- [x] todo") + "- [x] with evidence (#7)\n"
    head = _commit(repo, "design-docs/plans/a.md", new, "work")
    findings = mod.run(base, head)
    assert [(f.path, f.line) for f in findings] == [("design-docs/plans/a.md", 5)]


def test_diff_is_taken_from_the_merge_base_not_the_base_tip(repo):
    _commit(repo, "design-docs/plans/a.md", "# Plan\n- [x] old, nothing behind it\n", "base")
    _git(repo, "checkout", "-q", "-b", "work")
    head = _commit(repo, "design-docs/plans/b.md", "- [x] mine (#1)\n", "work")
    _git(repo, "checkout", "-q", "studio-2.0")
    # The base branch drops the old line. Diffed from the base TIP, the branch would appear to
    # add it back; from the merge base it is not this branch's change.
    _commit(repo, "design-docs/plans/a.md", "# Plan\n", "base moves")
    assert mod.run("studio-2.0", head) == []


def test_files_outside_plans_and_non_markdown_are_ignored(repo):
    base = _commit(repo, "README.md", "x\n", "base")
    _commit(repo, "design-docs/specs/s.md", "- [x] spec tick\n", "spec")
    head = _commit(repo, "design-docs/plans/notes.txt", "- [x] text file\n", "txt")
    assert mod.run(base, head) == []


def test_renamed_file_only_checks_changed_lines(repo):
    body = "".join(f"- [x] old item {i} with nothing behind it\n" for i in range(20))
    base = _commit(repo, "design-docs/plans/active/p.md", body, "base")
    (repo / "design-docs/plans/reference").mkdir(parents=True)
    _git(repo, "mv", "design-docs/plans/active/p.md", "design-docs/plans/reference/p.md")
    _git(repo, "commit", "-q", "-m", "move")
    head = _git(repo, "rev-parse", "HEAD").strip()
    assert mod.run(base, head) == []


def test_content_lines_that_look_like_diff_headers_are_still_read(repo):
    base = _commit(repo, "design-docs/plans/a.md", "-- old dashes\nkeep\n", "base")
    head = _commit(repo, "design-docs/plans/a.md", "++ plus\nkeep\n- [x] new tick\n", "work")
    assert [f.line for f in mod.run(base, head)] == [3]


def test_main_exit_codes(repo, capsys):
    base = _commit(repo, "design-docs/plans/a.md", "# Plan\n", "base")
    head = _commit(repo, "design-docs/plans/a.md", "# Plan\n- [x] nothing\n", "work")
    assert mod.main(["--base", base, "--head", head]) == 1
    assert "design-docs/plans/a.md:2: ticked checkbox" in capsys.readouterr().out
    assert mod.main(["--base", head, "--head", head]) == 0


def test_main_fails_closed_when_git_cannot_resolve_a_ref(repo, capsys):
    _commit(repo, "design-docs/plans/a.md", "# Plan\n", "base")
    assert mod.main(["--base", "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef", "--head", "HEAD"]) == 2
    assert "not a pass" in capsys.readouterr().err


def test_a_noprefix_git_config_does_not_hide_findings(repo):
    _git(repo, "config", "diff.noprefix", "true")
    _git(repo, "config", "diff.mnemonicPrefix", "true")
    base = _commit(repo, "design-docs/plans/a.md", "# Plan\n", "base")
    head = _commit(repo, "design-docs/plans/a.md", "# Plan\n- [x] nothing\n", "work")
    assert [f.line for f in mod.run(base, head)] == [2]


@pytest.mark.parametrize("name", ['we"ird.md', "back\\slash.md", "tab\there.md", "café.md"])
def test_quoted_and_non_ascii_paths_are_read(repo, name):
    base = _commit(repo, "design-docs/plans/keep.md", "x\n", "base")
    head = _commit(repo, f"design-docs/plans/{name}", "- [x] nothing\n", "work")
    assert [(f.path, f.line) for f in mod.run(base, head)] == [(f"design-docs/plans/{name}", 1)]


@pytest.mark.parametrize("middle", ["x\u2028y\fz", "x\u2028+y", "x\u0085+y"])
def test_unicode_line_separators_do_not_shift_line_numbers(repo, middle):
    base = _commit(repo, "design-docs/plans/a.md", "# Plan\n", "base")
    head = _commit(repo, "design-docs/plans/a.md", f"# Plan\n{middle}\n- [x] after\n", "work")
    assert [f.line for f in mod.run(base, head)] == [3]


def test_crlf_files_are_read(repo):
    base = _commit(repo, "design-docs/plans/a.md", "# Plan\r\n", "base")
    head = _commit(repo, "design-docs/plans/a.md", "# Plan\r\n- [x] nothing\r\n- [x] ok\r\n  (#5)\r\n", "work")
    assert [f.line for f in mod.run(base, head)] == [2]


def test_an_unreadable_diff_header_fails_closed():
    with pytest.raises(mod.GitError):
        mod.parse_diff("diff --git x y\n--- x\n+++ weird/path.md\n@@ -0,0 +1 @@\n+- [x] t\n")


def test_a_line_separator_in_the_diff_does_not_pull_in_an_old_line(repo):
    # Split on U+2028, the one changed line would count as two added lines, and the
    # unchanged old tick below it would be read as added.
    base = _commit(repo, "design-docs/plans/a.md", "# Plan\nold\n- [x] old tick\n", "base")
    head = _commit(repo, "design-docs/plans/a.md", "# Plan\nx\u2028+y\n- [x] old tick\n", "work")
    assert mod.run(base, head) == []
