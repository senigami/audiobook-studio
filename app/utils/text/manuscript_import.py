"""Turn an uploaded manuscript file into plain chapter text.

Supported: ``.txt`` (UTF-8 text), ``.md`` (Markdown, reduced to plain text) and
``.docx`` (Word, read with the standard library: ``zipfile`` plus
``xml.etree``). Anything else raises :class:`UnsupportedManuscriptError`; a
file that claims a supported type but cannot be read raises
:class:`UnreadableManuscriptError`.
"""

from __future__ import annotations

import io
import os
import re
import zipfile
from xml.etree import ElementTree

SUPPORTED_MANUSCRIPT_EXTENSIONS = (".docx", ".txt", ".md")
SUPPORTED_MANUSCRIPT_LABEL = ".docx, .txt or .md"

# A Word body larger than this once unzipped is refused rather than parsed
# (guards against a zip bomb; a long novel's document.xml is a few MB).
MAX_DOCX_DOCUMENT_BYTES = 64 * 1024 * 1024

_W_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
# Markup compatibility: a text box or shape is stored twice, as mc:Choice and a
# legacy mc:Fallback copy; only the Choice is read.
_MC_FALLBACK = "{http://schemas.openxmlformats.org/markup-compatibility/2006}Fallback"


class UnsupportedManuscriptError(ValueError):
    """The file's type is not one Studio imports."""


class UnreadableManuscriptError(ValueError):
    """The file has a supported type but its contents could not be read."""


def manuscript_extension(filename: str | None) -> str:
    return os.path.splitext((filename or "").strip())[1].lower()


def is_supported_manuscript(filename: str | None) -> bool:
    return manuscript_extension(filename) in SUPPORTED_MANUSCRIPT_EXTENSIONS


def unsupported_manuscript_message(filename: str | None) -> str:
    name = os.path.basename(filename or "") or "this file"
    return f"Studio can't import {name}. Use {SUPPORTED_MANUSCRIPT_LABEL}."


def manuscript_text_from_upload(filename: str | None, data: bytes) -> str:
    """Return the plain text of an uploaded manuscript file."""
    ext = manuscript_extension(filename)
    if ext == ".txt":
        return data.decode("utf-8", errors="replace")
    if ext == ".md":
        return markdown_to_plain_text(data.decode("utf-8", errors="replace"))
    if ext == ".docx":
        return docx_to_plain_text(data)
    raise UnsupportedManuscriptError(unsupported_manuscript_message(filename))


_MD_FENCE = re.compile(r"^\s*(```|~~~)")
_MD_HEADING = re.compile(r"^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$")
_MD_SETEXT = re.compile(r"^\s{0,3}(=+|-+)\s*$")
_MD_RULE = re.compile(r"^\s{0,3}([-*_])(\s*\1){2,}\s*$")
_MD_QUOTE = re.compile(r"^\s{0,3}>\s?")
_MD_BULLET = re.compile(r"^(\s*)[-*+]\s+")
_MD_IMAGE = re.compile(r"!\[([^\]]*)\]\([^)]*\)")
_MD_LINK = re.compile(r"\[([^\]]+)\]\([^)]*\)")
_MD_CODE = re.compile(r"`([^`]*)`")
_MD_STRONG = re.compile(r"(\*\*|__)(?=\S)(.+?)(?<=\S)\1")
_MD_EM = re.compile(r"(?<![\w*])([*_])(?=\S)(.+?)(?<=\S)\1(?![\w*])")
# Only tag-shaped text (a letter or "/" right after "<"): prose such as
# "if 3 < 4 and 5 > 2" is kept.
_MD_HTML = re.compile(r"</?[A-Za-z][A-Za-z0-9:-]*(?:\s[^<>\n]*)?/?>")


