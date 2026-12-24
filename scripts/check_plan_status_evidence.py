#!/usr/bin/env python3
"""Fails when a changed plan-doc line marks something done without evidence (#197, option A).

Why: a status marker written by whoever did the work is an intention recorded once, not a
measurement. The 2026-08-24 audit found markers wrong in both directions, mostly with nothing
behind them. This check makes a new "done" marker carry a pointer someone can follow.

Scope: only lines ADDED under design-docs/plans/ (*.md) between the merge base of --base and
--head, so the old docs are not mass-flagged. An edit to a line that was already a done marker
(a reword, a date added, a move) is treated as carried over, not new.

A done marker passes when the same line, or the next line when it continues the same item (a
wrapped line or a nested sub-item, not a sibling item, table row or heading), carries evidence
(EVIDENCE below), or
the line itself says `evidence: none (why)` for an honest exception. Lines inside fenced code
blocks are ignored (examples of the rule are not markers).

Exit codes: 0 clean, 1 offending lines found, 2 the check could not run (a git command failed).
An unknown diff is never reported as a clean one.

Run: python scripts/check_plan_status_evidence.py [--base origin/studio-2.0] [--head HEAD]
"""
from __future__ import annotations

import argparse
import difflib
import re
import subprocess
import sys
from dataclasses import dataclass

PLANS_DIR = "design-docs/plans/"

# Where a line says something is finished. (name, pattern, reason printed on failure)
DONE_MARKERS: list[tuple[str, re.Pattern[str], str]] = [
    (
        "ticked-box",
        re.compile(r"^\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[[xX]\]"),
        "ticked checkbox",
    ),
    (
        "status-line",
        # "Status: done", "**Status:** shipped", "- STATUS: complete", "status: built" (front matter).
        # The done word must open the value, so "Status: not done" and "Status: partly built" pass.
        re.compile(
            r"^\s*(?:>\s*)*(?:[-*+]\s+)?[*_]*status[*_]*\s*:\s*[*_]*\s*(?:[^\w\s*_]+\s*)?"
            r"(?:done|built|shipped|complete|completed)\b",
            re.IGNORECASE,
        ),
        "status line says done/built/shipped/complete",
    ),
    (
        "done-cell",
        # A table cell that opens with DONE/Shipped/Built/Complete (optionally bold, struck or
        # after a tick emoji), followed by the cell end, punctuation, bold close or a date.
        # "| Done row must never..." is prose about a state, not a marker, and passes.
        re.compile(
            r"\|\s*(?:~~[^|]*?~~\s*)?[*_]*\s*(?:✅\s*)?"
            r"(?:done|shipped|built|complete|completed)\b[*_]*\s*(?:[|;:.(\u2014\u2013-]|\*\*|\s+\d)",
            re.IGNORECASE,
        ),
        "table cell marks done/shipped/built/complete",
    ),
    (
        "tick-cell",
        re.compile(r"\|\s*(?:~~[^|]*?~~\s*)?(?:✅\s*)+\|"),
        "table cell is a tick emoji",
    ),
]

# What counts as a pointer to the real artifact. (name, pattern)
EVIDENCE: list[tuple[str, re.Pattern[str]]] = [
    # PR or issue number: #123. Not "#abc" (heading anchor) and not part of a word or entity.
    ("issue-or-pr", re.compile(r"(?<![\w&/])#\d{1,6}\b")),
    # A GitHub pull, issue or commit URL.
    ("github-url", re.compile(r"github\.com/[\w.-]+/[\w.-]+/(?:pull|pulls|issues|commit)/\w+")),
    # A commit sha, 7 to 40 hex chars, with at least one letter and one digit so plain
    # numbers (dates, counts) and hex-only words do not pass for one.
    ("commit-sha", re.compile(r"(?<![\w-])(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}(?![\w-])")),
    # A repo path with a line: app/tts_server/server.py:493, StatusOrb.tsx:197, doc.md:44-52.
    ("path-line", re.compile(r"[\w./-]*\w\.[A-Za-z][\w]*:\d+")),
]

# Honest exception, written on the marker line itself: "evidence: none (owner decision, no code)".
ESCAPE = re.compile(r"evidence:\s*none\s*\(\s*[^)\s][^)]*\)", re.IGNORECASE)

FENCE = re.compile(r"^\s*(```|~~~)")

# A reworded done marker counts as carried over when it is this similar to a removed done marker.
CARRY_OVER_RATIO = 0.75


@dataclass
class Finding:
    path: str
    line: int
    reason: str
    text: str

    def render(self) -> str:
        return f"{self.path}:{self.line}: {self.reason}, no evidence on this or the next line: {self.text.strip()}"


def done_reason(line: str) -> str | None:
    for _name, pattern, reason in DONE_MARKERS:
        if pattern.search(line):
            return reason
    return None


def has_evidence(line: str) -> bool:
    return any(pattern.search(line) for _name, pattern in EVIDENCE)


def has_escape(line: str) -> bool:
    return bool(ESCAPE.search(line))


LIST_ITEM = re.compile(r"^(\s*)(?:>\s*)*(?:[-*+]|\d+[.)])\s")
NEW_BLOCK = re.compile(r"^\s*(?:\||#)")


