"""Read an EPUB's own chapter list and the text under each entry.

Standard library only (``zipfile``, ``xml.etree``, ``html.parser``). The file
is untrusted: nothing is extracted to disk, member names are checked before
they are read, every read is size-capped, and XML that declares an entity is
refused so none is ever expanded.
"""

from __future__ import annotations

import io
import posixpath
import re
import zipfile
from dataclasses import dataclass
from html.parser import HTMLParser
from urllib.parse import unquote, urldefrag
from xml.etree import ElementTree

from .manuscript_import import UnreadableManuscriptError

EPUB_EXTENSION = ".epub"

MAX_EPUB_UPLOAD_BYTES = 200 * 1024 * 1024
MAX_EPUB_ENTRIES = 5000
# container.xml, the package file and the table of contents.
MAX_EPUB_XML_BYTES = 8 * 1024 * 1024
MAX_EPUB_DOCUMENT_BYTES = 16 * 1024 * 1024
MAX_EPUB_TEXT_BYTES = 64 * 1024 * 1024
MAX_EPUB_CHAPTERS = 2000

_CONTAINER_PATH = "META-INF/container.xml"
_CONTAINER_NS = "{urn:oasis:names:tc:opendocument:xmlns:container}"
_OPF_NS = "{http://www.idpf.org/2007/opf}"
_DC_NS = "{http://purl.org/dc/elements/1.1/}"
_NCX_NS = "{http://www.daisy.org/z3986/2005/ncx/}"
_XHTML_TYPES = ("application/xhtml+xml", "text/html")

_OPEN_FAILED = "This EPUB file could not be opened."
_READ_FAILED = "This EPUB file could not be read."
_TOO_LARGE = "This EPUB file is too large to import."
_PROTECTED = "This EPUB is copy-protected, so Studio can't read it."
_NO_TEXT = "This EPUB has no readable text."


@dataclass(frozen=True)
class EpubChapter:
    title: str
    text: str


@dataclass(frozen=True)
class EpubBook:
    title: str
    chapters: list[EpubChapter]


def is_epub(filename: str | None) -> bool:
    return (filename or "").strip().lower().endswith(EPUB_EXTENSION)


def epub_to_chapters(data: bytes) -> EpubBook:
    """Return the book's title and its chapters, in reading order."""
    if len(data) > MAX_EPUB_UPLOAD_BYTES:
        raise UnreadableManuscriptError(_TOO_LARGE)
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            return _read_book(_Archive(archive))
    except (zipfile.BadZipFile, zipfile.LargeZipFile, OSError, RuntimeError, NotImplementedError, EOFError) as exc:
        raise UnreadableManuscriptError(_OPEN_FAILED) from exc


class _Archive:
    """Size-capped, name-checked reads from the zip. Nothing touches the disk."""

    def __init__(self, archive: zipfile.ZipFile) -> None:
        infos = archive.infolist()
        if len(infos) > MAX_EPUB_ENTRIES:
            raise UnreadableManuscriptError(_TOO_LARGE)
        self._archive = archive
        self._infos = {info.filename: info for info in infos if not info.is_dir()}
        self._text_budget = MAX_EPUB_TEXT_BYTES

    def has(self, name: str) -> bool:
        return name in self._infos

    def read(self, name: str, limit: int, *, counts_as_text: bool = False) -> bytes:
        if not _is_safe_member(name):
            raise UnreadableManuscriptError(_READ_FAILED)
        info = self._infos.get(name)
        if info is None:
            raise UnreadableManuscriptError(_READ_FAILED)
        if info.flag_bits & 0x1:
            raise UnreadableManuscriptError(_PROTECTED)
        if info.file_size > limit:
            raise UnreadableManuscriptError(_TOO_LARGE)
        # The declared size can lie, so the read itself is capped too.
        with self._archive.open(info) as handle:
            content = handle.read(limit + 1)
        if len(content) > limit:
            raise UnreadableManuscriptError(_TOO_LARGE)
        if counts_as_text:
            self._text_budget -= len(content)
            if self._text_budget < 0:
                raise UnreadableManuscriptError(_TOO_LARGE)
        return content


def _is_safe_member(name: str) -> bool:
    """A member name that stays inside the archive: no absolute path, drive or ``..`` part."""
    if not name or "\x00" in name or "\\" in name or name.startswith("/") or ":" in name.split("/")[0]:
        return False
    return ".." not in name.split("/")


