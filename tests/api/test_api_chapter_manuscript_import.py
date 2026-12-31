"""Chapter import from .docx, .txt and .md manuscript files (#503)."""

import io
import os
import zipfile

import pytest

from app.utils.text.manuscript_import import (
    UnreadableManuscriptError,
    UnsupportedManuscriptError,
    docx_to_plain_text,
    manuscript_text_from_upload,
    markdown_to_plain_text,
)

W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def make_docx(paragraphs, extra_body=""):
    body = "".join(
        f'<w:p><w:r><w:t xml:space="preserve">{p}</w:t></w:r></w:p>' for p in paragraphs
    )
    xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        f'<w:document xmlns:w="{W}"><w:body>{body}{extra_body}</w:body></w:document>'
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", xml)
    return buf.getvalue()


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app
    return TestClient(fastapi_app)


@pytest.fixture
def clean_db(tmp_path):
    db_path = str(tmp_path / "test_manuscript_import.db")
    os.environ["DB_PATH"] = db_path
    import importlib
    import app.db.core
    importlib.reload(app.db.core)
    from app.db.core import init_db
    init_db()
    from app.core.boot import run_schema_migrations
    run_schema_migrations()
    yield


# --- parsing -----------------------------------------------------------------


def test_docx_paragraphs_become_blank_line_separated_text():
    data = make_docx(["It was a dark night.", "", "The ship came in."])
    assert docx_to_plain_text(data) == "It was a dark night.\n\nThe ship came in."


def test_docx_runs_in_one_paragraph_join_and_tabs_breaks_are_kept():
    extra = (
        "<w:p><w:r><w:t>Half</w:t></w:r><w:r><w:t>way</w:t></w:r>"
        "<w:r><w:tab/><w:t>out</w:t><w:br/><w:t>next</w:t></w:r></w:p>"
    )
    assert docx_to_plain_text(make_docx([], extra)) == "Halfway\tout\nnext"


def test_docx_that_is_not_a_zip_is_unreadable():
    with pytest.raises(UnreadableManuscriptError):
        docx_to_plain_text(b"plain text pretending to be Word")


def test_docx_without_a_body_is_unreadable():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("other.xml", "<x/>")
    with pytest.raises(UnreadableManuscriptError):
        docx_to_plain_text(buf.getvalue())


