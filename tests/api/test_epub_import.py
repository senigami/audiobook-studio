"""EPUB import: the book's own chapter list decides the chapters.

The file is untrusted, so the refusals (traversal, oversize, entities,
encryption) are tested beside the reading.
"""
import io
import zipfile

import pytest

from app.utils.text import epub_import
from app.utils.text.epub_import import epub_to_chapters
from app.utils.text.manuscript_import import UnreadableManuscriptError

CONTAINER = (
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">'
    '<rootfiles><rootfile full-path="{opf}" media-type="application/oebps-package+xml"/></rootfiles></container>'
)


def xhtml(body: str) -> str:
    return (
        '<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html>'
        '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>Ignored head title</title>'
        f'<style>p {{ color: red }}</style></head><body>{body}</body></html>'
    )


def opf(items: dict[str, str], *, nav: str | None = None, ncx: str | None = None, title="The Salt Road") -> str:
    manifest = "".join(
        f'<item id="i{n}" href="{href}" media-type="application/xhtml+xml"/>' for n, href in enumerate(items)
    )
    spine = "".join(f'<itemref idref="i{n}"/>' for n, _ in enumerate(items))
    if nav:
        manifest += f'<item id="nav" href="{nav}" media-type="application/xhtml+xml" properties="nav"/>'
    if ncx:
        manifest += f'<item id="ncx" href="{ncx}" media-type="application/x-dtbncx+xml"/>'
    toc = ' toc="ncx"' if ncx else ""
    return (
        '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0">'
        f'<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>{title}</dc:title></metadata>'
        f'<manifest>{manifest}</manifest><spine{toc}>{spine}</spine></package>'
    )


def nav_doc(links: list[tuple[str, str]]) -> str:
    rows = "".join(f'<li><a href="{href}">{label}</a></li>' for label, href in links)
    return (
        '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>'
        f'<nav epub:type="toc"><ol>{rows}</ol></nav>'
        '<nav epub:type="landmarks"><ol><li><a href="cover.xhtml">Cover</a></li></ol></nav></body></html>'
    )


def ncx_doc(links: list[tuple[str, str]]) -> str:
    points = "".join(
        f'<navPoint id="n{i}" playOrder="{i}"><navLabel><text>{label}</text></navLabel><content src="{src}"/></navPoint>'
        for i, (label, src) in enumerate(links, start=1)
    )
    return (
        '<?xml version="1.0"?><!DOCTYPE ncx PUBLIC "-//NISO//DTD ncx 2005-1//EN" "http://www.daisy.org/z3986/2005/ncx-2005-1.dtd">'
        f'<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>{points}</navMap></ncx>'
    )


def make_epub(files: dict[str, str | bytes], *, opf_path="OEBPS/content.opf", container: str | None = None) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("mimetype", "application/epub+zip")
        z.writestr("META-INF/container.xml", container or CONTAINER.format(opf=opf_path))
        for name, content in files.items():
            z.writestr(name, content)
    return buf.getvalue()


def three_file_book(**extra) -> bytes:
    docs = {
        "cover.xhtml": xhtml("<p>Cover page words</p>"),
        "one.xhtml": xhtml("<h1>One</h1><p>First   chapter\n text.</p><p>Second&nbsp;paragraph &amp; more.</p>"),
        "two.xhtml": xhtml("<h1>Two</h1><p>Second chapter text.</p><script>alert('no')</script>"),
    }
    files = {f"OEBPS/{name}": body for name, body in docs.items()}
    files["OEBPS/content.opf"] = opf(dict.fromkeys(docs), nav="nav.xhtml")
    files["OEBPS/nav.xhtml"] = nav_doc([("Chapter One", "one.xhtml"), ("Chapter Two", "two.xhtml")])
    files.update(extra)
    return make_epub(files)


def test_chapters_come_from_the_nav_list_in_reading_order():
    book = epub_to_chapters(three_file_book())

    assert book.title == "The Salt Road"
    assert [c.title for c in book.chapters] == ["Chapter One", "Chapter Two"]
    assert book.chapters[0].text == "One\n\nFirst chapter text.\n\nSecond paragraph & more."
    assert book.chapters[1].text == "Two\n\nSecond chapter text."


def test_text_before_the_first_entry_and_non_text_markup_are_left_out():
    text = "\n".join(c.text for c in epub_to_chapters(three_file_book()).chapters)

    assert "Cover page words" not in text
    assert "alert" not in text
    assert "color: red" not in text
    assert "Ignored head title" not in text


