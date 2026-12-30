import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { WelcomePage } from '@/pages/Welcome/WelcomePage';
import { AssemblyPanel } from '@/pages/ProjectDetail/components/AssemblyPanel';
import { ChapterTextPanel } from '@/pages/Book/components/ChapterTextPanel';

vi.mock('@/api', () => ({ api: { fetchChapter: vi.fn(() => new Promise(() => {})) } }));

describe('words before release', () => {
  it('does not claim nothing leaves the machine', () => {
    render(<MemoryRouter><WelcomePage /></MemoryRouter>);
    expect(screen.queryByText(/Nothing leaves/)).not.toBeInTheDocument();
    expect(screen.getByText('Cloud voices are optional')).toBeInTheDocument();
  });

  it('offers to assemble from the empty assemblies card', () => {
    const start = vi.fn();
    render(<AssemblyPanel availableAudiobooks={[]} onStartAssembly={start} onDeleteAudiobook={vi.fn()} onUpdateMetadata={vi.fn()} />);
    expect(screen.getByText('Assemblies are made here, from your rendered chapters.')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Assemble Project' })[1]);
    expect(start).toHaveBeenCalled();
  });

  it('says Rendering while the chapter renders', () => {
    const chapter = { id: 'c', project_id: 'b', text_content: 'Text', char_count: 4, audio_status: 'done', has_wav: true } as never;
    render(<ChapterTextPanel chapter={chapter} variant="immediate" rendering />);
    expect(screen.getByText('Rendering')).toBeInTheDocument();
  });
});
