import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { OutsideAppRequest } from '@/types';
import { api } from '@/api';
import { SettingsGroup, SettingsRow } from '@/pages/Settings/components/SettingsComponents';
import { StatusCapsule, type StatusCapsuleTone } from '@/components/ui/StatusCapsule';

const RESULTS: Record<OutsideAppRequest['result'], { label: string; tone: StatusCapsuleTone }> = {
  ok: { label: 'Answered', tone: 'success' },
  wrong_key: { label: 'Wrong key', tone: 'warning' },
  refused: { label: 'Refused', tone: 'neutral' },
  rate_limited: { label: 'Too many', tone: 'warning' },
  bad_request: { label: 'Bad request', tone: 'warning' },
  failed: { label: 'Failed', tone: 'error' },
};

const formatTime = (at: number): string =>
  new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date(at * 1000));

/** Outside apps pane: what called Studio lately, so a failing connection can be told apart. */
export const RecentRequestsCard: React.FC = () => {
  const [requests, setRequests] = useState<OutsideAppRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const live = useRef(true);

  const load = useCallback(async () => {
    try {
      const found = await api.fetchTtsApiRecentRequests();
      if (!live.current) return;
      setRequests(found);
      setFailed(false);
    } catch {
      if (live.current) setFailed(true);
    }
  }, []);

  useEffect(() => {
    live.current = true;
    void load();
    return () => { live.current = false; };
  }, [load]);

  return (
    <SettingsGroup
      id="outside-apps-requests"
      title="Recent requests"
      footnote="The last 50 requests since Studio started. The text sent and the key are never kept."
    >
      {failed ? (
        <SettingsRow title="Couldn't read the requests" description="Press Refresh to try again." />
      ) : requests === null ? (
        <SettingsRow title="Reading requests..." />
      ) : requests.length === 0 ? (
        <SettingsRow title="No requests yet" description="Requests from other apps appear here as they arrive." />
      ) : requests.map((request, index) => {
        const result = RESULTS[request.result] ?? RESULTS.failed;
        return (
          <SettingsRow
            key={`${request.at}-${index}`}
            title={request.app}
            description={`${request.method} ${request.path} · ${request.duration_ms.toLocaleString()} ms · ${formatTime(request.at)} · ${request.client}`}
            control={<StatusCapsule tone={result.tone}>{result.label} · {request.status}</StatusCapsule>}
          />
        );
      })}
      <button type="button" className="inset-action-row" onClick={() => void load()}>
        Refresh
      </button>
    </SettingsGroup>
  );
};
