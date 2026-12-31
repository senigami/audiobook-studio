import { describe, it, expect } from 'vitest';
import { deriveNavigationState } from '@/app/layout/StudioShell';

describe('navigation mapping', () => {
  it.each([
    ['/', undefined, { routeKind: 'welcome', activeGlobalId: 'library' }],
    ['/queue', undefined, { routeKind: 'queue', activeGlobalId: 'queue' }],
    ['/voices', undefined, { routeKind: 'voices', activeGlobalId: 'voices' }],
    ['/settings/engines', undefined, { routeKind: 'settings', activeGlobalId: 'settings' }],
    ['/project/p123', undefined, { routeKind: 'project-chapters', activeGlobalId: 'project', activeProjectId: 'p123' }],
    ['/project/p123', '?tab=assemblies', { activeProjectSubnavId: 'project-assemblies' }],
    ['/project/p123', '?tab=backups', { activeProjectSubnavId: 'project-backups' }],
    ['/chapter/c456', undefined, { routeKind: 'chapter-editor', activeGlobalId: 'project', activeChapterId: 'c456' }],
    ['/some/weird/path', undefined, { routeKind: 'unknown' }],
  ])('maps %s %s to its navigation state', (path, search, expected) => {
    expect(deriveNavigationState(path, search)).toMatchObject(expected);
  });
});
