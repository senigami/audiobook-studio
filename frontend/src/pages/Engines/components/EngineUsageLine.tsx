import React from 'react';
import { usageLevel, usageText, type UsageModel } from '@/pages/Engines/components/useEngineUsage';
import '@/pages/Engines/components/EngineCard.css';

/** One quiet line about the account's allowance; `detail` adds the plan and Refresh. */
export const EngineUsageLine: React.FC<{ model: UsageModel; engineName: string; detail?: boolean }> = ({ model, engineName, detail = false }) => {
  if (model.phase === 'hidden' || model.phase === 'loading') return null;
  const level = model.usage ? usageLevel(model.usage) : 'ok';
  let text = model.usage ? usageText(model.usage) : 'Could not check your allowance.';
  if (detail && model.usage?.plan) text += ` · ${model.usage.plan} plan`;
  const tone = level === 'ok' ? '' : ` engine-usage--${level}`;
  if (!detail) {
    return <span className={`inset-nav-row__sub engine-usage${tone}`} data-testid="engine-usage-row">{text}</span>;
  }
  return (
    <p className={`engine-usage engine-usage--detail${tone}`} data-testid="engine-usage-detail">
      <span role="status">{text}</span>{' '}
      <button type="button" className="plugin-updates__check" aria-label={`Refresh ${engineName} allowance`} onClick={model.refresh}>
        Refresh
      </button>
    </p>
  );
};
