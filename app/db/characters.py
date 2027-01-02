import time
import uuid
from typing import List, Dict, Any, Optional
from .core import _db_lock, get_connection

def create_character(project_id: str, name: str, speaker_profile_name: Optional[str] = None, default_emotion: str = "Neutral", chapter_id: Optional[str] = None, **updates) -> str:
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            character_id = str(uuid.uuid4())
            color = updates.get('color', '#8b5cf6')
            cursor.execute("""
                INSERT INTO characters (id, project_id, name, speaker_profile_name, default_emotion, color, chapter_id)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (character_id, project_id, name, speaker_profile_name, default_emotion, color, chapter_id))
            conn.commit()
            return character_id

def get_characters(project_id: str, chapter_id: Optional[str] = None) -> List[Dict[str, Any]]:
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            if chapter_id is not None:
                cursor.execute(
                    "SELECT * FROM characters WHERE project_id = ? AND (chapter_id IS NULL OR chapter_id = ?)",
                    (project_id, chapter_id),
                )
            else:
                cursor.execute("SELECT * FROM characters WHERE project_id = ?", (project_id,))
            return [dict(row) for row in cursor.fetchall()]

def update_character(character_id: str, **updates) -> bool:
    if not updates: return False
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            fields = []
            values = []
            for k, v in updates.items():
                fields.append(f"{k} = ?")
                values.append(v)
            values.append(character_id)
            cursor.execute(f"UPDATE characters SET {', '.join(fields)} WHERE id = ?", values)
            conn.commit()
            return cursor.rowcount > 0

def delete_character(character_id: str) -> bool:
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            # Revert any segments assigned to this character back to the narrator,
            # rather than leaving a dangling character_id. Any audio rendered in the
            # deleted character's voice is now stale, so invalidate it so the line
            # re-renders with the narrator/default voice.
            cursor.execute(
                "SELECT DISTINCT chapter_id FROM chapter_segments WHERE character_id = ?",
                (character_id,),
            )
            affected_chapter_ids = [row["chapter_id"] for row in cursor.fetchall() if row["chapter_id"]]
            cursor.execute(
                """
                UPDATE chapter_segments
                SET character_id = NULL,
                    speaker_profile_name = NULL,
                    speaker_basis = NULL,
                    needs_review = 0,
                    audio_status = CASE WHEN audio_status = 'done' THEN 'unprocessed' ELSE audio_status END,
                    audio_file_path = CASE WHEN audio_status = 'done' THEN NULL ELSE audio_file_path END,
                    audio_generated_at = CASE WHEN audio_status = 'done' THEN NULL ELSE audio_generated_at END
                WHERE character_id = ?
                """,
                (character_id,),
            )
            # Those chapters' audio no longer matches their cast: mark them
            # stale the way a voice change does (#574, #527), keeping the file
            # and its render time until a re-render replaces it.
            if affected_chapter_ids:
                placeholders = ",".join("?" for _ in affected_chapter_ids)
                cursor.execute(
                    f"UPDATE chapters SET text_last_modified = ?, audio_status = 'unprocessed' WHERE id IN ({placeholders})",
                    (time.time(), *affected_chapter_ids),
                )
            cursor.execute("DELETE FROM characters WHERE id = ?", (character_id,))
            conn.commit()
            return cursor.rowcount > 0

def delete_character_if_unused(character_id: str) -> bool:
    """Delete a character no line uses, checked and deleted as one step; False when a line has it."""
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.execute(
                "DELETE FROM characters WHERE id = ? "
                "AND NOT EXISTS (SELECT 1 FROM chapter_segments WHERE character_id = characters.id)",
                (character_id,),
            )
            conn.commit()
            return cursor.rowcount > 0


def promote_character(character_id: str) -> bool:
    """Promote a chapter-scoped temp character to book scope by clearing chapter_id."""
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("UPDATE characters SET chapter_id = NULL WHERE id = ?", (character_id,))
            conn.commit()
            return cursor.rowcount > 0


def get_character_rollup(project_id: str) -> Dict[str, Any]:
    """Per-book line and word counts for every character, plus the narrator.

    Counts run over every chapter segment in the project. Segments with no
    character are the narrator's. ``voice_source`` says where the voice for a
    character's lines comes from, following the render cascade (a line's own
    voice, then the character's, then its chapter's, then the book's, then the
    engine default; see ``resolve_segment_profile_name`` and the effective
    default in ``generation_chapters``): ``character`` when the character has
    its own voice, otherwise ``chapter``, ``book`` or ``default``, or ``mixed``
    when its lines fall to different levels in different chapters.
    ``overridden_line_count`` is how many lines carry their own voice and so
    ignore the cascade. ``chapters`` lists the 1-based positions (in Contents
    order) of the chapters the character speaks in, ascending.
    """
    with _db_lock:
        with get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("SELECT speaker_profile_name FROM projects WHERE id = ?", (project_id,))
            project_row = cursor.fetchone()
            book_voice = ((project_row["speaker_profile_name"] if project_row else None) or "").strip()
            cursor.execute("SELECT * FROM characters WHERE project_id = ?", (project_id,))
            characters = [dict(row) for row in cursor.fetchall()]
            cursor.execute(
                """
                SELECT s.character_id, s.chapter_id, s.text_content, s.speaker_profile_name,
                       c.speaker_profile_name AS chapter_voice
                FROM chapter_segments s
                JOIN chapters c ON s.chapter_id = c.id
                WHERE c.project_id = ?
                """,
                (project_id,),
            )
            segments = cursor.fetchall()
            cursor.execute(
                "SELECT id FROM chapters WHERE project_id = ? ORDER BY sort_order ASC",
                (project_id,),
            )
            position = {row["id"]: index + 1 for index, row in enumerate(cursor.fetchall())}

    fallback_level = "book" if book_voice else "default"
    totals: Dict[Optional[str], Dict[str, Any]] = {}
    for row in segments:
        bucket = totals.setdefault(row["character_id"], {"lines": 0, "words": 0, "overridden": 0, "levels": set(), "chapters": set()})
        bucket["lines"] += 1
        if row["chapter_id"] in position:
            bucket["chapters"].add(position[row["chapter_id"]])
        bucket["words"] += len((row["text_content"] or "").split())
        if (row["speaker_profile_name"] or "").strip():
            bucket["overridden"] += 1
        else:
            bucket["levels"].add("chapter" if (row["chapter_voice"] or "").strip() else fallback_level)

    def counts(key: Optional[str]) -> Dict[str, int]:
        bucket = totals.get(key, {"lines": 0, "words": 0, "overridden": 0})
        return {
            "line_count": bucket["lines"],
            "word_count": bucket["words"],
            "overridden_line_count": bucket["overridden"],
        }

    def fallback_source(key: Optional[str]) -> str:
        levels = totals.get(key, {}).get("levels") or set()
        if not levels:
            return fallback_level
        return next(iter(levels)) if len(levels) == 1 else "mixed"

    rollup = []
    for character in characters:
        if (character.get("speaker_profile_name") or "").strip():
            source = "character"
        else:
            source = fallback_source(character["id"])
        chapters = sorted(totals.get(character["id"], {}).get("chapters") or ())
        rollup.append({"character_id": character["id"], "voice_source": source, "chapters": chapters, **counts(character["id"])})
    return {"characters": rollup, "narrator": {"voice_source": fallback_source(None), **counts(None)}}
