from __future__ import annotations
from typing import Optional, List, Literal, get_args
from pydantic import BaseModel


# The audio_status values a segment row can hold (#531). Every route that
# writes one checks against this list.
SegmentAudioStatus = Literal["unprocessed", "processing", "done", "failed", "cancelled", "error"]
SEGMENT_AUDIO_STATUSES = frozenset(get_args(SegmentAudioStatus))


class BulkStatusUpdate(BaseModel):
    segment_ids: List[str]
    status: SegmentAudioStatus


class BulkSegmentsUpdate(BaseModel):
    segment_ids: List[str]
    updates: dict


class AudioExportRequest(BaseModel):
    format: Literal["wav", "mp3"]


class ScriptSpan(BaseModel):
    id: str
    order_index: int
    text: str
    sanitized_text: str
    character_id: Optional[str] = None
    speaker_profile_name: Optional[str] = None
    status: str
    audio_file_path: Optional[str] = None
    audio_generated_at: Optional[float] = None
    char_count: int
    sanitized_char_count: int
    performance_data: Optional[dict] = None


class ScriptParagraph(BaseModel):
    id: str
    span_ids: List[str]


class ScriptRenderBatch(BaseModel):
    id: str
    span_ids: List[str]
    status: str
    estimated_work_weight: int


class ScriptViewResponse(BaseModel):
    chapter_id: str
    base_revision_id: str
    paragraphs: List[ScriptParagraph]
    spans: List[ScriptSpan]
    render_batches: List[ScriptRenderBatch]


class ScriptAssignment(BaseModel):
    span_ids: List[str]
    character_id: Optional[str] = None
    speaker_profile_name: Optional[str] = None
    # Canonical Performance Script blob (performance-script-format.md). Left
    # out = keep the line's current annotation; explicit null = clear it.
    performance_data: Optional[dict] = None


class ScriptRangeAssignment(BaseModel):
    start_span_id: str
    start_offset: int
    end_span_id: str
    end_offset: int
    character_id: Optional[str] = None
    speaker_profile_name: Optional[str] = None
    performance_data: Optional[dict] = None


class CompactionRequest(BaseModel):
    base_revision_id: Optional[str] = None


class ScriptAssignmentsUpdate(BaseModel):
    assignments: List[ScriptAssignment] = []
    range_assignments: List[ScriptRangeAssignment] = []
    base_revision_id: Optional[str] = None


class ResyncPreviewRequest(BaseModel):
    text_content: str


class ResyncLostAssignment(BaseModel):
    segment_id: str
    text: str
    character_name: str


class ResyncChangedLine(BaseModel):
    text: str
    kind: str  # "edited" (a render block was split or its text changed) | "new"


class ResyncPreviewResponse(BaseModel):
    total_segments_before: int
    total_segments_after: int
    preserved_assignments_count: int
    lost_assignments_count: int
    affected_character_names: List[str]
    is_destructive: bool
    lost_assignments: List[ResyncLostAssignment] = []
    changed_lines: List[ResyncChangedLine] = []
    changed_lines_count: int = 0
    unchanged_lines_count: int = 0
