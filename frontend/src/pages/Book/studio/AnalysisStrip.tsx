import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronUp, ChevronDown, Info, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Chapter } from '@/types';
import { setLastChapterTab } from '@/pages/Book/lib/chapterTab';
import { useWorkspaceBridge } from '@/pages/ChapterEditor/components/DirectorsConsole/WorkspaceContext';

/** The mode that edits a chapter's text; the long-sentence link opens it (#618). */
const WRITE_TOOL_ID = 'write';

export interface StudioAnalysis {
  char_count?: number | null;
  word_count?: number | null;
  sent_count?: number | null;
  predicted_seconds?: number | null;
  raw_long_sentences?: number | null;
  auto_fixed?: number | null;
  uncleanable?: number | null;
  uncleanable_sentences?: Array<{ text: string; length: number }>;
}

interface AnalysisStripProps {
  bookId: string;
  chapterId: string;
  chapter: (Pick<Chapter, 'char_count' | 'word_count' | 'sent_count'> & { predicted_audio_length?: number | null }) | null | undefined;
  analysis: StudioAnalysis | null | undefined;
  analyzing?: boolean;
  segmentsCount: number;
  /**
   * Drop the stats caption (the workspace status bar carries the counts);
   * the strip then appears only when a long sentence needs attention.
   */
  hideCaption?: boolean;
}

function formatDuration(seconds?: number | null): string {
  if (seconds == null || Number.isNaN(seconds)) return '—';
  if (seconds >= 3600) {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours}h ${minutes}m`;
  }
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    const remainder = Math.floor(seconds % 60);
    return `${minutes}m ${remainder}s`;
  }
  return `${Math.floor(seconds)}s`;
}

export function AnalysisStrip({
  bookId,
  chapterId,
  chapter,
  analysis,
  analyzing = false,
  segmentsCount,
  hideCaption = false,
}: AnalysisStripProps) {
  const [showLongSentenceDetails, setShowLongSentenceDetails] = useState(false);
  const workspace = useWorkspaceBridge();

  const stats = useMemo(() => ({
    chars: analysis?.char_count ?? chapter?.char_count ?? 0,
    words: analysis?.word_count ?? chapter?.word_count ?? 0,
    sentences: analysis?.sent_count ?? chapter?.sent_count ?? 0,
    segments: segmentsCount,
    estimatedSeconds: analysis?.predicted_seconds ?? chapter?.predicted_audio_length ?? null,
  }), [analysis, chapter, segmentsCount]);

  const rawLongSentenceCount = analysis?.raw_long_sentences ?? 0;
  const autoFixedCount = analysis?.auto_fixed ?? 0;
  const uncleanableCount = analysis?.uncleanable ?? 0;
  const uncleanableSentences = analysis?.uncleanable_sentences ?? [];
  const hasLongSentenceData = rawLongSentenceCount > 0;
  const hasActionRequired = uncleanableCount > 0;

  const toggleDetails = () => {
    if (!hasActionRequired) return;
    setShowLongSentenceDetails((current) => !current);
  };

  // Reference-only stats collapse into a single quiet caption line — this is
  // not the heaviest thing on the page (the "ACTION REQUIRED" badge, when
  // present, stays visually prominent below).
  const captionParts = [
    `${stats.chars.toLocaleString()} chars`,
    `${stats.words.toLocaleString()} words`,
    `${stats.sentences.toLocaleString()} sentences`,
    `${stats.segments.toLocaleString()} segments`,
  ];
  if (stats.estimatedSeconds != null) {
    captionParts.push(`~${formatDuration(stats.estimatedSeconds)}`);
  }
  const captionText = captionParts.join(' · ');

  if (hideCaption && !hasLongSentenceData) return null;

  return (
    <section className="studio-analysis-strip" aria-label="Chapter analysis">
      <div className="studio-analysis-strip__summary">
        {!hideCaption && (
          <span className="studio-analysis-strip__caption">
            {analyzing ? <RefreshCw size={11} className="animate-spin" aria-hidden="true" /> : <Info size={11} aria-hidden="true" />}
            {captionText}
          </span>
        )}

        {hasLongSentenceData && (
          <div className="studio-analysis-strip__badges">
            <div className="studio-analysis-strip__badge studio-analysis-strip__badge--success" aria-label={`${autoFixedCount} of ${rawLongSentenceCount} long sentences auto-fixed`}>
              <AlertTriangle size={11} />
              <span>{autoFixedCount}/{rawLongSentenceCount} auto-fixed</span>
            </div>

            {hasActionRequired && (
              <button
                type="button"
                className="studio-analysis-strip__badge studio-analysis-strip__badge--warning"
                onClick={toggleDetails}
                aria-expanded={showLongSentenceDetails}
                aria-controls="studio-analysis-strip-details"
              >
                <AlertTriangle size={11} />
                <span>ACTION REQUIRED: {uncleanableCount} unresolvable {showLongSentenceDetails ? <ChevronUp size={11} aria-hidden="true" /> : <ChevronDown size={11} aria-hidden="true" />}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {hasActionRequired && showLongSentenceDetails && (
        <div className="studio-analysis-strip__details" id="studio-analysis-strip-details">
          <div className="studio-analysis-strip__details-head">
            These sentences are still too long after auto-split:
          </div>

          <div className="studio-analysis-strip__detail-list">
            {uncleanableSentences.map((sentence) => (
              <div key={`${sentence.length}-${sentence.text}`} className="studio-analysis-strip__detail">
                <div className="studio-analysis-strip__detail-meta">
                  {sentence.length} characters
                </div>
                <div className="studio-analysis-strip__detail-text">
                  {sentence.text}
                </div>
              </div>
            ))}
          </div>

          {/* The chapter's own route; the mode is not in the URL, so the
              link opens Write in place inside the workspace, and elsewhere
              the chapter opens on Write (#618). */}
          <Link
            to={`/book/${bookId}/chapter/${chapterId}`}
            className="studio-analysis-strip__edit-link"
            onClick={(event) => {
              if (workspace?.switchMode) {
                // The switch records the mode itself, once it happens.
                event.preventDefault();
                workspace.switchMode(WRITE_TOOL_ID);
                return;
              }
              setLastChapterTab(chapterId, WRITE_TOOL_ID);
            }}
          >
            Edit in Write
          </Link>
        </div>
      )}
    </section>
  );
}