def _resolve(base_file: str, href: str) -> tuple[str, str]:
    """An href inside ``base_file`` as (archive member name, fragment). Traversal is refused, never repaired."""
    path, fragment = urldefrag(href.strip())
    path = unquote(path)
    if not path:
        return base_file, unquote(fragment)
    if "://" in path or path.startswith("/") or "\\" in path:
        raise UnreadableManuscriptError(_READ_FAILED)
    joined = posixpath.normpath(posixpath.join(posixpath.dirname(base_file), path))
    if not _is_safe_member(joined):
        raise UnreadableManuscriptError(_READ_FAILED)
    return joined, unquote(fragment)


def _usable(base_file: str, href: str) -> tuple[str, str] | None:
    """``_resolve``, or None for a link that can't name a member of this archive."""
    try:
        return _resolve(base_file, href)
    except (UnreadableManuscriptError, ValueError):
        return None


_DOCTYPE_WITH_SUBSET = re.compile(rb"<!DOCTYPE[^>]*\[")


def _parse_xml(content: bytes) -> ElementTree.Element:
    # Most NCX files name a public DTD, so a bare DOCTYPE is allowed; the parser never
    # fetches it. A DOCTYPE that declares anything of its own could define entities to
    # expand, so it is refused. A UTF-16 file (NUL bytes at the start) would hide both
    # from the byte check.
    if b"\x00" in content[:4] or b"<!ENTITY" in content or _DOCTYPE_WITH_SUBSET.search(content):
        raise UnreadableManuscriptError(_READ_FAILED)
    try:
        return ElementTree.fromstring(content)
    except ElementTree.ParseError as exc:
        raise UnreadableManuscriptError(_READ_FAILED) from exc


def _read_book(archive: _Archive) -> EpubBook:
    if archive.has("META-INF/rights.xml"):
        raise UnreadableManuscriptError(_PROTECTED)
    if archive.has("META-INF/encryption.xml"):
        _refuse_encrypted_content(archive)
    container = _parse_xml(archive.read(_CONTAINER_PATH, MAX_EPUB_XML_BYTES))
    rootfile = container.find(f".//{_CONTAINER_NS}rootfile")
    opf_path = (rootfile.get("full-path") or "") if rootfile is not None else ""
    if not _is_safe_member(opf_path):
        raise UnreadableManuscriptError(_READ_FAILED)
    package = _parse_xml(archive.read(opf_path, MAX_EPUB_XML_BYTES))

    manifest: dict[str, tuple[str, str, str]] = {}
    unusable: set[str] = set()
    for item in package.iter(f"{_OPF_NS}item"):
        item_id, href = item.get("id"), item.get("href")
        if not item_id or not href:
            continue
        target = _usable(opf_path, href)
        if target is None:
            unusable.add(item_id)
            continue
        manifest[item_id] = (target[0], item.get("media-type") or "", item.get("properties") or "")

    spine_element = package.find(f"{_OPF_NS}spine")
    spine: list[str] = []
    linear: set[str] = set()
    for itemref in (spine_element if spine_element is not None else []):
        idref = itemref.get("idref") or ""
        # Part of the book itself, so a link that can't be followed refuses the file.
        if idref in unusable:
            raise UnreadableManuscriptError(_READ_FAILED)
        entry = manifest.get(idref)
        if entry and entry[1] in _XHTML_TYPES:
            if entry[0] not in spine:
                spine.append(entry[0])
            if itemref.get("linear") != "no":
                linear.add(entry[0])
    if not spine:
        raise UnreadableManuscriptError(_NO_TEXT)

    # A chapter list the archive doesn't hold is as unusable as a bad link to one.
    nav_path = next(
        (path for path, _type, props in manifest.values() if "nav" in props.split() and archive.has(path)), None)
    ncx_id = spine_element.get("toc") if spine_element is not None else None
    ncx_path = manifest[ncx_id][0] if ncx_id in manifest else next(
        (path for path, media_type, _props in manifest.values() if media_type == "application/x-dtbncx+xml"), None)
    if ncx_path and not archive.has(ncx_path):
        ncx_path = None

    entries: list[tuple[str, str, str]] = []
    if nav_path:
        entries = _nav_entries(archive, nav_path)
    if not entries and ncx_path:
        entries = _ncx_entries(archive, ncx_path)

    def parse(paths: list[str]) -> dict[str, _Document]:
        return {
            path: _parse_document(archive.read(path, MAX_EPUB_DOCUMENT_BYTES, counts_as_text=True))
            for path in paths
        }

    # Items marked linear="no" (notes, ads) are read only when nothing else has text.
    reading = [path for path in spine if path in linear]
    documents = parse(reading)
    if not any(document.text() for document in documents.values()):
        documents.update(parse([path for path in spine if path not in documents]))
        reading = spine
    spine = reading

    in_spine = set(spine)
    entries = [entry for entry in entries if entry[1] in in_spine]
    # Checked before any text is cut, so a hostile list costs nothing.
    if len(entries) > MAX_EPUB_CHAPTERS:
        raise UnreadableManuscriptError(_TOO_LARGE)
    title_element = package.find(f".//{_DC_NS}title")
    book_title = " ".join((title_element.text or "").split()) if title_element is not None else ""

    chapters = _split_by_entries(spine, documents, entries) if entries else []
    if not chapters:
        # No usable chapter list: one chapter per document that has text.
        chapters = [
            EpubChapter(documents[path].heading or f"Chapter {index}", documents[path].text())
            for index, path in enumerate((p for p in spine if documents[p].text()), start=1)
        ]
    if not chapters:
        raise UnreadableManuscriptError(_NO_TEXT)
    if len(chapters) > MAX_EPUB_CHAPTERS:
        raise UnreadableManuscriptError(_TOO_LARGE)
    return EpubBook(title=book_title, chapters=chapters)


