import React from 'react';
import { allowanceBar, usageLevel, usageText, type UsageModel } from '@/pages/Engines/components/useEngineUsage';
import '@/pages/Engines/components/EngineCard.css';

/** One quiet line about the account's allowance; `detail` adds the plan and Refresh. */
export const EngineUsageLine: React.FC<{ model: UsageModel; engineName: string; detail?: boolean }> = ({ model, engineName, detail = false }) => {
  if (model.phase === 'hidden' || model.phase === 'loading') return null;
  const level = model.usage ? usageLevel(model.usage) : 'ok';
  let text = model.usage ? usageText(model.usage) : 'Could not check your allowance.';
  if (detail && model.usage?.plan) text += ` · ${model.usage.plan} plan`;
  const tone = level === 'ok' ? '' : ` engine-usage--${level}`;
  const bar = model.usage ? allowanceBar(model.usage, Date.now()) : null;
  const meter = bar && (
    <span className={`allowance-bar${level === 'ok' ? '' : ` allowance-bar--${level}`}`}>
      <span
        className="allowance-bar__track"
        role="meter"
        aria-label={bar.label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={bar.share}
        aria-valuetext={bar.percent}
        title={bar.label}
      >
        <span className="allowance-bar__fill" style={{ width: `${bar.share}%` }} />
        {bar.today !== null && <span className="allowance-bar__today" style={{ left: `${bar.today}%` }} />}
      </span>
      <span className="allowance-bar__percent" aria-hidden="true">{bar.percent}</span>
    </span>
  );
  if (!detail) {
    return (
      <>
        <span className={`inset-nav-row__sub engine-usage${tone}`} data-testid="engine-usage-row">{text}</span>
        {meter}
      </>
    );
  }
  return (
    <div className={`engine-usage engine-usage--detail${tone}`} data-testid="engine-usage-detail">
      <span role="status">{text}</span>{' '}
      <button type="button" className="plugin-updates__check" aria-label={`Refresh ${engineName} allowance`} onClick={model.refresh}>
        Refresh
      </button>
      {meter}
    </div>
  );
};
