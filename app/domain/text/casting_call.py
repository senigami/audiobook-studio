"""Casting Call: find who speaks each quotation, by rules alone.

Deterministic and local: no model, no network. A quotation gets a speaker only
when a dialogue tag beside it names one ("said Marcus", "Marcus said"), or,
marked as needing review, when the tag is a pronoun ("she said") and someone was
named earlier. A line another app sent as unsettled is listed too, named or not.
Everything returned is a suggestion; nothing here writes anything.
"""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from typing import Sequence

CASTING_CALL_VERSION = 2

# The words name the speaker, or only say "he" or "she" (#810).
BASIS_TEXT = "text"
BASIS_PRONOUN = "pronoun"

# A quotation left open runs on into the next lines; a stray mark must not
# swallow the chapter.
_MAX_OPEN_LINES = 6

_SPEECH_VERBS = (
    "said says asked asks replied replies answered answers whispered whispers shouted shouts "
    "cried cries called calls yelled yells muttered mutters murmured murmurs added adds "
    "continued continues snapped snaps growled growls sighed sighs laughed laughs demanded demands "
    "exclaimed exclaims insisted insists agreed agrees began begins warned warns begged begs "
    "hissed hisses groaned groans gasped gasps promised promises announced announces admitted admits "
    "explained explains wondered wonders suggested suggests repeated repeats protested protests "
    "remarked remarks observed observes declared declares interrupted interrupts screamed screams "
    "sobbed sobs pleaded pleads stammered stammers grumbled grumbles barked barks roared roars "
    "breathed breathes offered offers urged urges mumbled mumbles chuckled chuckles"
).split()
_VERB = r"(?:%s)" % "|".join(_SPEECH_VERBS)
_TITLE = r"(?:(?:Mr|Mrs|Ms|Miss|Dr|Sir|Lady|Lord|Captain|Professor|Aunt|Uncle)\.?\s+)"
_LETTERS = r"A-Za-z\u00C0-\u024F"
_WORD = rf"[A-Z\u00C0-\u00D6\u00D8-\u00DE][{_LETTERS}'\u2019-]*"
# A name starts a word: without the look-behind a search retries from every
# letter of a long run, which takes quadratic time.
_NAME = rf"(?P<name>(?<![{_LETTERS}'\u2019-]){_TITLE}?{_WORD}(?:\s+{_WORD}){{0,2}})"
_PRONOUN = r"(?P<pronoun>he|she|they|He|She|They)"
# Capitalised words that open a clause without naming anyone.
_NOT_NAMES = frozenset(
    "the a an he she they it we you i then and but so when after before his her their my our your "
    "this that these those there here what who why how where no yes nobody everyone someone somebody "
    "everybody nothing one each both all some".split()
)

_AFTER_TAGS = (
    (re.compile(rf"^[\s,]*{_VERB}\s+{_NAME}"), BASIS_TEXT),
    (re.compile(rf"^[\s,]*{_NAME}\s+{_VERB}\b"), BASIS_TEXT),
    (re.compile(rf"^[\s,]*{_VERB}\s+{_PRONOUN}\b"), BASIS_PRONOUN),
    (re.compile(rf"^[\s,]*{_PRONOUN}\s+{_VERB}\b"), BASIS_PRONOUN),
)
# A tag before a quotation leads into it with a comma or a colon.
_BEFORE_TAGS = (
    (re.compile(rf"\b{_VERB}\s+{_NAME}\s*[,:]\s*$"), BASIS_TEXT),
    (re.compile(rf"{_NAME}\s+{_VERB}\s*[,:]\s*$"), BASIS_TEXT),
    (re.compile(rf"\b{_VERB}\s+{_PRONOUN}\s*[,:]\s*$"), BASIS_PRONOUN),
    (re.compile(rf"\b{_PRONOUN}\s+{_VERB}\s*[,:]\s*$"), BASIS_PRONOUN),
)


