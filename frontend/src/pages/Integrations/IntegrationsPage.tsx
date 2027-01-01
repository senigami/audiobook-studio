import React from 'react';
import { ChevronRight, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ExternalApiCard } from '@/pages/Integrations/components/ExternalApiCard';
import { RecentRequestsCard } from '@/pages/Integrations/components/RecentRequestsCard';
import { SettingsGroup } from '@/pages/Settings/components/SettingsComponents';
import '@/pages/Settings/components/SettingsComponents.css';

interface IntegrationsPageProps {
  onShowNotification?: (message: string) => void;
}

const API_REFERENCE_PATH = '/api/v1/tts/docs';

/** The Outside apps settings pane (`/integrations`). */
export const IntegrationsPage: React.FC<IntegrationsPageProps> = ({ onShowNotification }) => (
  <section aria-labelledby="integrations-title" className="settings-pane">
    <h1 id="integrations-title" className="sr-only">Outside apps</h1>

    <ExternalApiCard onShowNotification={onShowNotification} />

    <RecentRequestsCard />

    <SettingsGroup
      id="outside-apps-docs"
      title="Documentation"
      footnote="The API reference needs the access key too."
    >
      <Link className="inset-nav-row" to="/help/api/overview">
        <span className="inset-nav-row__text">
          <span className="inset-nav-row__title">Developer guide</span>
          <span className="inset-nav-row__sub">Endpoints, security and examples, in Help</span>
        </span>
        <ChevronRight size={14} aria-hidden="true" className="inset-nav-row__chevron" />
      </Link>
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