def test_an_epub2_book_uses_its_ncx_list_even_with_the_usual_public_doctype():
    files = {
        "OEBPS/a.xhtml": xhtml("<p>Alpha text.</p>"),
        "OEBPS/b.xhtml": xhtml("<p>Beta text.</p>"),
        "OEBPS/content.opf": opf({"a.xhtml": "", "b.xhtml": ""}, ncx="toc.ncx"),
        "OEBPS/toc.ncx": ncx_doc([("Alpha", "a.xhtml"), ("Beta", "b.xhtml")]),
    }

    chapters = epub_to_chapters(make_epub(files)).chapters

    assert [(c.title, c.text) for c in chapters] == [("Alpha", "Alpha text."), ("Beta", "Beta text.")]


def test_entries_inside_one_file_split_it_at_their_anchors():
    body = xhtml('<h2 id="c1">First</h2><p>One body.</p><h2 id="c2">Second</h2><p>Two body.</p>')
    files = {
        "OEBPS/book.xhtml": body,
        "OEBPS/content.opf": opf({"book.xhtml": ""}, nav="nav.xhtml"),
        "OEBPS/nav.xhtml": nav_doc([("First", "book.xhtml#c1"), ("Second", "book.xhtml#c2")]),
    }

    chapters = epub_to_chapters(make_epub(files)).chapters

    assert [(c.title, c.text) for c in chapters] == [("First", "First\n\nOne body."), ("Second", "Second\n\nTwo body.")]


def test_a_chapter_runs_across_files_until_the_next_entry():
    files = {
        "OEBPS/a.xhtml": xhtml("<p>Part one.</p>"),
        "OEBPS/b.xhtml": xhtml("<p>Still part one.</p>"),
        "OEBPS/c.xhtml": xhtml("<p>Part two.</p>"),
        "OEBPS/content.opf": opf({"a.xhtml": "", "b.xhtml": "", "c.xhtml": ""}, nav="nav.xhtml"),
        "OEBPS/nav.xhtml": nav_doc([("One", "a.xhtml"), ("Two", "c.xhtml")]),
    }

    chapters = epub_to_chapters(make_epub(files)).chapters

    assert [(c.title, c.text) for c in chapters] == [("One", "Part one.\n\nStill part one."), ("Two", "Part two.")]


def test_with_no_chapter_list_each_file_with_text_is_a_chapter_titled_by_its_heading():
    files = {
        "OEBPS/a.xhtml": xhtml("<h1>The Gate</h1><p>Alpha.</p>"),
        "OEBPS/blank.xhtml": xhtml("<p> </p>"),
        "OEBPS/b.xhtml": xhtml("<p>Beta.</p>"),
        "OEBPS/content.opf": opf({"a.xhtml": "", "blank.xhtml": "", "b.xhtml": ""}),
    }

    chapters = epub_to_chapters(make_epub(files)).chapters

    assert [(c.title, c.text) for c in chapters] == [("The Gate", "The Gate\n\nAlpha."), ("Chapter 2", "Beta.")]


def test_a_file_that_is_not_a_zip_is_refused():
    with pytest.raises(UnreadableManuscriptError, match="could not be opened"):
        epub_to_chapters(b"this is not an epub")


@pytest.mark.parametrize("opf_path", ["../outside.opf", "/etc/passwd", "OEBPS/../../x.opf", "C:/x.opf", "a\\b.opf"])
def test_a_package_path_that_leaves_the_archive_is_refused(opf_path):
    with pytest.raises(UnreadableManuscriptError, match="could not be read"):
        epub_to_chapters(make_epub({"OEBPS/content.opf": opf({})}, opf_path=opf_path))


@pytest.mark.parametrize("href", ["../../secret.xhtml", "/abs.xhtml", "%2e%2e/%2e%2e/secret.xhtml", "file:///etc/passwd"])
def test_a_manifest_href_that_leaves_the_archive_is_refused_not_repaired(href):
    files = {"OEBPS/content.opf": opf({href: ""}), "secret.xhtml": xhtml("<p>secret</p>")}
    with pytest.raises(UnreadableManuscriptError, match="could not be read"):
        epub_to_chapters(make_epub(files))


