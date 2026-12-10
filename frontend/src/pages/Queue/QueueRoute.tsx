import React, { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { createStudioShellState } from '@/app/layout/StudioShell';
import type { StudioShellState } from '@/app/navigation/model';

interface QueueRouteProps {
  children: (props: { shellState: StudioShellState }) => React.ReactNode;
  loading: boolean;
  connected: boolean;
  isReconnecting: boolean;
  refreshingSource?: 'bootstrap' | 'terminal' | 'reconnect' | 'refresh';
}

export const QueueRoute: React.FC<QueueRouteProps> = ({ 
  children, 
  loading, 
  connected, 
  isReconnecting, 
  refreshingSource 
}) => {
  const location = useLocation();

  const shellState = useMemo(() => {
    return createStudioShellState({
      pathname: location.pathname,
      search: location.search,
      loading,
      connected,
      isReconnecting,
      hydrationSource: refreshingSource,
    });
  }, [location.pathname, location.search, loading, connected, isReconnecting, refreshingSource]);

  return <>{children({ shellState })}</>;
};
