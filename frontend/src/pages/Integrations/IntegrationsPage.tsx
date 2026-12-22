import React from 'react';
import { ExternalApiCard } from '@/pages/Integrations/components/ExternalApiCard';
import { ApiGuidePanel } from '@/pages/Integrations/components/ApiGuidePanel';

interface IntegrationsPageProps {
  onShowNotification?: (message: string) => void;
}

export const IntegrationsPage: React.FC<IntegrationsPageProps> = ({ onShowNotification }) => {
  return (
    <section aria-labelledby="integrations-title" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      <header>
        <h1 id="integrations-title" style={{ margin: 0, fontSize: '2rem', color: 'var(--text-primary)' }}>
          Integrations
        </h1>
      </header>

      <ExternalApiCard onShowNotification={onShowNotification} />
      <ApiGuidePanel />
    </section>
  );
};
