from __future__ import annotations
from typing import Optional, List, Literal, get_args
from pydantic import BaseModel, model_validator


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
    # How the speaker was decided, and whether the line is still unsettled (#810).
    basis: str = ""
    needs_review: bool = False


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


SpeakerBasis = Literal["you", "text", "ai", "pronoun", "empty", ""]


class _SpeakerRecord(BaseModel):
    # Left out = Studio decides: naming or changing a speaker is a person's choice.
    basis: Optional[SpeakerBasis] = None
    needs_review: Optional[bool] = None

    @model_validator(mode="after")
    def _only_a_line_without_a_speaker_needs_review(self):
        if not self.needs_review:
            return self
        if getattr(self, "character_id", None) or getattr(self, "speaker_profile_name", None):
            raise ValueError("A line that needs review has no speaker.")
        if self.basis == "you":
            raise ValueError("A line a person decided does not need review.")
        return self


class ScriptAssignment(_SpeakerRecord):
    span_ids: List[str]
    character_id: Optional[str] = None
    speaker_profile_name: Optional[str] = None
    # Canonical Performance Script blob (performance-script-format.md). Left
    # out = keep the line's current annotation; explicit null = clear it.
    performance_data: Optional[dict] = None


class ScriptRangeAssignment(_SpeakerRecord):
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