@dataclass(frozen=True)
class CastingLine:
    """One line of the chapter, in reading order."""

    id: str
    text: str
    # The user already gave this line a character or a voice.
    assigned: bool = False
    # Read by the audiobook; a stage direction is not.
    spoken: bool = True
    # Stored as unsettled, with how it was decided so far.
    needs_review: bool = False
    basis: str = ""


@dataclass(frozen=True)
class CastingSuggestion:
    line_id: str
    # Code point offsets into the line's text, quotation marks included.
    start: int
    end: int
    quote: str
    # None when the line is unsettled and no dialogue tag names anyone.
    name: str | None
    basis: str
    # Shown to the person and never accepted unless they choose a speaker.
    needs_review: bool
    # The word the tag used, when it was a pronoun.
    pronoun: str = ""

    @property
    def id(self) -> str:
        # The name is part of it: an id shown for Ann must not accept Ben
        # after the tag is rewritten in another window.
        name = hashlib.sha256((self.name or "").encode()).hexdigest()[:8]
        return f"{self.line_id}:{self.start}:{self.end}:{name}"


@dataclass
class _Quote:
    # (line index, start, end) for each line the quotation runs through.
    pieces: list[tuple[int, int, int]]
    closed: bool = False


def _find_quotes(lines: Sequence[CastingLine]) -> list[_Quote]:
    quotes: list[_Quote] = []
    current: _Quote | None = None
    opened_with = ""
    for index, line in enumerate(lines):
        if not line.spoken:
            continue
        text = line.text
        start = 0 if current else None
        if current and index - current.pieces[0][0] >= _MAX_OPEN_LINES:
            # Never closed: keep only the line it opened on.
            del current.pieces[1:]
            current, start = None, None
        for position, char in enumerate(text):
            if current is None:
                if char in "\u201c\"":
                    current, opened_with, start = _Quote(pieces=[]), char, position
                    quotes.append(current)
            elif (opened_with == "\u201c" and char == "\u201d") or (opened_with == '"' and char == '"'):
                current.pieces.append((index, start, position + 1))
                current.closed = True
                current, start = None, None
        if current is not None:
            current.pieces.append((index, start, len(text)))
            # A paragraph break ends an open quotation.
            if "\n" in text[start:]:
                current, start = None, None
    return quotes


def _clean_name(raw: str) -> str | None:
    words = raw.split()
    # "Then Marcus said": the clause opener is not part of the name.
    while words and words[0].rstrip(".").lower() in _NOT_NAMES:
        words.pop(0)
    kept: list[str] = []
    for word in words:
        if word.rstrip(".").lower() in _NOT_NAMES:
            break
        kept.append(word)
    # "said Marcus's brother" names the brother, who has no name here.
    if kept and kept[-1].endswith(("'s", "\u2019s")):
        return None
    name = " ".join(kept).strip(" ,.'\u2019-")
    return name or None


def _read_tag(text: str, patterns) -> tuple[str | None, str, str] | None:
    """(name or None for a pronoun, basis, pronoun) for the first tag pattern that fits."""
    for pattern, basis in patterns:
        match = pattern.search(text)
        if not match:
            continue
        if basis == BASIS_PRONOUN:
            return None, basis, match.group("pronoun").lower()
        name = _clean_name(match.group("name"))
        if name:
            return name, basis, ""
    return None


def _narration_after(lines: Sequence[CastingLine], quotes: list[_Quote], number: int) -> str:
    index, _, end = quotes[number].pieces[-1]
    text = lines[index].text
    following = quotes[number + 1].pieces[0] if number + 1 < len(quotes) else None
    stop = following[1] if following and following[0] == index else len(text)
    after = text[end:stop]
    if after.strip() or stop != len(text):
        return after
    # The tag can be the next line: "Stop." / said Marcus.
    next_index = index + 1
    while next_index < len(lines) and not lines[next_index].spoken:
        next_index += 1
    if next_index >= len(lines) or "\n" in text[end:]:
        return ""
    next_text = lines[next_index].text
    stop = following[1] if following and following[0] == next_index else len(next_text)
    return next_text[:stop]


