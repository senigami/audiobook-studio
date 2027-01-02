/**
 * PublishToHuggingFaceModal.tsx: name the repo, then confirm exactly what
 * leaves this computer. Nothing is uploaded before the Publish button in the
 * second step; the server refuses an upload without that consent flag.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { api } from '@/api';
import { ExternalLink } from '@/components/ui/ExternalLink';
import type { HfPublishPreview, VoiceMetadata } from '@/types';

interface PublishToHuggingFaceModalProps {
    isOpen: boolean;
    voiceId: string;
    voiceName: string;
    onClose: () => void;
    /** The voice's details after publishing, which now say where it went. */
    onPublished?: (metadata: VoiceMetadata) => void;
}

type Step =
    | { name: 'form'; error?: string }
    | { name: 'generating'; message: string }
    | { name: 'confirm'; preview: HfPublishPreview; error?: string }
    | { name: 'done'; hubId: string; commitId: string; recorded: boolean };

// Sample generation is a real synthesis job (seconds to ~a minute), so the
// check retries on its own. Bounded so a stuck job doesn't poll forever.
const GENERATING_RETRY_MS = 4000;
const GENERATING_MAX_ATTEMPTS = 20; // ~80s

const VISIBILITY: Record<HfPublishPreview['visibility'], string> = {
    new: 'New repo. You choose who can see it.',
    public: 'Public. Anyone can see and download it.',
    private: 'Private. Only people with access to the repo can see it.',
};

const NEW_REPO_CHOICES = [
    { isPrivate: true, label: 'Private', detail: 'Only you and people you give access to' },
    { isPrivate: false, label: 'Public', detail: 'Anyone can see and download it' },
];

function describeFile(path: string): string {
    if (path === 'voice.json') return 'Name, description, tags and where the voice came from';
    if (path === 'README.md') return 'The repo’s front page, made from the voice’s details';
    if (path === 'samples/preview.mp3') return 'Voice sample';
    if (path === 'icon.png') return 'The voice’s picture';
    if (path.startsWith('assets/')) return 'Engine file for this voice. Anyone with it can use the voice';
    return '';
}

