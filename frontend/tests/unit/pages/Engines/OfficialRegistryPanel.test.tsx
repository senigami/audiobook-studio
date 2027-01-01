import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { OfficialRegistryPanel } from '@/pages/Engines/components/OfficialRegistryPanel';

vi.mock('@/api', () => ({
  api: {
    fetchOfficialPluginRegistry: vi.fn(),
  },
}));

describe('OfficialRegistryPanel', () => {
  const onInstallGithubUrl = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads and renders official registry entries with install actions', async () => {
    vi.mocked(api.fetchOfficialPluginRegistry).mockResolvedValue([
      {
        id: 'tts_test',
        name: 'Test Plugin',
        summary: 'A plugin for testing',
        trust_level: 'official',
        repo_url: 'https://github.com/test/plugin.git',
        version: '1.2.0',
        tags: ['local'],
        compatibility: ['macOS'],
        requirements: ['ffmpeg'],
      },
    ]);

    render(<OfficialRegistryPanel onInstallGithubUrl={onInstallGithubUrl} importing={false} />);

    expect(screen.getByRole('heading', { name: 'Available to add' })).toBeInTheDocument();
    expect(await screen.findByText('Test Plugin')).toBeInTheDocument();
    // One sentence-case "Official" mark per official row.
    expect(screen.getByText('Official')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Get Test Plugin' })).toHaveTextContent('Get');
    expect(screen.getByText('A plugin for testing')).toBeInTheDocument();
    expect(screen.getByText('local')).toBeInTheDocument();
    // The version is shown before you download anything.
    expect(screen.getByText('Version 1.2.0')).toBeInTheDocument();
    expect(screen.getByText('macOS')).toBeInTheDocument();
    expect(screen.getByText((_content, element) => element?.textContent === 'Requires: ffmpeg')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Get Test Plugin' }));

    expect(onInstallGithubUrl).toHaveBeenCalledWith('https://github.com/test/plugin.git');
  });

  it('lists only engines that are not installed yet', async () => {
    vi.mocked(api.fetchOfficialPluginRegistry).mockResolvedValue([
      { id: 'tts_have', name: 'Have It', summary: 's', trust_level: 'official', repo_url: 'https://github.com/test/have.git' },
      { id: 'tts_want', name: 'Want It', summary: 's', trust_level: 'official', repo_url: 'https://github.com/test/want.git' },
    ]);

    render(<OfficialRegistryPanel onInstallGithubUrl={onInstallGithubUrl} importing={false} installedIds={['tts_have']} />);

    expect(await screen.findByRole('button', { name: 'Get Want It' })).toBeInTheDocument();
    expect(screen.queryByText('Have It')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Get Have It' })).toBeNull();
  });

  it('says so when every official engine is installed', async () => {
    vi.mocked(api.fetchOfficialPluginRegistry).mockResolvedValue([
      { id: 'tts_have', name: 'Have It', summary: 's', trust_level: 'official', repo_url: 'https://github.com/test/have.git' },
    ]);

    render(<OfficialRegistryPanel onInstallGithubUrl={onInstallGithubUrl} importing={false} installedIds={['tts_have']} />);

    expect(await screen.findByText('Every official engine is installed.')).toBeInTheDocument();
  });

  it('submits a pasted GitHub repository URL through the install callback', async () => {
    vi.mocked(api.fetchOfficialPluginRegistry).mockResolvedValue([]);

    render(<OfficialRegistryPanel onInstallGithubUrl={onInstallGithubUrl} importing={false} />);

    const input = await screen.findByPlaceholderText('https://github.com/owner/repo.git');
    fireEvent.change(input, { target: { value: 'https://github.com/custom/repo.git' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Install plugin from GitHub URL' }));

    expect(onInstallGithubUrl).toHaveBeenCalledWith('https://github.com/custom/repo.git');
  });

  it('shows a useful error when the registry request fails', async () => {
    vi.mocked(api.fetchOfficialPluginRegistry).mockRejectedValue(new Error('network down'));

    render(<OfficialRegistryPanel onInstallGithubUrl={onInstallGithubUrl} importing={false} />);

    expect(await screen.findByText('Failed to load official plugin registry.')).toBeInTheDocument();
  });

  it('disables install controls while an import is active', async () => {
    vi.mocked(api.fetchOfficialPluginRegistry).mockResolvedValue([
      {
        id: 'tts_test',
        name: 'Test Plugin',
        summary: 'A plugin for testing',
        trust_level: 'official',
        repo_url: 'https://github.com/test/plugin.git',
      },
    ]);

    render(<OfficialRegistryPanel onInstallGithubUrl={onInstallGithubUrl} importing />);

    await screen.findByText('Test Plugin');

    expect(screen.getByRole('button', { name: 'Get Test Plugin' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Install plugin from GitHub URL' })).toBeDisabled();
  });
});