def markdown_to_plain_text(source: str) -> str:
    """Reduce Markdown to the words a narrator reads.

    Drops heading marks, emphasis marks, link targets, images, block-quote and
    bullet marks, horizontal rules, inline HTML tags and code fences (the code
    inside a fence is kept as text). Paragraph breaks are kept.
    """
    out: list[str] = []
    for raw in source.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        line = raw
        if _MD_FENCE.match(line):
            continue
        if _MD_RULE.match(line) or (_MD_SETEXT.match(line) and out and out[-1].strip()):
            continue
        heading = _MD_HEADING.match(line)
        if heading:
            line = heading.group(1)
        line = _MD_QUOTE.sub("", line)
        line = _MD_BULLET.sub(r"\1", line)
        line = _MD_IMAGE.sub(r"\1", line)
        line = _MD_LINK.sub(r"\1", line)
        line = _MD_CODE.sub(r"\1", line)
        line = _MD_STRONG.sub(r"\2", line)
        line = _MD_EM.sub(r"\2", line)
        line = _MD_HTML.sub("", line)
        out.append(line.rstrip())
    return "\n".join(out).strip("\n")


def docx_to_plain_text(data: bytes) -> str:
    """Read the body text of a .docx file, one paragraph per block."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            try:
                info = archive.getinfo("word/document.xml")
            except KeyError as exc:
                raise UnreadableManuscriptError("This .docx file has no document body.") from exc
            if info.file_size > MAX_DOCX_DOCUMENT_BYTES:
                raise UnreadableManuscriptError("This .docx file is too large to import.")
            with archive.open(info) as handle:
                xml_bytes = handle.read(MAX_DOCX_DOCUMENT_BYTES + 1)
    except (zipfile.BadZipFile, zipfile.LargeZipFile, OSError, RuntimeError, NotImplementedError) as exc:
        raise UnreadableManuscriptError("This .docx file could not be opened.") from exc
    if len(xml_bytes) > MAX_DOCX_DOCUMENT_BYTES:
        raise UnreadableManuscriptError("This .docx file is too large to import.")
    # A Word body is UTF-8 and never declares a DTD; refusing one keeps entity
    # expansion out. A UTF-16 body (NUL bytes at the start) would hide a DTD
    # from the byte check, so it is refused too.
    if b"\x00" in xml_bytes[:4] or b"<!DOCTYPE" in xml_bytes or b"<!ENTITY" in xml_bytes:
        raise UnreadableManuscriptError("This .docx file could not be read.")
    try:
        root = ElementTree.fromstring(xml_bytes)
    except ElementTree.ParseError as exc:
        raise UnreadableManuscriptError("This .docx file could not be read.") from exc

    body = root.find(f"{_W_NS}body")
    if body is None:
        return ""
    paragraphs: list[str] = []
    for para in _iter_paragraphs(body):
        parts: list[str] = []
        _collect_paragraph_text(para, parts)
        text = "".join(parts).strip()
        if text:
            paragraphs.append(text)
    return "\n\n".join(paragraphs)


def _iter_paragraphs(node):
    """Every ``w:p`` under ``node`` in document order, nested ones included,
    skipping the ``mc:Fallback`` copy of a shape. Iterative, so a deeply nested
    file cannot exhaust the recursion limit."""
    stack = [iter(node)]
    while stack:
        child = next(stack[-1], None)
        if child is None:
            stack.pop()
            continue
        if child.tag == _MC_FALLBACK:
            continue
        if child.tag == f"{_W_NS}p":
            yield child
        stack.append(iter(child))


def _collect_paragraph_text(para, parts: list[str]) -> None:
    """Append the text of one paragraph, leaving out paragraphs nested in it.

    A text box's paragraphs sit inside a run of the paragraph that anchors it;
    ``_iter_paragraphs`` yields them as paragraphs of their own, so reading them
    here too would say them twice. The ``mc:Fallback`` copy of a shape is skipped.
    """
    stack = [iter(para)]
    while stack:
        child = next(stack[-1], None)
        if child is None:
            stack.pop()
            continue
        tag = child.tag
        if tag == f"{_W_NS}p" or tag == _MC_FALLBACK:
            continue
        if tag == f"{_W_NS}t":
            parts.append(child.text or "")
        elif tag == f"{_W_NS}tab":
            parts.append("\t")
        elif tag in (f"{_W_NS}br", f"{_W_NS}cr"):
            parts.append("\n")
        else:
            stack.append(iter(child))
