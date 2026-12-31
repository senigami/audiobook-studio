import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ScriptEditor } from '@/pages/Voices/components/ScriptEditor';
import { suggestRecordingPrompt } from '@/pages/Voices/components/metadata/recordingPromptSuggester';
import type { VoiceAttributes } from '@/types';

// R2 (mock boundaries only): suggestRecordingPrompt is the neighboring pure-function
// module Task 002 owns — mock it here rather than re-implementing its scoring/composition logic.
vi.mock('@/pages/Voices/components/metadata/recordingPromptSuggester', () => ({
    suggestRecordingPrompt: vi.fn(),
}));

// The picker owns its own network and player behaviour (StockVoicePicker.test.tsx);
// here only the decision to show it is under test.
vi.mock('@/pages/Voices/components/StockVoicePicker', () => ({
    StockVoicePicker: ({ engineId, value, onChange }: any) => (
        <div data-testid="stock-voice-picker" data-engine={engineId} data-value={value}>
            <button onClick={() => onChange('picked-voice')}>pick</button>
        </div>
    ),
}));

const mockSuggestRecordingPrompt = vi.mocked(suggestRecordingPrompt);

describe('ScriptEditor', () => {
    beforeEach(() => {
        mockSuggestRecordingPrompt.mockReset();
    });

    it('renders and handles interactions', () => {
        const onVariantNameChange = vi.fn();
        const onTestTextChange = vi.fn();
        const onResetTestText = vi.fn();
        const onSave = vi.fn();

        render(
            <ScriptEditor 
                variantName="Test Variant"
                onVariantNameChange={onVariantNameChange}
                engine="xtts"
                onEngineChange={vi.fn()}
                engines={[{ engine_id: 'xtts', display_name: 'XTTS', enabled: true } as any]}
                testText="Sample script"
                onTestTextChange={onTestTextChange}
                referenceSample=""
                onReferenceSampleChange={vi.fn()}
                availableSamples={[]}
                engineVoiceId=""
                onEngineVoiceIdChange={vi.fn()}
                onResetTestText={onResetTestText}
                onSave={onSave}
                isSaving={false}
            />
        );

        expect(screen.getByDisplayValue('Test Variant')).toBeInTheDocument();
        expect(screen.getByDisplayValue('Sample script')).toBeInTheDocument();

        fireEvent.change(screen.getByPlaceholderText(/Variant name/i), { target: { value: 'New Name' } });
        expect(onVariantNameChange).toHaveBeenCalledWith('New Name');

        const textarea = screen.getByDisplayValue('Sample script');
        fireEvent.change(textarea, { target: { value: 'New script' } });
        expect(onTestTextChange).toHaveBeenCalledWith('New script');

        fireEvent.click(screen.getByText(/Reset to Default/i));
        expect(onResetTestText).toHaveBeenCalled();

        fireEvent.click(screen.getByText('Save Script'));
        expect(onSave).toHaveBeenCalled();
    });

    it('shows saving state', () => {
        render(
            <ScriptEditor 
                variantName=""
                onVariantNameChange={vi.fn()}
                engine="xtts"
                onEngineChange={vi.fn()}
                engines={[{ engine_id: 'xtts', display_name: 'XTTS', enabled: true } as any]}
                testText=""
                onTestTextChange={vi.fn()}
                referenceSample=""
                onReferenceSampleChange={vi.fn()}
                availableSamples={[]}
                engineVoiceId=""
                onEngineVoiceIdChange={vi.fn()}
                onResetTestText={vi.fn()}
                onSave={vi.fn()}
                isSaving={true}
            />
        );
        expect(screen.getByText(/Saving Changes/i)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: /Saving Changes/i })).toBeDisabled();
    });

    it('hides Voxtral engine controls when cloud voices are disabled', () => {
        render(
            <ScriptEditor
                variantName="Voice"
                onVariantNameChange={vi.fn()}
                engine="xtts"
                onEngineChange={vi.fn()}
                engines={[{ engine_id: 'xtts', display_name: 'XTTS', enabled: true } as any]}
                testText="Preview"
                onTestTextChange={vi.fn()}
                referenceSample=""
                onReferenceSampleChange={vi.fn()}
                availableSamples={[]}
                engineVoiceId=""
                onEngineVoiceIdChange={vi.fn()}
                onResetTestText={vi.fn()}
                onSave={vi.fn()}
                isSaving={false}
            />
        );

        expect(screen.getByLabelText('Engine')).toHaveTextContent('XTTS');
        expect(screen.queryByText(/Cloud Engine \(Cloud\)/i)).not.toBeInTheDocument();
    });

    it('shows an existing Voxtral engine assignment even when cloud voices are disabled', () => {
        render(
            <ScriptEditor
                variantName="Voice"
                onVariantNameChange={vi.fn()}
                engine="cloud_engine"
                onEngineChange={vi.fn()}
                engines={[{ engine_id: 'cloud_engine', display_name: 'Cloud Engine', enabled: false, verified: true, cloud: true } as any]}
                testText="Preview"
                onTestTextChange={vi.fn()}
                referenceSample=""
                onReferenceSampleChange={vi.fn()}
                availableSamples={[]}
                engineVoiceId=""
                onEngineVoiceIdChange={vi.fn()}
                onResetTestText={vi.fn()}
                onSave={vi.fn()}
                isSaving={false}
            />
        );

        expect(screen.getByLabelText('Engine')).toHaveValue('cloud_engine');
        expect(screen.getByText(/assigned to Cloud Engine, but it is currently turned off on the Engines page/i)).toBeInTheDocument();
    });

    it('says a first check is running instead of calling the engine turned off', () => {
        render(
            <ScriptEditor
                variantName="Voice"
                onVariantNameChange={vi.fn()}
                engine="alpha"
                onEngineChange={vi.fn()}
                engines={[{ engine_id: 'alpha', display_name: 'Alpha', enabled: false, first_start: { version: 1, state: 'checking', error: null } } as any]}
                testText="Preview"
                onTestTextChange={vi.fn()}
                referenceSample=""
                onReferenceSampleChange={vi.fn()}
                availableSamples={[]}
                engineVoiceId=""
                onEngineVoiceIdChange={vi.fn()}
                onResetTestText={vi.fn()}
                onSave={vi.fn()}
                isSaving={false}
            />
        );

        expect(screen.getByRole('option', { name: 'Alpha (Getting ready)' })).toBeInTheDocument();
        expect(screen.getByText('Alpha is getting ready. Voices turn on by themselves. New generation is blocked until then.')).toBeInTheDocument();
        expect(screen.queryByText(/turned off/)).not.toBeInTheDocument();
    });

    it('keeps the assignment and points to the Engines page when the engine is not installed', () => {
        render(
            <ScriptEditor
                variantName="Voice"
                onVariantNameChange={vi.fn()}
                engine="cloud_engine"
                onEngineChange={vi.fn()}
                engines={[{ engine_id: 'xtts', display_name: 'XTTS', enabled: true, verified: true } as any]}
                testText="Preview"
                onTestTextChange={vi.fn()}
                referenceSample=""
                onReferenceSampleChange={vi.fn()}
                availableSamples={[]}
                engineVoiceId=""
                onEngineVoiceIdChange={vi.fn()}
                onResetTestText={vi.fn()}
                onSave={vi.fn()}
                isSaving={false}
            />
        );

        expect(screen.getByLabelText('Engine')).toHaveValue('cloud_engine');
        expect(screen.getByText(/not installed\. Install it from the Engines page/i)).toBeInTheDocument();
    });

    describe('"Suggest from voice qualities" button', () => {
        const baseProps = {
            variantName: 'Voice',
            onVariantNameChange: vi.fn(),
            engine: 'xtts' as const,
            onEngineChange: vi.fn(),
            engines: [{ engine_id: 'xtts', display_name: 'XTTS', enabled: true } as any],
            testText: 'Preview',
            referenceSample: '',
            onReferenceSampleChange: vi.fn(),
            availableSamples: [],
            engineVoiceId: '',
            onEngineVoiceIdChange: vi.fn(),
            onResetTestText: vi.fn(),
            onSave: vi.fn(),
            isSaving: false,
        };

        it('is disabled with an explanatory tooltip when attributes is absent (INV-4)', () => {
            mockSuggestRecordingPrompt.mockReturnValue(null);

            render(<ScriptEditor {...baseProps} onTestTextChange={vi.fn()} />);

            const button = screen.getByRole('button', { name: /Suggest from voice qualities/i });
            expect(button).toBeDisabled();
            expect(button).toHaveAttribute('title', expect.stringMatching(/tag this voice/i));
        });

        it('is disabled with an explanatory tooltip when the suggester returns null for tagged-but-empty attributes (INV-4)', () => {
            mockSuggestRecordingPrompt.mockReturnValue(null);
            const attributes: VoiceAttributes = {};

            render(<ScriptEditor {...baseProps} attributes={attributes} onTestTextChange={vi.fn()} />);

            expect(mockSuggestRecordingPrompt).toHaveBeenCalledWith(attributes);
            expect(screen.getByRole('button', { name: /Suggest from voice qualities/i })).toBeDisabled();
        });

        it('is enabled and fills the test text via onTestTextChange when the suggester returns a result', () => {
            const attributes: VoiceAttributes = { class: 'human', tone: ['gruff'], timbre: ['velvety'] };
            mockSuggestRecordingPrompt.mockReturnValue({
                prompt: 'A suggested recording prompt.',
                directionNote: 'Some direction.',
                matchedArchetype: null,
                confidence: 'composed',
            });
            const onTestTextChange = vi.fn();

            render(<ScriptEditor {...baseProps} attributes={attributes} onTestTextChange={onTestTextChange} />);

            const button = screen.getByRole('button', { name: /Suggest from voice qualities/i });
            expect(button).not.toBeDisabled();

            fireEvent.click(button);

            expect(mockSuggestRecordingPrompt).toHaveBeenCalledWith(attributes);
            expect(onTestTextChange).toHaveBeenCalledWith('A suggested recording prompt.');
        });
    });

    describe('remote voice choice', () => {
        const renderFor = (engine: Record<string, any>, onEngineVoiceIdChange = vi.fn()) => {
            render(
                <ScriptEditor
                    engine={engine.engine_id}
                    onEngineChange={vi.fn()}
                    engines={[{ enabled: true, display_name: 'Engine', ...engine } as any]}
                    testText=""
                    onTestTextChange={vi.fn()}
                    referenceSample=""
                    onReferenceSampleChange={vi.fn()}
                    availableSamples={[]}
                    engineVoiceId="saved-id"
                    onEngineVoiceIdChange={onEngineVoiceIdChange}
                    onResetTestText={vi.fn()}
                    onSave={vi.fn()}
                    isSaving={false}
                />
            );
            return onEngineVoiceIdChange;
        };

        it('shows the picker, not the id box, for an engine declaring stock_voices', () => {
            const onChange = renderFor({ engine_id: 'elevenlabs', cloud: true, behavior: { features: ['cloud_synthesis', 'stock_voices'] } });

            const picker = screen.getByTestId('stock-voice-picker');
            expect(picker).toHaveAttribute('data-engine', 'elevenlabs');
            expect(picker).toHaveAttribute('data-value', 'saved-id');
            expect(screen.queryByPlaceholderText(/remote voice asset id/i)).not.toBeInTheDocument();

            fireEvent.click(screen.getByText('pick'));
            expect(onChange).toHaveBeenCalledWith('picked-voice');
        });

        it('keeps the plain id box for a cloud engine without stock_voices', () => {
            renderFor({ engine_id: 'other', cloud: true, behavior: { features: ['cloud_synthesis'] } });

            expect(screen.queryByTestId('stock-voice-picker')).not.toBeInTheDocument();
            expect(screen.getByPlaceholderText(/remote voice asset id/i)).toHaveValue('saved-id');
        });

        it('keeps the plain id box when the engine record has no behavior at all', () => {
            renderFor({ engine_id: 'legacy', capabilities: ['voice_asset_id'] });

            expect(screen.queryByTestId('stock-voice-picker')).not.toBeInTheDocument();
            expect(screen.getByPlaceholderText(/remote voice asset id/i)).toBeInTheDocument();
        });
    });

    it('shows a selected "Choose an engine" placeholder when the engine is empty', () => {
        render(
            <ScriptEditor
                engine=""
                onEngineChange={vi.fn()}
                engines={[{ engine_id: 'xtts', display_name: 'XTTS', enabled: true } as any]}
                testText=""
                onTestTextChange={vi.fn()}
                referenceSample=""
                onReferenceSampleChange={vi.fn()}
                availableSamples={[]}
                engineVoiceId=""
                onEngineVoiceIdChange={vi.fn()}
                onResetTestText={vi.fn()}
                onSave={vi.fn()}
                isSaving={false}
            />
        );
        const select = screen.getByLabelText('Engine') as HTMLSelectElement;
        expect(select.value).toBe('');
        expect(select.selectedOptions[0]).toHaveTextContent(/choose an engine/i);
    });
});