def _narration_before(lines: Sequence[CastingLine], quotes: list[_Quote], number: int) -> str:
    index, start, _ = quotes[number].pieces[0]
    text = lines[index].text
    earlier = quotes[number - 1].pieces[-1] if number > 0 else None
    begin = earlier[2] if earlier and earlier[0] == index else 0
    before = text[begin:start]
    if before.strip() or begin != 0:
        return before
    previous_index = index - 1
    while previous_index >= 0 and not lines[previous_index].spoken:
        previous_index -= 1
    if previous_index < 0:
        return ""
    previous_text = lines[previous_index].text
    begin = earlier[2] if earlier and earlier[0] == previous_index else 0
    return previous_text[begin:]


def suggest_cast(lines: Sequence[CastingLine]) -> list[CastingSuggestion]:
    """Suggest a speaker for each quotation a dialogue tag attributes.

    A line the user already assigned is read for context and never suggested.
    """
    quotes = _find_quotes(lines)
    suggestions: list[CastingSuggestion] = []
    last_named: str | None = None
    for number, quote in enumerate(quotes):
        if not quote.closed:
            continue
        tag = _read_tag(_narration_after(lines, quotes, number), _AFTER_TAGS) \
            or _read_tag(_narration_before(lines, quotes, number), _BEFORE_TAGS)
        if tag is None:
            continue
        name, basis, pronoun = tag
        if name is None:
            # A pronoun names nobody: fall back to whoever was last named.
            name = last_named
        else:
            last_named = name
        if name is None:
            continue
        for index, start, end in quote.pieces:
            line = lines[index]
            if line.assigned or not line.text[start:end].strip():
                continue
            suggestions.append(CastingSuggestion(
                line_id=line.id, start=start, end=end, quote=line.text[start:end].strip(),
                name=name, basis=basis, needs_review=line.needs_review or basis == BASIS_PRONOUN,
                pronoun=pronoun,
            ))
    return _with_unsettled_lines(lines, suggestions)


def _with_unsettled_lines(
    lines: Sequence[CastingLine], suggestions: list[CastingSuggestion]
) -> list[CastingSuggestion]:
    """Add each stored unsettled line no tag was read for, whole and unnamed."""
    found = {suggestion.line_id for suggestion in suggestions}
    for line in lines:
        text = line.text.strip()
        if not (line.needs_review and line.spoken and not line.assigned and text) or line.id in found:
            continue
        start = line.text.index(text)
        suggestions.append(CastingSuggestion(
            line_id=line.id, start=start, end=start + len(text), quote=text,
            name=None, basis=line.basis, needs_review=True,
        ))
    order = {line.id: index for index, line in enumerate(lines)}
    return sorted(suggestions, key=lambda s: (order[s.line_id], s.start))


def match_character(name: str, characters: Sequence[dict], *, partial: bool = True) -> dict | None:
    """The existing character a suggested name means, or None for a new one.

    An exact match on a name or alias wins. Otherwise one word of a single
    character's name ("Marcus" for "Marcus Reed") is enough; two characters
    sharing that word match neither. ``partial=False`` is for a name a person
    typed, which means exactly that name.
    """
    wanted = name.casefold()

    def names_of(character: dict) -> list[str]:
        aliases = character.get("aliases")
        if isinstance(aliases, str):
            try:
                parsed = json.loads(aliases)
            except ValueError:
                parsed = aliases.split(",")
            aliases = parsed if isinstance(parsed, list) else [aliases]
        values = [character.get("name"), character.get("display_name"), *(aliases or [])]
        return [str(value).strip().casefold() for value in values if value and str(value).strip()]

    for character in characters:
        if wanted in names_of(character):
            return character
    if not partial:
        return None
    sharing = [
        character for character in characters
        if any(wanted in known.split() for known in names_of(character))
    ]
    return sharing[0] if len(sharing) == 1 else None