const PublishDialog: React.FC<Omit<PublishToHuggingFaceModalProps, 'isOpen'>> = ({ voiceId, voiceName, onClose, onPublished }) => {
    const dialogRef = useRef<HTMLDialogElement>(null);
    const [hubId, setHubId] = useState('');
    const [busy, setBusy] = useState(false);
    const [step, setStep] = useState<Step>({ name: 'form' });
    // For a new repo only; private unless the user says otherwise.
    const [isPrivate, setIsPrivate] = useState(true);
    const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const attemptsRef = useRef(0);
    const closedRef = useRef(false);

    useEffect(() => {
        closedRef.current = false;
        const dialog = dialogRef.current;
        if (dialog && !dialog.open) {
            if (typeof dialog.showModal === 'function') dialog.showModal();
            else dialog.setAttribute('open', '');
        }
        return () => {
            closedRef.current = true;
            if (retryRef.current) clearTimeout(retryRef.current);
        };
    }, []);

    const review = useCallback(async (notice?: string) => {
        setBusy(true);
        try {
            const res = await api.previewHfUpload({ voiceId, hubId: hubId.trim() });
            if (closedRef.current) return;
            if (res.status !== 'generating') {
                setStep({ name: 'confirm', preview: res, error: notice });
                return;
            }
            attemptsRef.current += 1;
            if (attemptsRef.current < GENERATING_MAX_ATTEMPTS) {
                setStep({ name: 'generating', message: res.message });
                retryRef.current = setTimeout(() => void review(notice), GENERATING_RETRY_MS);
            } else {
                setStep({ name: 'form', error: 'Sample generation is taking longer than expected. Try again in a moment.' });
            }
        } catch (err: any) {
            if (!closedRef.current) setStep({ name: 'form', error: err.message || 'Could not check this publish.' });
        } finally {
            if (!closedRef.current) setBusy(false);
        }
    }, [voiceId, hubId]);

    const startReview = (e: React.FormEvent) => {
        e.preventDefault();
        if (!hubId.trim() || busy) return;
        attemptsRef.current = 0;
        void review();
    };

    const publish = async (preview: HfPublishPreview) => {
        setBusy(true);
        setStep({ name: 'confirm', preview });
        try {
            const res = await api.uploadHfVoice({
                voiceId, hubId: preview.repo_id, consent: true, previewId: preview.preview_id, isPrivate,
            });
            if (res.status === 'generating') {
                // The sample went away since the check, so the list has to be confirmed again.
                setStep({ name: 'form', error: 'The voice changed. Review it again.' });
                return;
            }
            setStep({ name: 'done', hubId: res.hub_id, commitId: res.commit_id, recorded: res.provenance_saved });
            if (res.metadata) onPublished?.(res.metadata);
        } catch (err: any) {
            if (err.status === 409) {
                // Something changed since the check: show the new list, with the reason.
                attemptsRef.current = 0;
                await review(err.message);
                return;
            }
            setStep({ name: 'confirm', preview, error: err.message || 'Failed to publish voice to Hugging Face.' });
        } finally {
            setBusy(false);
        }
    };

    // An upload in flight cannot be called back, so the dialog stays until it ends.
    const uploading = busy && step.name === 'confirm';

    return (
        <dialog
            ref={dialogRef}
            className="publish-hf"
            aria-labelledby="publish-hf-title"
            onCancel={(e) => {
                e.preventDefault();
                if (!uploading) onClose();
            }}
        >
            <h2 id="publish-hf-title" className="publish-hf__title">
                {step.name === 'confirm' ? `Publish “${voiceName}”?` : 'Publish to Hugging Face'}
            </h2>

            {step.name === 'form' && (
                <form onSubmit={startReview}>
                    <label className="publish-hf__field">
                        Hugging Face repo (namespace/repo-name)
                        <input
                            type="text"
                            aria-label="Hugging Face repo"
                            className="publish-hf__input"
                            placeholder="your-username/voice-name"
                            value={hubId}
                            disabled={busy}
                            onChange={(e) => setHubId(e.target.value)}
                        />
                    </label>
                    <p className="publish-hf__note">Next, you see what would be sent. Nothing is uploaded yet.</p>
                    {step.error && (
                        <p className="publish-hf__error" role="alert"><AlertCircle size={16} aria-hidden="true" />{step.error}</p>
                    )}
                    <div className="publish-hf__actions">
                        <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
                        <button type="submit" className="btn-primary" disabled={busy || !hubId.trim()}>
                            {busy ? 'Checking…' : 'Continue'}
                        </button>
                    </div>
                </form>
            )}

            {step.name === 'generating' && (
                <>
                    <p className="publish-hf__status"><Loader2 size={18} className="publish-hf__spinner" aria-hidden="true" />Generating sample…</p>
                    <p className="publish-hf__note">{step.message}</p>
                    <div className="publish-hf__actions">
                        <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
                    </div>
                </>
            )}

            {step.name === 'confirm' && (
                <>
                    <div className="inset-group publish-hf__group">
                        <div className="inset-row">
                            <span className="inset-row__label">Destination</span>
                            <span className="inset-row__value publish-hf__value">huggingface.co/{step.preview.repo_id}</span>
                        </div>
                        <div className="inset-row">
                            <span className="inset-row__label">Visibility</span>
                            <span className="inset-row__value">{VISIBILITY[step.preview.visibility]}</span>
                        </div>
                    </div>
                    {step.preview.visibility === 'new' && (
                        <fieldset className="publish-hf__choice" disabled={busy}>
                            <legend className="inset-heading">Who can see the new repo</legend>
                            <div className="inset-group publish-hf__group">
                                {NEW_REPO_CHOICES.map(choice => (
                                    <label key={choice.label} className="inset-row publish-hf__option">
                                        <input
                                            type="radio"
                                            name="publish-hf-visibility"
                                            checked={isPrivate === choice.isPrivate}
                                            onChange={() => setIsPrivate(choice.isPrivate)}
                                        />
                                        <span className="inset-row__label">{choice.label}</span>
                                        <span className="publish-hf__detail">{choice.detail}</span>
                                    </label>
                                ))}
                            </div>
                        </fieldset>
                    )}
                    <h3 className="inset-heading">Files that leave this computer</h3>
                    <ul className="inset-group publish-hf__files">
                        {step.preview.files.map(file => (
                            <li key={file} className="publish-hf__file">
                                <span className="publish-hf__value">{file}</span>
                                <span className="publish-hf__detail">{describeFile(file)}</span>
                            </li>
                        ))}
                    </ul>
                    <p className="inset-footnote">
                        {step.preview.sample_included ? 'One voice sample is included.' : 'No voice sample is included.'}
                        {' '}Your source recordings are not uploaded.
                    </p>
                    {step.error && (
                        <p className="publish-hf__error" role="alert"><AlertCircle size={16} aria-hidden="true" />{step.error}</p>
                    )}
                    <div className="publish-hf__actions">
                        <button type="button" className="btn-ghost" disabled={busy} onClick={onClose}>Cancel</button>
                        <button type="button" className="btn-primary" disabled={busy} onClick={() => void publish(step.preview)}>
                            {busy ? 'Publishing…' : 'Publish'}
                        </button>
                    </div>
                </>
            )}

            {step.name === 'done' && (
                <>
                    <p className="publish-hf__status publish-hf__status--done"><CheckCircle2 size={18} aria-hidden="true" />Published</p>
                    <ExternalLink href={`https://huggingface.co/${step.hubId}`}>huggingface.co/{step.hubId}</ExternalLink>
                    {step.commitId && <p className="publish-hf__note publish-hf__value">commit {step.commitId}</p>}
                    {!step.recorded && (
                        <p className="publish-hf__error" role="alert">
                            <AlertCircle size={16} aria-hidden="true" />Studio could not save a record of this on the voice.
                        </p>
                    )}
                    <div className="publish-hf__actions">
                        <button type="button" className="btn-primary" onClick={onClose}>Done</button>
                    </div>
                </>
            )}
        </dialog>
    );
};

// Mounted only while open, so every opening starts from a blank form.
export const PublishToHuggingFaceModal: React.FC<PublishToHuggingFaceModalProps> = ({ isOpen, ...props }) =>
    isOpen ? <PublishDialog {...props} /> : null;
