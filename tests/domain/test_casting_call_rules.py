"""Casting Call's rules: who a dialogue tag says is speaking, and nothing it cannot read."""

from app.domain.text.casting_call import CastingLine, match_character, suggest_cast


def _lines(*texts, assigned=(), unspoken=()):
    return [
        CastingLine(id=f"l{i}", text=text, assigned=i in assigned, spoken=i not in unspoken)
        for i, text in enumerate(texts, start=1)
    ]


def _found(lines):
    return [(s.line_id, s.quote, s.name, s.basis, s.unsure) for s in suggest_cast(lines)]


def test_said_name_after_the_quotation():
    assert _found(_lines("\u201cWho goes there?\u201d said Marcus.")) == [
        ("l1", "\u201cWho goes there?\u201d", "Marcus", "said_name", False),
    ]


def test_name_said_after_the_quotation_with_straight_marks_and_a_title():
    assert _found(_lines('"Nobody," Dr. Jane Okoro replied quietly.')) == [
        ("l1", '"Nobody,"', "Dr. Jane Okoro", "name_said", False),
    ]


def test_a_tag_before_the_quotation_needs_a_comma_or_colon():
    assert _found(_lines("Marcus said, \u201cStop.\u201d", "Jane turned. \u201cNo.\u201d")) == [
        ("l1", "\u201cStop.\u201d", "Marcus", "name_said", False),
    ]


def test_the_offsets_cover_the_quotation_marks_and_nothing_else():
    text = "Then \u201cStop,\u201d said Marcus, \u201cright there.\u201d"
    first, second = suggest_cast(_lines(text))

    assert text[first.start:first.end] == "\u201cStop,\u201d"
    assert text[second.start:second.end] == "\u201cright there.\u201d"
    assert (first.name, second.name) == ("Marcus", "Marcus")
    assert first.id == f"l1:{first.start}:{first.end}" != second.id


def test_the_tag_may_be_the_next_line_or_the_one_before():
    assert _found(_lines("\u201cStop.\u201d", "said Marcus.", "Jane whispered:", "\u201cHide.\u201d")) == [
        ("l1", "\u201cStop.\u201d", "Marcus", "said_name", False),
        ("l4", "\u201cHide.\u201d", "Jane", "name_said", False),
    ]


def test_a_tag_across_a_paragraph_break_is_not_read():
    assert _found(_lines("\u201cStop.\u201d\n\n", "Marcus said nothing for a while.")) == []


def test_a_quotation_running_over_several_lines_is_suggested_on_each():
    assert _found(_lines("\u201cStop.", "Do not move,\u201d said Marcus.")) == [
        ("l1", "\u201cStop.", "Marcus", "said_name", False),
        ("l2", "Do not move,\u201d", "Marcus", "said_name", False),
    ]


def test_a_pronoun_falls_back_to_the_last_named_speaker_and_is_marked_unsure():
    assert _found(_lines("\u201cStop,\u201d said Marcus.", "\u201cNow,\u201d he added.", "\u201cWhy?\u201d asked she.")) == [
        ("l1", "\u201cStop,\u201d", "Marcus", "said_name", False),
        ("l2", "\u201cNow,\u201d", "Marcus", "pronoun", True),
        ("l3", "\u201cWhy?\u201d", "Marcus", "pronoun", True),
    ]


def test_a_pronoun_with_nobody_named_yet_suggests_nothing():
    assert _found(_lines("\u201cStop,\u201d she said.")) == []


def test_untagged_speech_and_plain_narration_get_no_suggestion():
    assert _found(_lines(
        "\u201cStop.\u201d",
        "The old man said nothing.",
        "\u201cGo,\u201d the captain said.",
        "Marcus said he would go.",
    )) == []


def test_a_clause_opener_is_not_part_of_the_name():
    assert _found(_lines("\u201cStop.\u201d Then Marcus shouted again.")) == [
        ("l1", "\u201cStop.\u201d", "Marcus", "name_said", False),
    ]


def test_a_line_the_user_assigned_is_read_for_context_but_never_suggested():
    lines = _lines("\u201cStop,\u201d said Marcus.", "\u201cNow,\u201d he added.", assigned={1})

    assert _found(lines) == [("l2", "\u201cNow,\u201d", "Marcus", "pronoun", True)]


def test_a_stage_direction_is_never_read_as_speech_or_as_a_tag():
    assert _found(_lines("\u201cStop.\u201d", "said Marcus.", unspoken={2})) == []


def test_a_stray_opening_mark_does_not_swallow_the_chapter():
    lines = _lines("\u201cStop.", *["More narration here."] * 8, "\u201cGo,\u201d said Jane.")

    assert _found(lines) == [("l10", "\u201cGo,\u201d", "Jane", "said_name", False)]


def test_the_same_chapter_always_gets_the_same_suggestions():
    lines = _lines("\u201cStop,\u201d said Marcus.", "\u201cWhy?\u201d Jane asked.", "\u201cBecause,\u201d he said.")

    assert suggest_cast(lines) == suggest_cast(lines)


def test_a_suggested_name_finds_the_character_it_means():
    reed = {"id": "c1", "name": "Marcus Reed", "aliases": '["The Captain"]'}
    jane = {"id": "c2", "name": "Jane", "display_name": "Lady Jane"}
    twin_a, twin_b = {"id": "c3", "name": "Tom Hale"}, {"id": "c4", "name": "Ann Hale"}
    cast = [reed, jane, twin_a, twin_b]

    assert match_character("marcus reed", cast) is reed
    assert match_character("Marcus", cast) is reed
    assert match_character("the captain", cast) is reed
    assert match_character("Lady Jane", cast) is jane
    assert match_character("Hale", cast) is None, "two characters share the word"
    assert match_character("Pip", cast) is None


def test_a_name_is_only_read_from_the_start_of_a_word():
    # Reading from inside a word also made one long run of capitals take
    # quadratic time: 20,000 letters took about five seconds.
    assert _found(_lines("The eBay said: \u201cSold.\u201d")) == []


def test_a_possessive_after_the_verb_names_nobody():
    assert _found(_lines("\u201cStop,\u201d said Marcus\u2019s brother.")) == []


def test_a_name_may_start_with_an_accented_capital():
    assert _found(_lines("\u201cStop,\u201d said \u00c9lise.")) == [
        ("l1", "\u201cStop,\u201d", "\u00c9lise", "said_name", False),
    ]
