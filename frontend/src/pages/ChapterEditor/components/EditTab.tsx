import React from 'react';
import { RefreshCw, Info, AlertTriangle, ChevronUp, ChevronDown } from 'lucide-react';
import type { Chapter } from '@/types';

interface EditTabProps {
  text: string;
  setText: (text: string) => void;
  analysis: any;
  setAnalysis: React.Dispatch<React.SetStateAction<any>>;
  analyzing: boolean;
  chapter: Chapter;
  segmentsCount: number;
  hasUnsavedChanges: boolean;
  sourceTextMode?: 'view' | 'edit';
  onRequestEdit?: () => void;
}

export const EditTab: React.FC<EditTabProps> = ({
  text,
  setText,
  analysis,
  setAnalysis,
  analyzing,
  chapter,
  segmentsCount,
  hasUnsavedChanges,
  sourceTextMode = 'view',
}) => {
  const isTextChanged = (text || "").replace(/\r\n/g, '\n') !== (chapter.text_content || "").replace(/\r\n/g, '\n');
  const isEditable = sourceTextMode === 'edit';

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.75rem', minHeight: 0 }}>
      {isEditable && hasUnsavedChanges && isTextChanged && (
          <div style={{ 
              display: 'flex', alignItems: 'center', gap: '0.75rem', padding: '0.75rem 1rem', 
              background: 'var(--warning-tint-bg)', border: '1px solid var(--warning-tint-border)',
              borderRadius: '10px', color: 'var(--warning-text)', fontSize: 'var(--type-callout)'
          }}>
              <AlertTriangle size={18} style={{ flexShrink: 0 }} />
              <div>
                  <strong>Unsaved changes detected.</strong> Saving raw text changes will resync production blocks and may cause loss of block-level character/voice assignments.
              </div>
          </div>
      )}
      {isEditable ? (
        <textarea 
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder="Start typing your chapter text here..."
            style={{
                flex: 1,
                background: 'var(--bg)',
                border: '1px solid var(--border)',
                borderRadius: '12px',
                padding: '1.5rem',
                fontSize: 'var(--type-reading)',
                lineHeight: 1.6,
                color: 'var(--text-primary)',
                outline: 'none',
                resize: 'none',
                fontFamily: 'system-ui, -apple-system, sans-serif',
                overflowY: 'auto'
            }}
        />
      ) : (
        <div style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          gap: '0.75rem',
        }}>
          <pre style={{
            flex: 1,
            margin: 0,
            background: 'var(--bg)',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            padding: '1.5rem',
            fontSize: 'var(--type-reading)',
            lineHeight: 1.7,
            color: 'var(--text-primary)',
            overflow: 'auto',
            whiteSpace: 'pre-wrap',
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}>
            {text}
          </pre>
        </div>
      )}
      {/* Analysis Stats Strip */}
      <div style={{ flexShrink: 0, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '10px', padding: '0.6rem 1rem', display: 'flex', gap: '1.25rem', alignItems: 'center', flexWrap: 'wrap' }}>
          {/* Spinner or icon */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-muted)', fontSize: 'var(--type-caption)', fontWeight: 600, flexShrink: 0 }}>
              {analyzing
                  ? <RefreshCw size={12} className="animate-spin" color="var(--action-primary)" />
                  : <Info size={12} />}
              <span style={{ textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: 'var(--type-micro)' }}>Analysis</span>
          </div>
          {/* Stat pills */}
          {([
              { label: 'Chars', value: analysis?.char_count?.toLocaleString() ?? (chapter.char_count ?? 0).toLocaleString() },
              { label: 'Words', value: analysis?.word_count?.toLocaleString() ?? (chapter.word_count ?? 0).toLocaleString() },
              { label: 'Sentences', value: analysis?.sent_count?.toLocaleString() ?? '—' },
              { label: 'Segments', value: segmentsCount.toLocaleString() },
          ] as { label: string; value: string | number }[]).map(({ label, value }) => (
              <div key={label} style={{ display: 'flex', alignItems: 'baseline', gap: '0.3rem' }}>
                  <span style={{ fontSize: 'var(--type-body)', fontWeight: 700, color: 'var(--text-primary)' }}>{value}</span>
                  <span style={{ fontSize: 'var(--type-micro)', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{label}</span>
              </div>
          ))}
          {/* Est. Gen. Time */}
          {analysis?.predicted_seconds != null && (
              <>
                  <div style={{ width: '1px', height: '16px', background: 'var(--border)', flexShrink: 0 }} />
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.3rem' }}>
                      <span style={{ fontSize: 'var(--type-body)', fontWeight: 700, color: 'var(--action-primary)' }}>
                          {analysis.predicted_seconds >= 3600
                              ? `${Math.floor(analysis.predicted_seconds / 3600)}h ${Math.floor((analysis.predicted_seconds % 3600) / 60)}m`
                              : analysis.predicted_seconds >= 60
                                  ? `${Math.floor(analysis.predicted_seconds / 60)}m ${analysis.predicted_seconds % 60}s`
                                  : `${analysis.predicted_seconds}s`}
                      </span>
                      <span style={{ fontSize: 'var(--type-micro)', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Est. Gen.</span>
                  </div>
              </>
          )}
          {/* Long sentence badges */}
          {analysis?.raw_long_sentences > 0 && (
              <>
                  <div style={{ width: '1px', height: '16px', background: 'var(--border)', flexShrink: 0 }} />
                  <div style={{
                      display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                      background: analysis.uncleanable === 0 ? 'var(--success-tint-bg)' : 'var(--warning-tint-bg)',
                      border: `1px solid ${analysis.uncleanable === 0 ? 'var(--success-muted)' : 'var(--warning-tint-border)'}`,
                      borderRadius: '6px', padding: '0.2rem 0.5rem'
                  }}>
                      <AlertTriangle size={11} color={analysis.uncleanable === 0 ? 'var(--success-text)' : 'var(--warning)'} />
                      <span style={{ fontSize: 'var(--type-micro)', fontWeight: 600, color: analysis.uncleanable === 0 ? 'var(--success-text)' : 'var(--warning)' }}>
                          {analysis.auto_fixed}/{analysis.raw_long_sentences} long sentences auto-fixed
                      </span>
                  </div>
                  {analysis.uncleanable > 0 && (
                      <div style={{
                          display: 'inline-flex', alignItems: 'center', gap: '0.3rem',
                          background: 'var(--error-tint-bg)', border: '1px solid var(--error-tint-border)',
                          borderRadius: '6px', padding: '0.2rem 0.5rem', cursor: 'pointer'
                      }}
                          onClick={() => setAnalysis((prev: any) => ({ ...prev, _showUncleanable: !prev?._showUncleanable }))}
                      >
                          <AlertTriangle size={11} color="var(--error)" />
                          <span style={{ fontSize: 'var(--type-micro)', fontWeight: 600, color: 'var(--error)' }}>
                              ACTION REQUIRED: {analysis.uncleanable} unresolvable {analysis._showUncleanable ? <ChevronUp size={11} aria-hidden="true" /> : <ChevronDown size={11} aria-hidden="true" />}
                          </span>
                      </div>
                  )}
              </>
          )}
      </div>
      {/* Unresolvable sentence detail panel */}
      {analysis?.uncleanable > 0 && analysis?._showUncleanable && (
          <div style={{
              flexShrink: 0,
              background: 'var(--error-glow)',
              border: '1px solid var(--error-tint-border)',
              borderRadius: '10px',
              padding: '0.75rem 1rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.5rem'
          }}>
              <div style={{ fontSize: 'var(--type-micro)', fontWeight: 700, color: 'var(--error)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  !!! Action Required — These sentences are still too long after auto-split:
              </div>
              {(analysis.uncleanable_sentences || []).map((s: any, i: number) => (
                  <div key={i} style={{
                      background: 'var(--surface)',
                      borderRadius: '6px',
                      padding: '0.5rem 0.75rem',
                      borderLeft: '3px solid var(--error)'
                  }}>
                      <div style={{ fontSize: 'var(--type-micro)', color: 'var(--error)', fontWeight: 600, marginBottom: '0.25rem' }}>
                          {s.length} characters — manually shorten or split this sentence:
                      </div>
                      <div style={{ fontSize: 'var(--type-callout)', color: 'var(--text-secondary)', lineHeight: 1.5, fontFamily: 'serif' }}>
                          {s.text}
                      </div>
                  </div>
              ))}
          </div>
      )}
    </div>
  );
};