_FONT_OBFUSCATION_ALGORITHMS = ("http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC")


def _refuse_encrypted_content(archive: _Archive) -> None:
    """Font obfuscation is harmless and common; any other encryption means DRM."""
    root = _parse_xml(archive.read("META-INF/encryption.xml", MAX_EPUB_XML_BYTES))
    for element in root.iter():
        if element.tag.endswith("}EncryptionMethod"):
            algorithm = element.get("Algorithm") or ""
            if algorithm not in _FONT_OBFUSCATION_ALGORITHMS:
                raise UnreadableManuscriptError(_PROTECTED)


_BLOCK_TAGS = frozenset({
    "p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "section", "article", "tr",
    "pre", "hr", "figcaption", "dt", "dd", "header", "footer", "aside", "ul", "ol", "table", "body",
})
_SKIP_TAGS = frozenset({"script", "style", "head", "svg", "math", "nav", "template", "noscript"})
_HEADING_TAGS = frozenset({"h1", "h2", "h3"})
_VOID_TAGS = frozenset({"br", "hr", "img", "meta", "link", "input", "area", "base", "col", "embed", "source", "wbr"})


class _Document(HTMLParser):
    """The narratable text of one content document, with the position of every ``id``."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.anchors: dict[str, int] = {}
        self.heading = ""
        self._skip_depth = 0
        self._heading_parts: list[str] | None = None

    def handle_starttag(self, tag, attrs):
        if tag in _SKIP_TAGS:
            self._skip_depth += 1
            return
        if self._skip_depth:
            return
        for name, value in attrs:
            if name in ("id", "name") and value and value not in self.anchors:
                self.anchors[value] = len(self.parts)
        if tag == "br":
            self.parts.append("\n")
        elif tag in _BLOCK_TAGS:
            self.parts.append("\n\n")
        if tag in _HEADING_TAGS and not self.heading and self._heading_parts is None:
            self._heading_parts = []

    def handle_startendtag(self, tag, attrs):
        if tag in _SKIP_TAGS:
            return
        self.handle_starttag(tag, attrs)
        if tag not in _VOID_TAGS:
            self.handle_endtag(tag)

    def handle_endtag(self, tag):
        if tag in _SKIP_TAGS:
            self._skip_depth = max(0, self._skip_depth - 1)
            return
        if self._skip_depth:
            return
        if tag in _HEADING_TAGS and self._heading_parts is not None:
            self.heading = " ".join("".join(self._heading_parts).split())
            self._heading_parts = None
        if tag in _BLOCK_TAGS:
            self.parts.append("\n\n")

    def handle_data(self, data):
        if self._skip_depth:
            return
        self.parts.append(data)
        if self._heading_parts is not None:
            self._heading_parts.append(data)

    def text(self, start: int = 0, end: int | None = None) -> str:
        return _tidy("".join(self.parts[start:end]))


_INLINE_SPACE = re.compile(r"[ \t\r\f\v\u00a0]+")
_BLANK_LINES = re.compile(r"\n{2,}")


def _tidy(raw: str) -> str:
    paragraphs = []
    for block in _BLANK_LINES.split(raw):
        lines = [_INLINE_SPACE.sub(" ", line).strip() for line in block.split("\n")]
        paragraph = " ".join(line for line in lines if line)
        if paragraph:
            paragraphs.append(paragraph)
    return "\n\n".join(paragraphs)


def _parse_document(content: bytes) -> _Document:
    if content[:2] in (b"\xff\xfe", b"\xfe\xff"):
        markup = content.decode("utf-16", errors="replace")
    else:
        markup = content.decode("utf-8-sig", errors="replace")
    document = _Document()
    try:
        document.feed(markup)
        document.close()
    except (AssertionError, ValueError) as exc:
        raise UnreadableManuscriptError(_READ_FAILED) from exc
    return document


class _NavLinks(HTMLParser):
    """Links of the ``toc`` nav in an EPUB 3 navigation document, in order."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.links: list[tuple[str, str]] = []
        self._nav_depth = 0
        self._in_toc = False
        self._href: str | None = None
        self._label: list[str] = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if tag == "nav":
            self._nav_depth += 1
            if self._nav_depth == 1:
                kind = (attributes.get("epub:type") or attributes.get("role") or "").split()
                self._in_toc = "toc" in kind or "doc-toc" in kind
        elif tag == "a" and self._in_toc and attributes.get("href"):
            self._href = attributes["href"]
            self._label = []

    def handle_endtag(self, tag):
        if tag == "nav":
            self._nav_depth = max(0, self._nav_depth - 1)
            if self._nav_depth == 0:
                self._in_toc = False
        elif tag == "a" and self._href is not None:
            self.links.append((" ".join("".join(self._label).split()), self._href))
            self._href = None

    def handle_data(self, data):
        if self._href is not None:
            self._label.append(data)


