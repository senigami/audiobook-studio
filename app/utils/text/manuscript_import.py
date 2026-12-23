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
_MD_HTML = re.compile(r"<[^>\n]+>")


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
    # A Word body never declares a DTD; refusing one keeps entity expansion out.
    if b"<!DOCTYPE" in xml_bytes or b"<!ENTITY" in xml_bytes:
        raise UnreadableManuscriptError("This .docx file could not be read.")
    try:
        root = ElementTree.fromstring(xml_bytes)
    except ElementTree.ParseError as exc:
        raise UnreadableManuscriptError("This .docx file could not be read.") from exc

    body = root.find(f"{_W_NS}body")
    if body is None:
        return ""
    paragraphs: list[str] = []
    for para in body.iter(f"{_W_NS}p"):
        parts: list[str] = []
        for node in para.iter():
            if node.tag == f"{_W_NS}t":
                parts.append(node.text or "")
            elif node.tag == f"{_W_NS}tab":
                parts.append("\t")
            elif node.tag in (f"{_W_NS}br", f"{_W_NS}cr"):
                parts.append("\n")
        text = "".join(parts).strip()
        if text:
            paragraphs.append(text)
    return "\n\n".join(paragraphs)
