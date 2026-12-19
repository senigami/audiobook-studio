import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { NewVoiceModal, RenameVoiceModal, AddVariantModal, MoveVariantModal } from '@/pages/Voices/components/VoiceModals';
import { ScriptEditor } from '@/pages/Voices/components/ScriptEditor';

vi.mock('@/pages/Voices/components/StockVoicePicker', () => ({
  StockVoicePicker: ({ engineId, value, onChange }: any) => (
    <div data-testid="stock-voice-picker" data-engine={engineId} data-value={value}>
      <button onClick={() => onChange('picked-voice')}>pick</button>
    </div>
  ),
}));

const stockEngine = { engine_id: 'elevenlabs', display_name: 'ElevenLabs', enabled: true, status: 'ready', behavior: { features: ['stock_voices'] } } as any;

// Mock framer-motion
vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}));

describe('Voice Modals', () => {
  describe('NewVoiceModal', () => {
    it('renders and handles submit', () => {
      const onChange = vi.fn();
      const onSubmit = vi.fn();
      render(
        <NewVoiceModal 
          isOpen={true} 
          onClose={vi.fn()} 
          value="New Voice" 
          onChange={onChange} 
          engine="xtts"
          onEngineChange={vi.fn()}
          engines={[]}
          onSubmit={onSubmit} 
          isCreating={false} 
        />
      );

      expect(screen.getByText('Create New Voice')).toBeInTheDocument();
      fireEvent.change(screen.getByPlaceholderText(/Victor the Vampire/i), { target: { value: 'Updated' } });
      expect(onChange).toHaveBeenCalledWith('Updated');
      
      fireEvent.click(screen.getByRole('button', { name: 'Create Voice' }));
      expect(onSubmit).toHaveBeenCalled();
    });
  });

  describe('RenameVoiceModal', () => {
    it('renders with original name and handles submit', () => {
      const onSubmit = vi.fn();
      render(
        <RenameVoiceModal 
          isOpen={true} 
          onClose={vi.fn()} 
          originalName="Old Name" 
          value="New Name" 
          onChange={vi.fn()} 
          onSubmit={onSubmit} 
          isRenaming={false} 
        />
      );

      expect(screen.getByText('Old Name')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Rename Voice' }));
      expect(onSubmit).toHaveBeenCalled();
    });
  });

  describe('AddVariantModal', () => {
    it('renders and handles submit', () => {
      const onSubmit = vi.fn();
      render(
        <AddVariantModal 
          isOpen={true} 
          onClose={vi.fn()} 
          speakerName="Narrator" 
          value="Variant 2" 
          onChange={vi.fn()} 
          engine="xtts"
          onEngineChange={vi.fn()}
          engines={[]}
          onSubmit={onSubmit} 
          isAdding={false} 
        />
      );

      expect(screen.getByText(/"Narrator"/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Add Variant' }));
      expect(onSubmit).toHaveBeenCalled();
    });
  });

  describe('MoveVariantModal', () => {
    // Note: the SearchableSelect open/select/filter interaction is covered in
    // depth by MoveVariantSearchableSelect.test.tsx — this test is trimmed to
    // the one thing that file doesn't cover: submitting the move.
    it('renders the variant name and fires onSubmit when Move Variant is clicked', () => {
        const onSubmit = vi.fn();
        const speakers = [{ id: 's1', name: 'Speaker 1' }, { id: 's2', name: 'Speaker 2' }];

        render(
            <MoveVariantModal
                isOpen={true}
                onClose={vi.fn()}
                variantName="Variant X"
                speakers={speakers}
                selectedSpeakerId="s1"
                onSelectSpeaker={vi.fn()}
                onSubmit={onSubmit}
                isMoving={false}
            />
        );

        expect(screen.getByText(/"Variant X"/i)).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Move Variant' }));
        expect(onSubmit).toHaveBeenCalled();
    });
  });

  describe('stock voice engines', () => {
    it('New Voice shows the picker instead of sample upload and reports the choice', () => {
      const onVoiceIdChange = vi.fn();
      render(
        <NewVoiceModal
          isOpen={true}
          onClose={vi.fn()}
          value="Aria"
          onChange={vi.fn()}
          engine="elevenlabs"
          onEngineChange={vi.fn()}
          engines={[stockEngine]}
          onSubmit={vi.fn()}
          isCreating={false}
          sampleFiles={[]}
          onSampleFilesChange={vi.fn()}
          voiceId=""
          onVoiceIdChange={onVoiceIdChange}
        />
      );
      expect(screen.getByTestId('stock-voice-picker')).toHaveAttribute('data-engine', 'elevenlabs');
      expect(screen.queryByText(/Drop audio samples here/i)).not.toBeInTheDocument();
      fireEvent.click(screen.getByText('pick'));
      expect(onVoiceIdChange).toHaveBeenCalledWith('picked-voice');
    });

    it('Add Variant shows the picker and reports the choice', () => {
      const onVoiceIdChange = vi.fn();
      render(
        <AddVariantModal
          isOpen={true}
          onClose={vi.fn()}
          speakerName="Narrator"
          value="V2"
          onChange={vi.fn()}
          engine="elevenlabs"
          onEngineChange={vi.fn()}
          engines={[stockEngine]}
          onSubmit={vi.fn()}
          isAdding={false}
          voiceId=""
          onVoiceIdChange={onVoiceIdChange}
        />
      );
      fireEvent.click(screen.getByText('pick'));
      expect(onVoiceIdChange).toHaveBeenCalledWith('picked-voice');
    });
  });
});
