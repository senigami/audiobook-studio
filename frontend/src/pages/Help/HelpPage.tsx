import { useNavigate, useParams } from 'react-router-dom';
import { HelpReader } from '@/help/HelpReader';
import { screenPath } from '@/help/openScreen';
import { topicHref } from '@/help/topicHref';

export function HelpPage() {
  const { '*': page } = useParams();
  const navigate = useNavigate();
  return (
    <HelpReader
      page={page?.replace(/\/+$/, '') || null}
      hrefFor={topicHref}
      onOpen={next => navigate(`/help/${next}`)}
      onOpenScreen={screen => navigate(screenPath(screen))}
    />
  );
}
