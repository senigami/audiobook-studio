import { useNavigate, useParams } from 'react-router-dom';
import { HelpReader } from '@/help/HelpReader';
import { screenPath } from '@/help/openScreen';

export function HelpPage() {
  const { section, page } = useParams<{ section?: string; page?: string }>();
  const navigate = useNavigate();
  return (
    <HelpReader
      page={section ? [section, page].filter(Boolean).join('/') : null}
      onOpen={next => navigate(`/help/${next}`)}
      onOpenScreen={screen => navigate(screenPath(screen))}
    />
  );
}
