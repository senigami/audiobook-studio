import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { NewVoiceModal, RenameVoiceModal, AddVariantModal, MoveVariantModal } from '@/pages/Voices/components/VoiceModals';
import { EditProjectModal, CoverImageModal } from '@/pages/ProjectDetail/components/ProjectModals';
import { AddChapterModal } from '@/pages/Book/components/AddChapterModal';
import type { Project } from '@/types';

vi.mock('framer-motion', () => ({
  motion: { div: ({ children, ...props }: any) => <div {...props}>{children}</div> },
  AnimatePresence: ({ children }: any) => <>{children}</>,
}));

const project = { id: 'p', name: 'P', series: '', series_position: null, author: '', speaker_profile_name: null, cover_image_path: null, created_at: 1, updated_at: 1 } as Project;

// Opens a dialog from a real button, so return-focus is observable.
function Opener({ render: renderDialog }: { render: (open: boolean, close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>opener</button>
      {renderDialog(open, () => setOpen(false))}
    </>
  );
}

const cases: Array<[string, (open: boolean, close: () => void) => React.ReactNode]> = [
  ['NewVoiceModal', (o, c) => <NewVoiceModal isOpen={o} onClose={c} value="" onChange={vi.fn()} engine="xtts" onEngineChange={vi.fn()} onSubmit={vi.fn()} isCreating={false} />],
  ['RenameVoiceModal', (o, c) => <RenameVoiceModal isOpen={o} onClose={c} originalName="a" value="a" onChange={vi.fn()} onSubmit={vi.fn()} isRenaming={false} />],
  ['AddVariantModal', (o, c) => <AddVariantModal isOpen={o} onClose={c} speakerName="a" value="" onChange={vi.fn()} engine="xtts" onEngineChange={vi.fn()} onSubmit={vi.fn()} isAdding={false} />],
  ['MoveVariantModal', (o, c) => <MoveVariantModal isOpen={o} onClose={c} variantName="v" speakers={[]} selectedSpeakerId="" onSelectSpeaker={vi.fn()} onSubmit={vi.fn()} isMoving={false} />],
  ['EditProjectModal', (o, c) => <EditProjectModal isOpen={o} onClose={c} project={project} onSubmit={vi.fn()} submitting={false} />],
  ['AddChapterModal', (o, c) => <AddChapterModal isOpen={o} onClose={c} onSubmit={vi.fn()} submitting={false} />],
  ['CoverImageModal', (o, c) => <CoverImageModal isOpen={o} onClose={c} imagePath="/x.png" />],
];

describe('modal keyboard contract: Escape closes, focus returns to the opener', () => {
  it.each(cases)('%s', async (_name, build) => {
    render(<Opener render={build} />);
    const opener = screen.getByText('opener');
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
  });
});
