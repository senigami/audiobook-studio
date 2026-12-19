import React, { useMemo } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { createStudioShellState } from '@/app/layout/StudioShell';
import type { StudioShellState } from '@/app/navigation/model';

interface ProjectViewRouteProps {
  children: (props: { shellState: StudioShellState }) => React.ReactNode;
  loading: boolean;
  connected: boolean;
  isReconnecting: boolean;
  refreshingSource?: 'bootstrap' | 'terminal' | 'reconnect' | 'refresh';
  projectId?: string;
  projectTitle?: string;
  chapterTitle?: string;
}

export const ProjectViewRoute: React.FC<ProjectViewRouteProps> = ({ 
  children, 
  loading, 
  connected,
  isReconnecting,
  refreshingSource,
  projectId,
  projectTitle,
  chapterTitle
}) => {
  const { projectId: routeProjectId } = useParams<{ projectId: string }>();
  const location = useLocation();

  const shellState = useMemo(() => {
    return createStudioShellState({
      pathname: location.pathname,
      search: location.search,
      loading,
      connected,
      isReconnecting,
      hydrationSource: refreshingSource,
      projectId: projectId || routeProjectId,
      projectTitle,
      chapterTitle,
    });
  }, [location.pathname, location.search, loading, connected, isReconnecting, refreshingSource, projectId, routeProjectId, projectTitle, chapterTitle]);

  return <>{children({ shellState })}</>;
};
