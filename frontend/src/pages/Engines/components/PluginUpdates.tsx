import React from 'react';
import type { TtsEngine } from '@/types';
import type { PluginUpdate } from '@/api';
import { SettingsRow } from '@/pages/Settings/components/SettingsComponents';
import { EngineLogoTile } from '@/pages/Engines/components/EngineLogoTile';
import { lastCheckedText, type PluginUpdatesModel, type RowState } from '@/pages/Engines/components/usePluginUpdates';

const VersionLine: React.FC<{ item: PluginUpdate; state?: RowState }> = ({ item, state }) => (
  <span className="plugin-update__versions">
    {state?.phase === 'updated' ? (
      <span>Now on {state.version}</span>
    ) : (
      <>
        <span>You have {item.installed_version}</span>
        <strong>New version {item.available_version}</strong>
      </>
    )}
    {state?.phase === 'updated' && state.note ? <span>{state.note}</span> : null}
    {state?.phase === 'failed' ? <span className="plugin-update__error" role="alert">{state.message}</span> : null}
  </span>
);

/** The group at the top of the Engines page: one row per outdated plugin, and Update All. */
export const PluginUpdatesGroup: React.FC<{
  model: PluginUpdatesModel;
  engines: TtsEngine[];
  /** Registry logo address by engine id, used when the plugin has no logo of its own. */
  registryLogos?: Record<string, string>;
}> = ({ model, engines, registryLogos = {} }) => {
  const { rows, states, running, pending } = model;
  if (rows.length === 0) return null;
  const title = running ? 'Updating plugins' : pending.length > 0 ? 'Updates available' : 'Plugins updated';
  return (
    <section aria-labelledby="engines-updates-heading" className="settings-group" data-testid="plugin-updates">
      <div className="plugin-updates__head">
        <h2 id="engines-updates-heading" className="inset-heading">{title}</h2>
        {!running && pending.length > 1 && (
          <button type="button" className="settings-row-btn settings-row-btn--primary" onClick={() => void model.updateAll()}>
            Update All
          </button>
        )}
      </div>
      <div className="inset-group">
        {rows.map((item) => {
          const state = states[item.engine_id];
          const logo = engines.find((e) => e.engine_id === item.engine_id)?.logo_url;
          const busy = state?.phase === 'updating' || state?.phase === 'checking' || state?.phase === 'waiting';
          return (
            <SettingsRow
              key={item.engine_id}
              testId={`plugin-update-${item.engine_id}`}
              leading={<EngineLogoTile logos={[logo, registryLogos[item.engine_id]]} name={item.name} />}
              title={item.name}
              description={item.whats_new || undefined}
              hint={<VersionLine item={item} state={state} />}
              control={
                state?.phase === 'updated' ? (
                  <span className="plugin-update__done" role="status">Updated</span>
                ) : (
                  <button
                    type="button"
                    className="settings-row-btn"
                    disabled={busy || running}
                    aria-label={`Update ${item.name}`}
                    onClick={() => void model.updateOne(item)}
                  >
                    {state?.phase === 'updating' ? 'Updating…' : state?.phase === 'checking' ? 'Checking…' : state?.phase === 'waiting' ? 'Waiting…' : 'Update'}
                  </button>
                )
              }
            />
          );
        })}
      </div>
      <p className="inset-footnote" role={running ? 'status' : undefined}>
        {running
          ? 'You can keep working, but wait to start a render until the update is done.'
          : 'Your voices, settings and API keys stay as they are. The engines that come with Studio update with Studio.'}
      </p>
    </section>
  );
};

/** The line under Installed: whether everything is current, when that was checked, and Check now. */
export const PluginUpdatesFootnote: React.FC<{ model: PluginUpdatesModel }> = ({ model }) => {
  const { status, pending, checking, checkFailed } = model;
  if (!status) return null;
  const failed = checkFailed || (status.last_check_failed && status.checked_at === null);
  const parts: string[] = [];
  if (failed) parts.push("Couldn't check for plugin updates. Check your internet connection.");
  else if (pending.length === 0 && status.checked_at !== null) parts.push('All plugins are up to date.');
  if (status.checked_at !== null) parts.push(`Last checked ${lastCheckedText(status.checked_at)}.`);
  parts.push('Studio checks once a day when you open this page.');
  return (
    <span data-testid="plugin-updates-footnote">
      <span role="status">{parts.join(' ')}</span>{' '}
      <button type="button" className="plugin-updates__check" disabled={checking} onClick={() => void model.checkNow()}>
        {checking ? 'Checking…' : 'Check now'}
      </button>
    </span>
  );
};
