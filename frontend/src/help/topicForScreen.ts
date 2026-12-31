/** The Help topic for the screen you are on, or null for none. In the app's first load, so no pages here. */
const BOOK_STAGE_TOPICS: Record<string, string> = {
  book: 'user-guide/project-workspace',
  contents: 'user-guide/chapters-tab',
  cast: 'user-guide/characters-tab',
  chapter: 'user-guide/chapter-editor',
  pronunciation: 'user-guide/project-workspace',
  publish: 'user-guide/assemblies-tab',
  backups: 'user-guide/backups-tab',
};

const SCREEN_TOPICS: Record<string, string> = {
  library: 'user-guide/project-library',
  project: 'user-guide/project-library',
  chapter: 'user-guide/chapter-editor',
  voices: 'user-guide/voice-lab',
  queue: 'user-guide/processing-queue',
  activity: 'user-guide/processing-queue',
  engines: 'engines/engine-settings',
  integrations: 'api/overview',
  settings: 'user-guide/settings',
};

export const topicForScreen = (pathname: string): string | null => {
  const [, first, , stage] = pathname.split('/');
  if (first === 'book') return BOOK_STAGE_TOPICS[stage] ?? 'user-guide/project-workspace';
  return SCREEN_TOPICS[first] ?? null;
};
