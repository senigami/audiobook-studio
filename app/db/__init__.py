from .core import get_connection, init_db, DB_PATH
from .projects import create_project, get_project, list_projects, update_project, delete_project
from .chapters import create_chapter, get_chapter, list_chapters, update_chapter, delete_chapter, reorder_chapters, reset_chapter_audio
from .characters import create_character, get_characters, update_character, delete_character, promote_character, get_character_rollup
from .segments import clear_duplicate_segment_audio_paths, update_segments_status_bulk, get_chapter_segments, update_segment, update_segments_bulk, sync_chapter_segments
from .speakers import create_speaker, get_speaker, list_speakers, update_speaker, delete_speaker, update_voice_profile_references

from .queue import upsert_queue_row, add_to_queue, get_queue, clear_queue, update_queue_item, reconcile_queue_status, reorder_queue, clear_completed_queue, remove_from_queue, list_jobs_by_status
from .reconcile import reconcile_project_audio
from .performance import record_render_sample, get_render_history, apply_performance_retention_policy
from .migration import migrate_state_json_to_db
from . import lexicon
from .lexicon import get_lexicon, list_lexicon, add_lexicon_entry, update_lexicon_entry, delete_lexicon_entry

# Note: Automatic import-time migration removed.
# Subsystems must call app.boot.boot_studio() or app.db.migration.migrate_state_json_to_db() explicitly.