def _nav_entries(archive: _Archive, nav_path: str) -> list[tuple[str, str, str]]:
    parser = _NavLinks()
    try:
        parser.feed(archive.read(nav_path, MAX_EPUB_XML_BYTES).decode("utf-8-sig", errors="replace"))
        parser.close()
    except (AssertionError, ValueError) as exc:
        raise UnreadableManuscriptError(_READ_FAILED) from exc
    return _resolved_entries(nav_path, parser.links)


def _ncx_entries(archive: _Archive, ncx_path: str) -> list[tuple[str, str, str]]:
    root = _parse_xml(archive.read(ncx_path, MAX_EPUB_XML_BYTES))
    links: list[tuple[str, str]] = []
    nav_map = root.find(f"{_NCX_NS}navMap")
    for point in (nav_map.iter(f"{_NCX_NS}navPoint") if nav_map is not None else []):
        label = point.find(f"{_NCX_NS}navLabel/{_NCX_NS}text")
        content = point.find(f"{_NCX_NS}content")
        src = content.get("src") if content is not None else None
        if src:
            links.append((" ".join(((label.text if label is not None else "") or "").split()), src))
    return _resolved_entries(ncx_path, links)


def _resolved_entries(base_file: str, links: list[tuple[str, str]]) -> list[tuple[str, str, str]]:
    entries = []
    for label, href in links:
        if "://" in href or href.lower().startswith(("mailto:", "data:", "javascript:")):
            continue
        target = _usable(base_file, href)
        if target is not None:
            entries.append((label, *target))
    return entries


def _split_by_entries(
    spine: list[str], documents: dict[str, _Document], entries: list[tuple[str, str, str]],
) -> list[EpubChapter]:
    """Cut the book at each chapter-list entry; an entry runs until the next one starts.

    Text before the first entry (cover, title page) belongs to no entry and is left out.
    """
    order = {path: index for index, path in enumerate(spine)}
    points: list[tuple[int, int, str]] = []
    seen: set[tuple[int, int]] = set()
    for label, path, fragment in entries:
        offset = documents[path].anchors.get(fragment, 0) if fragment else 0
        point = (order[path], offset)
        if point in seen:
            continue
        seen.add(point)
        points.append((order[path], offset, label))
    points.sort(key=lambda point: point[:2])

    chapters: list[EpubChapter] = []
    for index, (doc_index, offset, label) in enumerate(points):
        end_doc, end_offset = points[index + 1][:2] if index + 1 < len(points) else (len(spine), 0)
        pieces = []
        for position in range(doc_index, min(end_doc, len(spine) - 1) + 1):
            document = documents[spine[position]]
            start = offset if position == doc_index else 0
            if position == end_doc:
                piece = document.text(start, end_offset)
            else:
                piece = document.text(start)
            if piece:
                pieces.append(piece)
        text = "\n\n".join(pieces)
        if text:
            chapters.append(EpubChapter(label or f"Chapter {len(chapters) + 1}", text))
    return chapters
