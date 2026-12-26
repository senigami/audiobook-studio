import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VoiceDropzone } from '@/components/forms/VoiceDropzone';

describe('VoiceDropzone', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    
    // Mock URL.createObjectURL
    global.URL.createObjectURL = vi.fn(() => 'mock-url');
    global.URL.revokeObjectURL = vi.fn();
    
    // Mock Audio
    global.Audio = vi.fn().mockImplementation(function(this: any) {
      this.duration = 10;
      setTimeout(() => {
        if (this.onloadedmetadata) this.onloadedmetadata();
      }, 10);
      return this;
    }) as any;

    // Mock alert
    global.alert = vi.fn();
  });

  it('releases the object URL once the duration is read', async () => {
    const { container } = render(<VoiceDropzone onFilesChange={vi.fn()} />);
    const file = new File(['audio'], 'leak.wav', { type: 'audio/wav' });
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
    await waitFor(() => expect(global.URL.revokeObjectURL).toHaveBeenCalledWith('mock-url'));
  });

  it('handles file selection via input', async () => {
    const onFilesChange = vi.fn();
    const { container } = render(<VoiceDropzone onFilesChange={onFilesChange} />);
    
    const file = new File(['audio'], 'test.wav', { type: 'audio/wav' });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    
    fireEvent.change(input, { target: { files: [file] } });
    
    await waitFor(() => {
      expect(screen.getByText('test.wav')).toBeInTheDocument();
    }, { timeout: 2000 });
    
    expect(onFilesChange).toHaveBeenCalledWith([file]);
  });

  it('handles drag and drop', async () => {
    const onFilesChange = vi.fn();
    render(<VoiceDropzone onFilesChange={onFilesChange} />);
    
    const dropzone = screen.getByText(/Drop audio samples here/i).closest('div')!;
    const file = new File(['audio'], 'dragged.wav', { type: 'audio/wav' });
    
    fireEvent.dragOver(dropzone);
    expect(await screen.findByText(/Drop to Upload/i)).toBeInTheDocument();
    
    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [file]
      }
    });
    
    await waitFor(() => {
      expect(screen.getByText('dragged.wav')).toBeInTheDocument();
    });
  });

  it('rejects non-audio files with a plain message', async () => {
    const onFilesChange = vi.fn();
    render(<VoiceDropzone onFilesChange={onFilesChange} />);
    const dropzone = screen.getByText(/Drop audio samples here/i).closest('div')!;
    const file = new File(['text'], 'test.txt', { type: 'text/plain' });

    fireEvent.drop(dropzone, {
      dataTransfer: {
        files: [file]
      }
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('test.txt');
    expect(global.alert).not.toHaveBeenCalled();
  });

  // #520: the backend only reads WAV samples; anything else was stored and
  // then silently ignored, so the dropzone must not take it.
  it('only offers and accepts WAV samples', async () => {
    const onFilesChange = vi.fn();
    const { container } = render(<VoiceDropzone onFilesChange={onFilesChange} />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toBe('.wav,audio/wav,audio/x-wav');
    expect(screen.queryByText(/mp3|m4a|flac|converts/i)).not.toBeInTheDocument();

    const wav = new File(['audio'], 'keep.wav', { type: 'audio/wav' });
    const mp3 = new File(['audio'], 'song.mp3', { type: 'audio/mpeg' });
    fireEvent.change(input, { target: { files: [wav, mp3] } });

    expect(await screen.findByText('keep.wav')).toBeInTheDocument();
    expect(onFilesChange).toHaveBeenLastCalledWith([wav]);
    expect(screen.getByRole('alert')).toHaveTextContent('Only WAV files work as voice samples. Skipped: song.mp3');
  });

  it('shows warning for short files', async () => {
    (global.Audio as any).mockImplementation(function(this: any) {
      this.duration = 1; // 1 second
      setTimeout(() => {
        if (this.onloadedmetadata) this.onloadedmetadata();
      }, 10);
      return this;
    });

    const onFilesChange = vi.fn();
    const { container } = render(<VoiceDropzone onFilesChange={onFilesChange} />);
    
    const file = new File(['audio'], 'short.wav', { type: 'audio/wav' });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    
    fireEvent.change(input, { target: { files: [file] } });
    
    await waitFor(() => {
      expect(screen.getByTitle(/Too short/i)).toBeInTheDocument();
    });
  });

  it('keeps a pick when the parent passes no files, and clears when the parent clears', async () => {
    const onFilesChange = vi.fn();
    const { container, rerender } = render(<VoiceDropzone onFilesChange={onFilesChange} />);
    const file = new File(['audio'], 'kept.wav', { type: 'audio/wav' });
    fireEvent.change(container.querySelector('input[type="file"]') as HTMLInputElement, { target: { files: [file] } });
    expect(await screen.findByText('kept.wav')).toBeInTheDocument();

    rerender(<VoiceDropzone files={[file]} onFilesChange={onFilesChange} />);
    expect(screen.getByText('1 file selected')).toBeInTheDocument();

    rerender(<VoiceDropzone files={[]} onFilesChange={onFilesChange} />);
    await waitFor(() => expect(screen.queryByText('kept.wav')).not.toBeInTheDocument());
  });

  it('removes a file when clicking X', async () => {
    const onFilesChange = vi.fn();
    const { container } = render(<VoiceDropzone onFilesChange={onFilesChange} />);
    
    const file = new File(['audio'], 'toremove.wav', { type: 'audio/wav' });
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    
    fireEvent.change(input, { target: { files: [file] } });
    
    const removeBtn = await screen.findByRole('button', { name: '' }); // The X btn
    fireEvent.click(removeBtn);

    await waitFor(() => {
      expect(screen.queryByText('toremove.wav')).not.toBeInTheDocument();
    });
    expect(onFilesChange).toHaveBeenLastCalledWith([]);
  });
});
