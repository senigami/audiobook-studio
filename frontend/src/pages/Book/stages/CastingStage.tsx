import { AlertTriangle, ChevronRight, Mic } from 'lucide-react';
import { CharactersTab } from '@/pages/Book/components/CharactersTab';
import { VoiceProfileSelect } from '@/pages/ChapterEditor/components/VoiceProfileSelect';
import { useBookDataContext } from '@/pages/Book/BookDataContext';
import { FirstStartNote } from '@/components/FirstStartNote';
import { voiceFirstStartEngine } from '@/utils/firstStart';

const plural = (count: number, word: string) => `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;

export function CastingStage() {
  const {
    actions,
    bookId,
    engines,
    effectiveProjectVoice,
    mergedVoices,
    projectDefaultVoiceLabel,
    projectVoiceStatus,
    selectedVoice,
    speakerProfiles,
    speakers,
  } = useBookDataContext();
  // The voice the narrator reads in: the book's own voice, else the default the label names.
  // A voice the cast also uses is renamed to its characters in the list, so fall back to its own name.
  const narratorOption = mergedVoices.find((option) => option.value === selectedVoice);
  const narratorVoice = selectedVoice
    ? (narratorOption && !narratorOption.character_name ? narratorOption.name : selectedVoice)
    : projectDefaultVoiceLabel;

  const waitingEngine = voiceFirstStartEngine(projectVoiceStatus, engines);

  return (
    <section className="casting-stage" aria-label="Casting">
      {waitingEngine ? <FirstStartNote engine={waitingEngine} engines={engines} /> : !projectVoiceStatus.enabled && projectVoiceStatus.message && (
        <div className="casting-stage__warning" role="alert">
          <AlertTriangle size={18} />
          <div>
            <strong>Project Default Voice Engine Unavailable</strong>
            <span>{projectVoiceStatus.message}</span>
          </div>
        </div>
      )}

      <CharactersTab
        projectId={bookId}
        speakers={speakers}
        speakerProfiles={speakerProfiles}
        engines={engines}
        inheritedVoiceLabel={narratorVoice}
        inheritedVoiceValue={effectiveProjectVoice}
        pinnedRow={(rollup) => {
          const counts = rollup?.narrator
            ? [plural(rollup.narrator.line_count, 'line'), plural(rollup.narrator.word_count, 'word')]
            : [];
          return (
            <li className="cast-stage-row" aria-label="Narrator default voice">
              <span className="cast-stage-row__badge" aria-hidden="true"><Mic size={12} /></span>
              <VoiceProfileSelect
                className="cast-stage-row__picker"
                value={selectedVoice}
                onChange={(voice) => void actions.handleProjectVoiceChange(voice)}
                options={mergedVoices}
                defaultLabel={projectDefaultVoiceLabel}
                inheritedValue={effectiveProjectVoice}
                rowTrigger={{
                  className: 'cast-stage-row__button',
                  ariaLabel: ['Narrator', narratorVoice, ...counts].join(', '),
                  content: (
                    <>
                      <span className="cast-stage-row__text">
                        <span className="cast-stage-row__title">Narrator</span>
                        <span className="cast-stage-row__subtitle">{[narratorVoice, ...counts].join(' · ')}</span>
                      </span>
                      <ChevronRight size={16} aria-hidden="true" className="cast-stage-row__chevron" />
                    </>
                  ),
                }}
              />
            </li>
          );
        }}
      />
    </section>
  );
}
