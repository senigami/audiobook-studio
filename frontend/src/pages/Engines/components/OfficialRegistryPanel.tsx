import React, { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { api } from '@/api';
import { StatusCapsule } from '@/components/ui/StatusCapsule';
import { SettingsGroup, SettingsRow } from '@/pages/Settings/components/SettingsComponents';
import { EngineLogoTile } from '@/pages/Engines/components/EngineLogoTile';

interface RegistryPlugin {
  id: string;
  name: string;
  summary: string;
  trust_level: string;
  repo_url: string;
  version?: string;
  homepage?: string;
  docs_url?: string;
  icon?: string;
  /** Address of the logo Studio ships for this entry, when it has one. */
  logo_url?: string;
  tags?: string[];
  min_studio?: string;
  compatibility?: string[];
  requirements?: string[];
}

interface OfficialRegistryPanelProps {
  onInstallGithubUrl: (url: string) => void;
  importing: boolean;
  /** Registry ids (tts_<engine_id>) of engines already installed. */
  installedIds?: string[];
  /** Changing it asks the registry again (Refresh plugins). */
  reloadKey?: number;
}

export const OfficialRegistryPanel: React.FC<OfficialRegistryPanelProps> = ({ onInstallGithubUrl, importing, installedIds = [], reloadKey = 0 }) => {
  const [plugins, setPlugins] = useState<RegistryPlugin[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [manualUrl, setManualUrl] = useState('');

  useEffect(() => {
    let mounted = true;
    const fetchRegistry = async () => {
      try {
        setLoading(true);
        const data = await api.fetchOfficialPluginRegistry();
        if (mounted) {
          setPlugins(Array.isArray(data) ? data : []);
          setError(null);
        }
      } catch (err) {
        if (mounted) {
          setError('Failed to load official plugin registry.');
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };
    void fetchRegistry();
    return () => { mounted = false; };
  }, [reloadKey]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualUrl.trim()) return;
    onInstallGithubUrl(manualUrl.trim());
    setManualUrl('');
  };

  const available = plugins.filter((plugin) => !installedIds.includes(plugin.id));

  // "Available to add" (M5): App Store style rows with Get; installed engines
  // are listed in their own group above, so they are not repeated here.
  return (
    <SettingsGroup
      id="engines-available"
      title="Available to add"
      footnote="Plugins run unsandboxed. Install only from sources you trust, and review the dependencies before you confirm."
    >
      {loading ? (
        <SettingsRow title="Looking for engines…" control={<Loader2 size={14} className="spin" aria-hidden="true" />} />
      ) : error ? (
        <SettingsRow title={error} description="Refresh plugins from the More menu to try again." />
      ) : available.length === 0 ? (
        <SettingsRow
          title={plugins.length === 0 ? 'No official plugins available.' : 'Every official engine is installed.'}
        />
      ) : (
        available.map((plugin) => {
          const meta = [...(plugin.tags ?? []), ...(plugin.compatibility ?? [])];
          return (
            <SettingsRow
              key={plugin.id}
              testId={`registry-row-${plugin.id}`}
              leading={<EngineLogoTile logos={[plugin.logo_url]} name={plugin.name || plugin.id} />}
              title={plugin.name}
              description={plugin.summary}
              hint={
                <span className="registry-row__meta">
                  {plugin.trust_level === 'official' && <StatusCapsule tone="neutral">Official</StatusCapsule>}
                  {plugin.version && <span>Version {plugin.version}</span>}
                  {meta.map((item) => <span key={item}>{item}</span>)}
                  {plugin.requirements && plugin.requirements.length > 0 && (
                    <span>Requires: {plugin.requirements.join(', ')}</span>
                  )}
                  {plugin.repo_url && <a href={plugin.repo_url} target="_blank" rel="noreferrer">Repository</a>}
                  {plugin.homepage && <a href={plugin.homepage} target="_blank" rel="noreferrer">Homepage</a>}
                  {plugin.docs_url && <a href={plugin.docs_url} target="_blank" rel="noreferrer">Documentation</a>}
                </span>
              }
              control={
                <button
                  type="button"
                  className="settings-row-btn"
                  disabled={importing}
                  aria-label={`Get ${plugin.name}`}
                  onClick={() => onInstallGithubUrl(plugin.repo_url)}
                >
                  Get
                </button>
              }
            />
          );
        })
      )}
      <form className="inset-nav-row inset-nav-row--static" onSubmit={handleManualSubmit}>
        <span className="inset-nav-row__text">
          <label className="inset-nav-row__title" htmlFor="engines-github-url">Install from GitHub</label>
          <span className="inset-nav-row__sub">Paste the address of a compatible plugin repository.</span>
        </span>
        <span className="inset-nav-row__trail">
          <input
            id="engines-github-url"
            type="url"
            className="settings-input"
            placeholder="https://github.com/owner/repo.git"
            value={manualUrl}
            onChange={(e) => setManualUrl(e.target.value)}
            disabled={importing}
            required
          />
          <button
            type="submit"
            className="settings-row-btn"
            disabled={importing || !manualUrl.trim()}
            aria-label="Install plugin from GitHub URL"
          >
            Install
          </button>
        </span>
      </form>
    </SettingsGroup>
  );
};
