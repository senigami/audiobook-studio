"""Unit tests for app.utils.text.lexicon.apply_lexicon.

TDD: these tests are written before the implementation.
R1: each assertion must fail on missing/pre-fix code.
"""

from app.utils.text.lexicon import apply_lexicon


# ---------------------------------------------------------------------------
# Identity / empty-list invariant
# ---------------------------------------------------------------------------

def test_empty_entries_returns_text_unchanged():
    """Zero entries → identity."""
    text = "The quick brown fox."
    assert apply_lexicon(text, []) == text


# ---------------------------------------------------------------------------
# Basic substitution
# ---------------------------------------------------------------------------

def test_simple_word_replaced():
    entries = [{"word": "cat", "replacement": "kitten"}]
    assert apply_lexicon("The cat sat.", entries) == "The kitten sat."


def test_multiple_occurrences_replaced():
    entries = [{"word": "dog", "replacement": "hound"}]
    result = apply_lexicon("The dog saw another dog.", entries)
    assert result == "The hound saw another hound."


# ---------------------------------------------------------------------------
# Case-insensitivity
# ---------------------------------------------------------------------------

def test_replacement_is_case_insensitive():
    entries = [{"word": "Cat", "replacement": "kitten"}]
    result = apply_lexicon("The cat sat with the Cat.", entries)
    # Both "cat" and "Cat" should become "kitten"
    assert "cat" not in result.lower()
    assert result.count("kitten") == 2


# ---------------------------------------------------------------------------
# Whole-word boundary enforcement
# ---------------------------------------------------------------------------

def test_no_partial_match_prefix():
    """'cat' must not match inside 'category'."""
    entries = [{"word": "cat", "replacement": "kitten"}]
    result = apply_lexicon("The category is large.", entries)
    assert result == "The category is large."


def test_no_partial_match_suffix():
    """'cat' must not match inside 'tomcat'."""
    entries = [{"word": "cat", "replacement": "kitten"}]
    result = apply_lexicon("My tomcat is old.", entries)
    assert result == "My tomcat is old."


def test_word_at_start_of_string():
    entries = [{"word": "Hello", "replacement": "Hi"}]
    result = apply_lexicon("Hello world.", entries)
    assert result.startswith("Hi")


def test_word_at_end_of_string():
    entries = [{"word": "world", "replacement": "earth"}]
    result = apply_lexicon("Hello world", entries)
    assert result.endswith("earth")


# ---------------------------------------------------------------------------
# Punctuation-adjacent words
# ---------------------------------------------------------------------------


def test_word_after_comma():
    entries = [{"word": "cat", "replacement": "kitten"}]
    result = apply_lexicon("Dogs, cats, and birds — wait, cat!", entries)
    # "cats" must not match (not whole word), "cat" at end must match
    assert "cats" in result
    assert result.endswith("kitten!")


def test_word_inside_quotes():
    entries = [{"word": "cat", "replacement": "kitten"}]
    result = apply_lexicon('"cat" is fine.', entries)
    assert "kitten" in result


# ---------------------------------------------------------------------------
# Multiple entries
# ---------------------------------------------------------------------------

def test_multiple_entries_all_applied():
    entries = [
        {"word": "cat", "replacement": "kitten"},
        {"word": "dog", "replacement": "puppy"},
    ]
    result = apply_lexicon("The cat and the dog.", entries)
    assert result == "The kitten and the puppy."


def test_entry_replacement_cascades_onto_prior_replacement():
    """Real, current behavior: because apply_lexicon() re-assigns `result`
    and threads it through each entry in turn, a later entry CAN match text
    inserted by an earlier entry in the same call -- entry A ('cat'->'kitten')
    followed by entry B ('kitten'->'REPLACED') does cascade, landing on
    'A REPLACED.' rather than leaving the freshly-inserted 'kitten' alone.
    This pins the actual sequential-cascade contract instead of vacuously
    accepting either behavior.
    """
    entries = [
        {"word": "cat", "replacement": "kitten"},
        {"word": "kitten", "replacement": "REPLACED"},
    ]
    result = apply_lexicon("A cat.", entries)
    assert result == "A REPLACED."