def test_docx_with_a_dtd_is_refused_before_parsing():
    xml = (
        '<?xml version="1.0"?><!DOCTYPE d [<!ENTITY a "aaaa">]>'
        f'<w:document xmlns:w="{W}"><w:body><w:p><w:r><w:t>&a;</w:t></w:r></w:p></w:body></w:document>'
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", xml)
    with pytest.raises(UnreadableManuscriptError):
        docx_to_plain_text(buf.getvalue())


def test_docx_in_utf16_cannot_hide_a_dtd_from_the_check():
    """The DTD byte check reads UTF-8; a UTF-16 body would slip a DTD past it."""
    xml = (
        '<?xml version="1.0" encoding="UTF-16"?><!DOCTYPE d [<!ENTITY a "aaaa">]>'
        f'<w:document xmlns:w="{W}"><w:body><w:p><w:r><w:t>&a;</w:t></w:r></w:p></w:body></w:document>'
    )
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", xml.encode("utf-16"))
    with pytest.raises(UnreadableManuscriptError):
        docx_to_plain_text(buf.getvalue())


def test_docx_text_box_is_read_once():
    """A text box sits inside its anchor paragraph and is stored twice (Choice and
    Fallback); its words must come out once, as their own paragraph."""
    mc = "http://schemas.openxmlformats.org/markup-compatibility/2006"
    box = '<w:txbxContent><w:p><w:r><w:t>Boxed words.</w:t></w:r></w:p></w:txbxContent>'
    extra = (
        f'<w:p xmlns:mc="{mc}"><w:r><w:t>Anchor line.</w:t></w:r><w:r><mc:AlternateContent>'
        f'<mc:Choice Requires="wps"><w:drawing>{box}</w:drawing></mc:Choice>'
        f'<mc:Fallback><w:pict>{box}</w:pict></mc:Fallback>'
        '</mc:AlternateContent></w:r></w:p>'
    )
    assert docx_to_plain_text(make_docx([], extra)) == "Anchor line.\n\nBoxed words."


def test_docx_body_over_the_size_cap_is_refused(monkeypatch):
    import app.utils.text.manuscript_import as mi
    monkeypatch.setattr(mi, "MAX_DOCX_DOCUMENT_BYTES", 100)
    with pytest.raises(UnreadableManuscriptError):
        docx_to_plain_text(make_docx(["word " * 100]))


def test_markdown_marks_are_removed_and_words_kept():
    source = (
        "# Chapter One\n\n"
        "It was **very** _dark_ and [the sea](http://x) was `loud`.\n\n"
        "> She said: go.\n"
        "- first\n"
        "* second\n\n"
        "---\n\n"
        "![a map](map.png) ends <br> here\n"
        "```\ncode line\n```\n"
    )
    assert markdown_to_plain_text(source) == (
        "Chapter One\n\n"
        "It was very dark and the sea was loud.\n\n"
        "She said: go.\n"
        "first\n"
        "second\n\n"
        "\n"
        "a map ends  here\n"
        "code line"
    )


def test_markdown_keeps_inner_word_underscores_and_lone_asterisks():
    assert markdown_to_plain_text("snake_case_name costs 5 * 3") == "snake_case_name costs 5 * 3"


def test_markdown_keeps_angle_brackets_in_prose():
    assert markdown_to_plain_text("If 3 < 4 and 5 > 2, we <em>win</em>.") == "If 3 < 4 and 5 > 2, we win."


def test_txt_is_decoded_unchanged():
    assert manuscript_text_from_upload("ch1.TXT", "# not a heading".encode()) == "# not a heading"


@pytest.mark.parametrize("name", ["notes.pdf", "book.rtf", "noextension", "", None])
def test_other_types_are_unsupported_with_a_plain_message(name):
    with pytest.raises(UnsupportedManuscriptError) as exc:
        manuscript_text_from_upload(name, b"x")
    assert "Use .docx, .txt or .md" in str(exc.value)


# --- routes ------------------------------------------------------------------


def _project():
    from app.db.projects import create_project
    return create_project("ImportProj")


def test_create_chapter_from_docx_stores_its_text(clean_db, client):
    pid = _project()
    res = client.post(
        f"/api/projects/{pid}/chapters",
        data={"title": "ch08"},
        files={"file": ("ch08.docx", make_docx(["One two three.", "Four five."]), "application/octet-stream")},
    )
    assert res.status_code == 200, res.text
    chapter = res.json()["chapter"]
    assert chapter["text_content"] == "One two three.\n\nFour five."
    assert chapter["word_count"] == 5


def test_create_chapter_from_markdown_strips_marks(clean_db, client):
    pid = _project()
    res = client.post(
        f"/api/projects/{pid}/chapters",
        data={"title": "ch09"},
        files={"file": ("ch09.md", b"# Title\n\nA **bold** line.", "text/markdown")},
    )
    assert res.status_code == 200, res.text
    assert res.json()["chapter"]["text_content"] == "Title\n\nA bold line."


def test_create_chapter_rejects_other_types_and_stores_nothing(clean_db, client):
    pid = _project()
    res = client.post(
        f"/api/projects/{pid}/chapters",
        data={"title": "bad"},
        files={"file": ("notes.pdf", b"%PDF-1.4", "application/pdf")},
    )
    assert res.status_code == 400
    assert res.json()["message"] == "Studio can't import notes.pdf. Use .docx, .txt or .md."
    assert client.get(f"/api/projects/{pid}/chapters").json() == []


def test_create_chapter_rejects_a_broken_docx(clean_db, client):
    pid = _project()
    res = client.post(
        f"/api/projects/{pid}/chapters",
        data={"title": "broken"},
        files={"file": ("broken.docx", b"not a zip", "application/octet-stream")},
    )
    assert res.status_code == 400
    assert client.get(f"/api/projects/{pid}/chapters").json() == []


def test_import_preview_counts_words_without_storing(clean_db, client):
    res = client.post(
        "/api/chapters/import-preview",
        files={"file": ("ch08.docx", make_docx(["One two three.", "Four five."]), "application/octet-stream")},
    )
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "word_count": 5}


def test_import_preview_rejects_other_types(clean_db, client):
    res = client.post("/api/chapters/import-preview", files={"file": ("a.exe", b"MZ", "application/octet-stream")})
    assert res.status_code == 400
    assert "Use .docx, .txt or .md" in res.json()["message"]