def continues(marker: str, following: str) -> bool:
    """Whether `following` continues the marker's own item rather than starting the next one.

    Evidence on the next line only counts for the marker above it: a table row, a heading or a
    sibling list item is a different item, and its pointer says nothing about this one.
    """
    if not following.strip() or NEW_BLOCK.match(following) or NEW_BLOCK.match(marker):
        return False
    item = LIST_ITEM.match(following)
    if item is None:
        return True
    own = LIST_ITEM.match(marker)
    return own is not None and len(item.group(1)) > len(own.group(1))


def fenced_lines(lines: list[str]) -> set[int]:
    """1-based numbers of lines inside (or opening/closing) fenced code blocks."""
    inside = False
    fenced: set[int] = set()
    for number, line in enumerate(lines, start=1):
        if FENCE.match(line):
            fenced.add(number)
            inside = not inside
        elif inside:
            fenced.add(number)
    return fenced


def check_file(path: str, new_lines: list[str], added: list[int], removed: list[str]) -> list[Finding]:
    """Check the added lines of one file.

    new_lines: the whole file at head. added: 1-based numbers of added lines. removed: the text of
    every removed line in this file's diff (used to tell a reworded old marker from a new one).
    """
    fenced = fenced_lines(new_lines)
    old_done = [text for text in removed if done_reason(text)]
    findings: list[Finding] = []
    for number in added:
        if number in fenced or number > len(new_lines):
            continue
        text = new_lines[number - 1]
        reason = done_reason(text)
        if reason is None:
            continue
        if has_escape(text) or has_evidence(text):
            continue
        if number < len(new_lines) and number + 1 not in fenced:
            following = new_lines[number]
            if continues(text, following) and has_evidence(following):
                continue
        match = _carried_over(text, old_done)
        if match is not None:
            old_done.remove(match)
            continue
        findings.append(Finding(path, number, reason, text))
    return findings


def _carried_over(text: str, old_done: list[str]) -> str | None:
    stripped = text.strip()
    for old in old_done:
        if difflib.SequenceMatcher(None, stripped, old.strip()).ratio() >= CARRY_OVER_RATIO:
            return old
    return None


HUNK = re.compile(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@")


def parse_diff(diff: str) -> dict[str, tuple[list[int], list[str]]]:
    """Map path -> (added line numbers, removed line texts) from `git diff -U0` output."""
    files: dict[str, tuple[list[int], list[str]]] = {}
    path: str | None = None
    in_header = False
    next_new = 0
    for raw in diff.splitlines():
        if raw.startswith("diff --git "):
            path, in_header = None, True
            continue
        hunk = HUNK.match(raw)
        if hunk:
            in_header = False
            next_new = int(hunk.group(1))
            continue
        if in_header:
            # Only header lines may be read as headers: a removed content line "-- x" shows as
            # "--- x" and an added "++ x" as "+++ x", and those are content.
            if raw.startswith("+++ "):
                target = raw[4:].rstrip("\t")
                path = target[2:] if target.startswith("b/") else None
                if path is not None:
                    files.setdefault(path, ([], []))
            continue
        if path is None:
            continue
        if raw.startswith("+"):
            files[path][0].append(next_new)
            next_new += 1
        elif raw.startswith("-"):
            files[path][1].append(raw[1:])
    return {p: v for p, v in files.items() if p.startswith(PLANS_DIR) and p.endswith(".md")}


class GitError(RuntimeError):
    pass


def git(*args: str) -> str:
    proc = subprocess.run(
        ["git", "-c", "core.quotePath=false", *args],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
    )
    if proc.returncode != 0:
        raise GitError(f"git {' '.join(args)} failed (exit {proc.returncode}): {proc.stderr.strip()}")
    return proc.stdout


def default_base() -> str:
    for ref in ("origin/studio-2.0", "studio-2.0"):
        try:
            git("rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}")
            return ref
        except GitError:
            continue
    raise GitError("no --base given and neither origin/studio-2.0 nor studio-2.0 exists")


def run(base: str, head: str) -> list[Finding]:
    merge_base = git("merge-base", base, head).strip()
    diff = git("diff", "-U0", "--no-color", "--no-ext-diff", "-M", "--diff-filter=AMR", merge_base, head, "--", PLANS_DIR)
    findings: list[Finding] = []
    for path, (added, removed) in sorted(parse_diff(diff).items()):
        if not added:
            continue
        new_lines = git("show", f"{head}:{path}").splitlines()
        findings.extend(check_file(path, new_lines, added, removed))
    return findings


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--base", help="compare against the merge base with this ref (default origin/studio-2.0)")
    parser.add_argument("--head", default="HEAD", help="the commit to check (default HEAD)")
    args = parser.parse_args(argv)
    try:
        base = args.base or default_base()
        findings = run(base, args.head)
    except GitError as exc:
        print(f"plan status check could not run: {exc}", file=sys.stderr)
        print("This is not a pass.", file=sys.stderr)
        return 2
    for finding in findings:
        print(finding.render())
    if findings:
        print(
            f"\n{len(findings)} plan-doc line(s) mark something done without evidence. Add a PR or issue "
            "(#123), a commit sha, or a path:line on the same or the next line, or write "
            "'evidence: none (why)' on the line. See design-docs/plans/README.md."
        )
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
