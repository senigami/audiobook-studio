/**
 * VoiceAboutForm: the voice editor's About and Details groups (M4, #548).
 * Covers the PATCH shape, the server's 422 shown as sent, the character
 * library overwrite, required fields, dirty-state Save, language names in
 * place of BCP-47 text, and empty many-value fields reading "None".
 */
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VoiceAboutForm } from '@/pages/VoiceLab/components/VoiceAboutForm';
import { languageName, languageOptions } from '@/pages/VoiceLab/languageNames';
import type { TtsEngine, VoiceMetadata } from '@/types';

vi.mock('@/api', () => ({
    api: {
        patchVoiceMetadata: vi.fn(),
    },
}));

import { api } from '@/api';

const voice: VoiceMetadata = {
    id: 'voice-abc',
    name: 'Aria Nova',
    description: 'A calm narrator.',
    attributes: { class: 'human', gender: 'feminine', age: 'adult' },
    tags: [],
    languages: ['en-US'],
    is_untagged: false,
};

const engines = [
    { engine_id: 'xtts', display_name: 'XTTS', enabled: true, status: 'ready', languages: ['fr-CA'] },
] as unknown as TtsEngine[];

const save = () => screen.getByRole('button', { name: 'Save' });

describe('VoiceAboutForm', () => {
    beforeEach(() => {
        vi.mocked(api.patchVoiceMetadata).mockReset();
    });

    it('starts with Save off, turns it on after an edit, and sends the PATCH with class, gender, age and languages', async () => {
        const updated = { ...voice, description: 'A calm narrator!' };
        vi.mocked(api.patchVoiceMetadata).mockResolvedValue(updated);
        const onSaved = vi.fn();
        const toasts: string[] = [];
        const onToast = (e: Event) => toasts.push((e as CustomEvent).detail.message);
        window.addEventListener('studio-toast', onToast);

        render(<VoiceAboutForm voice={voice} engines={engines} onSaved={onSaved} />);
        expect(save()).toBeDisabled();

        fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'A calm narrator!' } });
        expect(save()).not.toBeDisabled();
        fireEvent.click(save());

        await waitFor(() => expect(onSaved).toHaveBeenCalledWith(updated));
        expect(api.patchVoiceMetadata).toHaveBeenCalledWith('voice-abc', {
            description: 'A calm narrator!',
            attributes: { class: 'human', gender: 'feminine', age: 'adult' },
            tags: [],
            languages: ['en-US'],
        });
        expect(toasts).toContain('Voice details saved');
        // Saved: nothing left to save.
        await waitFor(() => expect(save()).toBeDisabled());
        window.removeEventListener('studio-toast', onToast);
    });

    it('clearing the description and removing the last tag are sent, so they really clear', async () => {
        const tagged = { ...voice, tags: ['keep-me'] };
        vi.mocked(api.patchVoiceMetadata).mockResolvedValue({ ...tagged, description: '', tags: [] });
        render(<VoiceAboutForm voice={tagged} engines={engines} onSaved={vi.fn()} />);

        fireEvent.change(screen.getByLabelText('Description'), { target: { value: '' } });
        fireEvent.click(await screen.findByRole('button', { name: 'Remove tag keep-me' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Save' }));

        await waitFor(() => expect(api.patchVoiceMetadata).toHaveBeenCalled());
        const body = vi.mocked(api.patchVoiceMetadata).mock.calls[0][1];
        expect(body.description).toBe('');
        expect(body.tags).toEqual([]);
    });

    it('shows the server 422 text as sent and does not report a save', async () => {
        const message = 'attributes.class: value "alien" is not in the controlled vocabulary.';
        vi.mocked(api.patchVoiceMetadata).mockRejectedValue(new Error(message));
        const onSaved = vi.fn();
        render(<VoiceAboutForm voice={voice} engines={engines} onSaved={onSaved} />);

        fireEvent.change(screen.getByLabelText(/^Class/), { target: { value: 'creature' } });
        fireEvent.click(save());

        expect(await screen.findByRole('alert')).toHaveTextContent(message);
        expect(onSaved).not.toHaveBeenCalled();
    });

    it('blocks Save while class, gender or age is missing, and says why', () => {
        render(<VoiceAboutForm voice={{ ...voice, attributes: { gender: 'feminine', age: 'adult' } }} engines={engines} onSaved={vi.fn()} />);
        fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'Edited' } });
        expect(save()).toBeDisabled();
        expect(screen.getByText('Class, gender and age are needed to save.')).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText(/^Class/), { target: { value: 'human' } });
        expect(save()).not.toBeDisabled();
        expect(screen.queryByText('Class, gender and age are needed to save.')).toBeNull();
    });

    it('picking a character overwrites class, gender and age even when they were set', async () => {
        render(
            <VoiceAboutForm
                voice={{ ...voice, attributes: { class: 'creature', gender: 'ambiguous', age: 'ageless' } }}
                engines={engines}
                onSaved={vi.fn()}
            />
        );
        fireEvent.click(screen.getByRole('button', { name: /Pick a voice archetype|Browse the character library/i }));
        fireEvent.click(await screen.findByText('Warm Storyteller'));

        expect(await screen.findByLabelText(/^Class/)).toHaveValue('human');
        expect(screen.getByLabelText(/^Gender/)).toHaveValue('feminine');
        expect(screen.getByLabelText(/^Age/)).toHaveValue('adult');
    });

    it('shows languages by name, not as BCP-47 text, and saves the tag', async () => {
        vi.mocked(api.patchVoiceMetadata).mockResolvedValue(voice);
        render(<VoiceAboutForm voice={voice} engines={engines} onSaved={vi.fn()} />);

        const language = screen.getByRole('combobox', { name: 'Language' });
        expect(language).toHaveTextContent('American English');
        expect(language).not.toHaveTextContent('en-US');

        fireEvent.click(language);
        // An engine's own language is offered by name too.
        fireEvent.click(await screen.findByRole('option', { name: /Canadian French/ }));
        fireEvent.click(save());
        await waitFor(() => expect(api.patchVoiceMetadata).toHaveBeenCalled());
        expect(vi.mocked(api.patchVoiceMetadata).mock.calls[0][1].languages).toEqual(['en-US', 'fr-CA']);
    });

    it('an empty many-value field reads "None" instead of an empty chip group, and a value shows as a removable pill', () => {
        render(<VoiceAboutForm voice={{ ...voice, attributes: { ...voice.attributes, style: ['warm'] } }} engines={engines} onSaved={vi.fn()} />);
        const useCase = screen.getByText('Use case').closest('.inset-row') as HTMLElement;
        expect(within(useCase).getByText('None')).toBeInTheDocument();
        const style = screen.getByText('Style').closest('.inset-row') as HTMLElement;
        expect(within(style).queryByText('None')).toBeNull();
        expect(within(style).getByRole('button', { name: 'Remove warm' })).toBeInTheDocument();
    });
});

describe('languageNames', () => {
    it('names a tag and keeps an unknown one as typed', () => {
        expect(languageName('de-DE')).toBe('German (Germany)');
        expect(languageName('not a tag!')).toBe('not a tag!');
    });

    it('offers the common list, engine languages and the voice\'s own tags once each, sorted by name', () => {
        const options = languageOptions(['xx-YY', 'en-US'], engines);
        const ids = options.map(o => o.id);
        expect(ids).toContain('fr-CA');
        expect(ids).toContain('xx-YY');
        expect(ids.filter(id => id === 'en-US')).toHaveLength(1);
        const labels = options.map(o => o.label);
        expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
    });
});
