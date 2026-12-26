import React from 'react';
import { ExternalLink } from 'lucide-react';
import { ExternalApiCard } from '@/pages/Integrations/components/ExternalApiCard';
import { SettingsGroup } from '@/pages/Settings/components/SettingsComponents';
import '@/pages/Settings/components/SettingsComponents.css';

interface IntegrationsPageProps {
  onShowNotification?: (message: string) => void;
}

// The gateway guide is public documentation, so it lives on the docs site
// (M5): the pane keeps the switch, the key, the status and these links.
const DEVELOPER_GUIDE_URL = 'https://senigami.github.io/audiobook-studio/handbook/#api/overview';
const API_REFERENCE_PATH = '/api/v1/tts/docs';

/** The Outside apps settings pane (`/integrations`). */
export const IntegrationsPage: React.FC<IntegrationsPageProps> = ({ onShowNotification }) => (
  <section aria-labelledby="integrations-title" className="settings-pane">
    <h1 id="integrations-title" className="sr-only">Outside apps</h1>

    <ExternalApiCard onShowNotification={onShowNotification} />

    <SettingsGroup
      id="outside-apps-docs"
      title="Documentation"
      footnote="The API reference needs the access key too."
    >
      <a className="inset-nav-row" href={DEVELOPER_GUIDE_URL} target="_blank" rel="noopener noreferrer">
        <span className="inset-nav-row__text">
          <span className="inset-nav-row__title">Developer guide</span>
          <span className="inset-nav-row__sub">Endpoints, security and examples, on the docs site</span>
        </span>
        <ExternalLink size={14} aria-hidden="true" className="inset-nav-row__chevron" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
      <a className="inset-nav-row" href={API_REFERENCE_PATH} target="_blank" rel="noopener noreferrer">
        <span className="inset-nav-row__text">
          <span className="inset-nav-row__title">API reference</span>
          <span className="inset-nav-row__sub">Every endpoint, served by this Studio</span>
        </span>
        <ExternalLink size={14} aria-hidden="true" className="inset-nav-row__chevron" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    </SettingsGroup>
  </section>
);
