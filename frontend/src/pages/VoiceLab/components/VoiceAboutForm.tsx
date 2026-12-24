/**
 * VoiceAboutForm.tsx: the voice's own details as inset grouped label-value
 * rows (M4, #548), as in Contacts' edit card. About holds description,
 * class, gender, age, accent and language (a menu of language names; the
 * stored value stays BCP-47 for casting). Details holds the character
 * library, the many-value fields and free tags; an empty one reads "None"
 * instead of showing an empty chip group.
 *
 * Field labels keep their category tint (design-system 1.16.0; the owner
 * kept tinted labels when approving M4). Save stays explicit: it is grey
 * until something changes and grey again after a save.
 */
import React, { useCallback, useId, useMemo, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { TtsEngine, VoiceAttributes, VoiceMetadata } from '@/types';
import { api } from '@/api';
import MultiSelect from '@/components/forms/MultiSelect';
import { getSection } from '@/pages/Voices/components/metadata/taxonomy';
import { TagAutocompleteInput } from '@/pages/Voices/components/metadata/TagAutocompleteInput';
import { TagsInput } from '@/pages/Voices/components/metadata/TagsInput';
import { categoryForAttributeKey } from '@/pages/Voices/components/VoicePills';
import { ArchetypeQuickPick, type ArchetypeQuickPickFields } from '@/pages/Voices/components/metadata/ArchetypeQuickPick';
import { languageOptions } from '@/pages/VoiceLab/languageNames';
import { emitToast } from '@/utils/toast';

interface Draft {
    attrs: VoiceAttributes;
    tags: string[];
    description: string;
    languages: string[];
}

function draftOf(voice: VoiceMetadata | null | undefined): Draft {
    return {
        attrs: voice?.attributes || {},
        tags: voice?.tags || [],
        description: voice?.description || '',
        languages: voice?.languages || [],
    };
}

const REQUIRED: Array<keyof VoiceAttributes> = ['class', 'gender', 'age'];
const SINGLE: Array<keyof VoiceAttributes> = ['class', 'gender', 'age', 'accent'];
// tone/timbre/pace describe a recording, so they live on each variant (VariantEditor).
const MANY: Array<keyof VoiceAttributes> = ['language', 'style', 'use_case', 'quality'];

/** The tint a field's label shares with its value pills (design-system §5). */
function tintFor(key: string): string {
    return `var(--pill-${categoryForAttributeKey(key)}-text)`;
}

const Row: React.FC<{ label: string; htmlFor?: string; color?: string; required?: boolean; children: React.ReactNode }> = ({
    label,
    htmlFor,
    color,
    required,
    children,
}) => (
    <div className="inset-row">
        {htmlFor ? (
            <label htmlFor={htmlFor} className="inset-row__label" style={color ? { color } : undefined}>
                {label}{required && <span className="inset-row__required" aria-hidden="true"> *</span>}
            </label>
        ) : (
            <span className="inset-row__label" style={color ? { color } : undefined}>{label}</span>
        )}
        <div className="inset-row__value">{children}</div>
    </div>
);

export interface VoiceAboutFormProps {
    voice: VoiceMetadata;
    engines: TtsEngine[];
    onSaved: (updated: VoiceMetadata) => void;
}

export const VoiceAboutForm: React.FC<VoiceAboutFormProps> = ({ voice, engines, onSaved }) => {
    const idBase = useId();
    const [draft, setDraft] = useState<Draft>(() => draftOf(voice));
    const [saved, setSaved] = useState<string>(() => JSON.stringify(draftOf(voice)));
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // A different voice opened: start from its saved details.
    React.useEffect(() => {
        setDraft(draftOf(voice));
        setSaved(JSON.stringify(draftOf(voice)));
        setError(null);
    }, [voice?.id]);

    const isDirty = saved !== JSON.stringify(draft);
    const requiredMissing = REQUIRED.some(key => !draft.attrs[key]);

    const setAttr = useCallback((key: keyof VoiceAttributes, val: unknown) => {
        setDraft(prev => ({ ...prev, attrs: { ...prev.attrs, [key]: val } }));
    }, []);

    // Picking a character overwrites class, gender and age: a deliberate reset.
    const handleArchetypePick = useCallback((fields: ArchetypeQuickPickFields) => {
        const { class: cls, gender, age } = fields;
        setDraft(prev => ({ ...prev, attrs: { ...prev.attrs, class: cls, gender, age } }));
    }, []);

    const languageMenu = useMemo(() => languageOptions(draft.languages, engines), [draft.languages, engines]);

    const handleSave = async () => {
        setSaving(true);
        setError(null);
        try {
            // Description and tags go as they are: the server skips a missing
            // field, so sending nothing would leave a cleared one unchanged.
            const updated = await api.patchVoiceMetadata(voice.id, {
                description: draft.description.trim(),
                attributes: Object.keys(draft.attrs).length > 0 ? draft.attrs : undefined,
                tags: draft.tags,
                languages: draft.languages,
            });
            onSaved(updated);
            setSaved(JSON.stringify(draft));
            emitToast('Voice details saved');
        } catch (err: any) {
            // The server's 422 text names the bad value; show it as is.
            setError(err.message || 'Save failed');
        } finally {
            setSaving(false);
        }
    };

    const descriptionId = `${idBase}-description`;

    return (
        <div className="voice-about">
            <h3 className="inset-heading">About</h3>
            <div className="inset-group">
                <Row label="Description" htmlFor={descriptionId}>
                    <textarea
                        id={descriptionId}
                        className="inset-row__textarea"
                        value={draft.description}
                        onChange={e => setDraft(prev => ({ ...prev, description: e.target.value }))}
                        placeholder="Add a sentence about this voice"
                        rows={2}
                    />
                </Row>
                {SINGLE.map(key => {
                    const section = getSection(key);
                    if (!section) return null;
                    const id = `${idBase}-${key}`;
                    const value = (draft.attrs as Record<string, unknown>)[key];
                    return (
                        <Row key={key} label={section.label} htmlFor={id} color={tintFor(section.key)} required={REQUIRED.includes(key)}>
                            <select
                                id={id}
                                className="inset-row__select"
                                value={typeof value === 'string' ? value : ''}
                                onChange={e => setAttr(key, e.target.value || undefined)}
                                aria-required={REQUIRED.includes(key) || undefined}
                            >
                                <option value="">Not set</option>
                                {section.values.map(v => (
                                    <option key={v.id} value={v.id}>{v.label}</option>
                                ))}
                            </select>
                        </Row>
                    );
                })}
                <Row label="Language">
                    <MultiSelect
                        options={languageMenu}
                        value={draft.languages}
                        onChange={languages => setDraft(prev => ({ ...prev, languages }))}
                        placeholder="Not set"
                        label="Language"
                    />
                </Row>
            </div>

            <h3 className="inset-heading">Details</h3>
            <div className="inset-group">
                <Row label="Character">
                    <ArchetypeQuickPick attrs={draft.attrs} onPick={handleArchetypePick} label={null} />
                </Row>
                {MANY.map(key => {
                    const section = getSection(key);
                    if (!section) return null;
                    // The taxonomy's spoken-language tag, beside the Language menu above.
                    const label = key === 'language' ? 'Language tags' : section.label;
                    return (
                        <Row key={key} label={label} color={tintFor(section.key)}>
                            <TagAutocompleteInput
                                inline
                                label={label}
                                tags={((draft.attrs as Record<string, unknown>)[key] as string[] | undefined) ?? []}
                                onChange={val => setAttr(key, val)}
                                suggestions={section.values.map(v => v.label)}
                                placeholder={`Search ${label.toLowerCase()}`}
                            />
                        </Row>
                    );
                })}
                <Row label="Tags">
                    <TagsInput inline tags={draft.tags} onChange={tags => setDraft(prev => ({ ...prev, tags }))} />
                </Row>
            </div>

            {error && (
                <div className="metadata-editor-modal__error-banner" role="alert">
                    <AlertCircle size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <span style={{ whiteSpace: 'pre-wrap' }}>{error}</span>
                </div>
            )}

            <div className="voice-about__footer">
                {requiredMissing && (
                    <span className="voice-about__required">Class, gender and age are needed to save.</span>
                )}
                <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving || requiredMissing || !isDirty}
                    className="btn-primary voice-about__save"
                >
                    {saving ? 'Saving…' : 'Save'}
                </button>
            </div>
        </div>
    );
};