def test_a_package_that_declares_an_entity_is_refused():
    bomb = (
        '<?xml version="1.0"?><!DOCTYPE package [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;">]>'
        '<package xmlns="http://www.idpf.org/2007/opf"><metadata/><manifest/><spine/></package>'
    )
    with pytest.raises(UnreadableManuscriptError, match="could not be read"):
        epub_to_chapters(make_epub({"OEBPS/content.opf": bomb}))


def test_a_content_file_over_the_limit_is_refused(monkeypatch):
    monkeypatch.setattr(epub_import, "MAX_EPUB_DOCUMENT_BYTES", 2000)
    book = three_file_book(**{"OEBPS/one.xhtml": xhtml("<p>" + "word " * 1000 + "</p>")})
    with pytest.raises(UnreadableManuscriptError, match="too large"):
        epub_to_chapters(book)


def test_total_text_over_the_limit_is_refused(monkeypatch):
    monkeypatch.setattr(epub_import, "MAX_EPUB_TEXT_BYTES", 300)
    with pytest.raises(UnreadableManuscriptError, match="too large"):
        epub_to_chapters(three_file_book())


def test_too_many_entries_is_refused(monkeypatch):
    monkeypatch.setattr(epub_import, "MAX_EPUB_ENTRIES", 3)
    with pytest.raises(UnreadableManuscriptError, match="too large"):
        epub_to_chapters(three_file_book())


def test_an_upload_over_the_limit_is_refused_before_it_is_opened(monkeypatch):
    monkeypatch.setattr(epub_import, "MAX_EPUB_UPLOAD_BYTES", 10)
    with pytest.raises(UnreadableManuscriptError, match="too large"):
        epub_to_chapters(three_file_book())


def _book_with_entries(count: int, *, distinct: bool) -> bytes:
    body = "".join(f'<h2 id="c{i}">H{i}</h2><p>Body {i}.</p>' for i in range(count))
    links = [(f"Entry {i}", f"book.xhtml#c{i if distinct else 0}") for i in range(count)]
    return make_epub({
        "OEBPS/book.xhtml": xhtml(body),
        "OEBPS/content.opf": opf({"book.xhtml": ""}, nav="nav.xhtml"),
        "OEBPS/nav.xhtml": nav_doc(links),
    })


def test_a_contents_list_over_the_limit_is_refused_before_the_book_is_cut(monkeypatch):
    # Three entries for one place would cut into a single chapter, under the limit;
    # the list itself is what is counted.
    monkeypatch.setattr(epub_import, "MAX_EPUB_CHAPTERS", 2)
    monkeypatch.setattr(epub_import, "_split_by_entries", lambda *a, **k: pytest.fail("the book was cut"))
    with pytest.raises(UnreadableManuscriptError, match="too large"):
        epub_to_chapters(_book_with_entries(3, distinct=False))


def test_a_long_contents_list_keeps_every_distinct_entry_in_order():
    book = epub_to_chapters(_book_with_entries(300, distinct=True))

    assert len(book.chapters) == 300
    assert book.chapters[299].title == "Entry 299"
    assert book.chapters[299].text == "H299\n\nBody 299."


def test_a_copy_protected_book_says_so():
    encryption = (
        '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">'
        '<enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/>'
        '</enc:EncryptedData></encryption>'
    )
    with pytest.raises(UnreadableManuscriptError, match="copy-protected"):
        epub_to_chapters(three_file_book(**{"META-INF/encryption.xml": encryption}))


def test_font_obfuscation_alone_is_not_copy_protection():
    encryption = (
        '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">'
        '<enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/>'
        '</enc:EncryptedData></encryption>'
    )
    book = epub_to_chapters(three_file_book(**{"META-INF/encryption.xml": encryption}))
    assert len(book.chapters) == 2


def test_a_book_with_no_text_is_refused():
    files = {"OEBPS/a.xhtml": xhtml("<p> </p>"), "OEBPS/content.opf": opf({"a.xhtml": ""})}
    with pytest.raises(UnreadableManuscriptError, match="no readable text"):
        epub_to_chapters(make_epub(files))


@pytest.fixture
def client():
    from fastapi.testclient import TestClient
    from app.api.web import app as fastapi_app
    return TestClient(fastapi_app)


EPUB_TYPE = {"Content-Type": "application/epub+zip"}


def test_the_preview_route_returns_each_chapter_with_its_word_count_and_stores_nothing(client):
    response = client.post("/api/chapters/epub-preview", content=three_file_book(), headers=EPUB_TYPE)

    assert response.status_code == 200
    body = response.json()
    assert body["title"] == "The Salt Road"
    assert [(c["title"], c["word_count"]) for c in body["chapters"]] == [("Chapter One", 8), ("Chapter Two", 4)]
    assert body["chapters"][1]["text"] == "Two\n\nSecond chapter text."


