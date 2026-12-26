import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { AddChapterModal } from '@/pages/Book/components/AddChapterModal';
import { CoverImageModal } from '@/pages/ProjectDetail/components/ProjectModals';
import * as toast from '@/utils/toast';

// Mock framer-motion to avoid animation issues in tests
vi.mock('framer-motion', () => ({
  motion: {
    div: ({ children, ...props }: any) => <div {...props}>{children}</div>,
  },
}));

describe('ProjectModals', () => {
  describe('AddChapterModal', () => {
    it('calls onSubmit with title and text', async () => {
      const onSubmit = vi.fn();
      render(
        <AddChapterModal 
          isOpen={true} 
          onClose={vi.fn()} 
          onSubmit={onSubmit} 
          submitting={false} 
        />
      );

      fireEvent.change(screen.getByPlaceholderText('e.g. Chapter 1'), { target: { value: 'New Chapter' } });
      fireEvent.click(await screen.findByRole('radio', { name: 'Paste' }));
      fireEvent.change(await screen.findByPlaceholderText('Paste your chapter text here...'), { target: { value: 'Some text' } });
      fireEvent.click(await screen.findByRole('button', { name: 'Create' }));

      expect(onSubmit).toHaveBeenCalledWith('New Chapter', 'Some text', null);
    });

    it('handles file upload and clearing', async () => {
      const onSubmit = vi.fn();
      const { container } = render(
        <AddChapterModal 
          isOpen={true} 
          onClose={vi.fn()} 
          onSubmit={onSubmit} 
          submitting={false} 
        />
      );

      fireEvent.click(screen.getByRole('radio', { name: 'Upload' }));
      const file = new File(['hello'], 'hello.txt', { type: 'text/plain' });
      const input = container.querySelector('input[type="file"]') as HTMLInputElement;
      
      fireEvent.change(input, { target: { files: [file] } });
      expect(await screen.findByText('hello.txt')).toBeInTheDocument();
      
      // Clearing file
      fireEvent.click(await screen.findByRole('button', { name: 'Remove hello.txt' }));
      expect(screen.queryByText('hello.txt')).not.toBeInTheDocument();
    });

    it('rejects unsupported files with a toast and clears the selection', () => {
      const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
      const { container } = render(
        <AddChapterModal
          isOpen={true}
          onClose={vi.fn()}
          onSubmit={vi.fn()}
          submitting={false}
        />
      );

      fireEvent.click(screen.getByRole('radio', { name: 'Upload' }));
      const file = new File(['bad'], 'bad.pdf', { type: 'application/pdf' });
      const input = container.querySelector('input[type="file"]') as HTMLInputElement;

      fireEvent.change(input, { target: { files: [file] } });

      expect(toastSpy).toHaveBeenCalledWith("Studio can't import bad.pdf. Use .docx, .txt or .md.");
      expect(screen.queryByText('bad.pdf')).not.toBeInTheDocument();
    });

    it('accepts a .docx manuscript in the single-file picker', async () => {
      vi.restoreAllMocks();
      const toastSpy = vi.spyOn(toast, 'emitToast').mockImplementation(() => undefined);
      const { container } = render(<AddChapterModal isOpen onClose={vi.fn()} onSubmit={vi.fn()} submitting={false} />);
      fireEvent.click(screen.getByRole('radio', { name: 'Upload' }));
      const input = container.querySelector('input[type="file"]') as HTMLInputElement;
      expect(input.accept).toBe('.docx,.txt,.md');
      const docx = new File(['PK'], 'ch08.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
      fireEvent.change(input, { target: { files: [docx] } });
      expect(await screen.findByText('ch08.docx')).toBeInTheDocument();
      expect(toastSpy).not.toHaveBeenCalled();
    });
  });

  describe('CoverImageModal', () => {
    it('renders image and handles close', () => {
      const onClose = vi.fn();
      render(
        <CoverImageModal 
          isOpen={true} 
          onClose={onClose} 
          imagePath="/path/to/cover.jpg" 
        />
      );

      const img = screen.getByAltText('Cover');
      expect(img).toHaveAttribute('src', '/path/to/cover.jpg');
      
      // Clicking the overlay closes
      fireEvent.click(screen.getByAltText('Cover').parentElement as HTMLElement);
      expect(onClose).toHaveBeenCalled();
      
      // Clicking the image itself does NOT close (stopPropagation)
      onClose.mockClear();
      fireEvent.click(img);
      expect(onClose).not.toHaveBeenCalled();
    });
  });
});