def test_the_preview_route_refuses_a_file_that_is_not_an_epub(client):
    broken = client.post("/api/chapters/epub-preview", content=b"nope", headers=EPUB_TYPE)
    assert broken.status_code == 400
    assert broken.json()["message"] == "This EPUB file could not be opened."


def test_the_preview_route_refuses_an_oversize_upload(client, monkeypatch):
    monkeypatch.setattr(epub_import, "MAX_EPUB_UPLOAD_BYTES", 100)
    response = client.post("/api/chapters/epub-preview", content=three_file_book(), headers=EPUB_TYPE)
    assert response.status_code == 413


def test_the_preview_route_never_hands_the_upload_to_the_form_parser(client, monkeypatch):
    # The form parser spools a file to disk before any handler can count it.
    async def no_form(self, **kwargs):
        raise AssertionError("the upload was parsed as a form")

    monkeypatch.setattr("starlette.requests.Request.form", no_form)
    monkeypatch.setattr("starlette.requests.Request._get_form", no_form)

    response = client.post("/api/chapters/epub-preview", content=three_file_book(), headers=EPUB_TYPE)

    assert response.status_code == 200


def test_an_upload_with_no_declared_length_stops_being_read_at_the_limit():
    import anyio

    from app.api.routers.chapters import _read_body_up_to

    taken = []

    class ChunkedRequest:
        async def stream(self):
            for index in range(1000):
                taken.append(index)
                yield b"x" * 40

    assert anyio.run(_read_body_up_to, ChunkedRequest(), 100) is None
    assert taken == [0, 1, 2]


def test_a_chunked_upload_with_no_declared_length_is_refused_by_the_route(client, monkeypatch):
    monkeypatch.setattr(epub_import, "MAX_EPUB_UPLOAD_BYTES", 100)
    book = three_file_book()

    response = client.post(
        "/api/chapters/epub-preview", content=(book[i:i + 64] for i in range(0, len(book), 64)), headers=EPUB_TYPE,
    )

    assert "content-length" not in {k.lower() for k in response.request.headers}
    assert response.status_code == 413


UNUSABLE_HREFS = ["../../secret.xhtml", "/abs.xhtml", "file:///etc/passwd", "https://example.invalid/x.png", "http://[bad"]


@pytest.mark.parametrize("href", UNUSABLE_HREFS)
def test_an_unusable_link_the_book_does_not_read_is_skipped(href):
    package = opf({"one.xhtml": ""}, nav="nav.xhtml").replace(
        "</manifest>", f'<item id="extra" href="{href}" media-type="image/png"/></manifest>')
    files = {
        "OEBPS/content.opf": package,
        "OEBPS/one.xhtml": xhtml("<p>The text.</p>"),
        "OEBPS/nav.xhtml": nav_doc([("Gone", href), ("One", "one.xhtml")]),
        "secret.xhtml": xhtml("<p>secret</p>"),
    }

    book = epub_to_chapters(make_epub(files))

    assert [(c.title, c.text) for c in book.chapters] == [("One", "The text.")]


def test_a_chapter_list_the_archive_does_not_hold_is_skipped():
    files = {
        "OEBPS/content.opf": opf({"one.xhtml": ""}, nav="missing-nav.xhtml", ncx="missing.ncx"),
        "OEBPS/one.xhtml": xhtml("<h1>One</h1><p>The text.</p>"),
    }

    assert [c.title for c in epub_to_chapters(make_epub(files)).chapters] == ["One"]


def _with_aside(main: str) -> bytes:
    package = opf({"one.xhtml": "", "ad.xhtml": ""}).replace('<itemref idref="i1"/>', '<itemref idref="i1" linear="no"/>')
    return make_epub({
        "OEBPS/content.opf": package,
        "OEBPS/one.xhtml": xhtml(main),
        "OEBPS/ad.xhtml": xhtml("<p>Buy more books.</p>"),
    })


def test_items_outside_the_reading_order_are_left_out():
    assert [c.text for c in epub_to_chapters(_with_aside("<p>The story.</p>")).chapters] == ["The story."]


def test_items_outside_the_reading_order_are_read_when_nothing_else_has_text():
    assert [c.text for c in epub_to_chapters(_with_aside("")).chapters] == ["Buy more books."]
