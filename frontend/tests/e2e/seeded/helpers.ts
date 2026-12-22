import { expect, type APIRequestContext } from '@playwright/test';

// Shared setup for the seeded stories. Real backend, no API mocking.

export interface SeededBook {
  id: string;
  chapters: { id: string; title: string }[];
}

// Waits for the TTS Server, enables the bundled Mixed engine (voices are only
// usable while their engine is ready and enabled) and returns the seeded book.
export async function prepareSeededBook(request: APIRequestContext): Promise<SeededBook> {
  await expect
    .poll(async () => (await (await request.get('/api/home')).json()).system_info?.startup_ready, {
      timeout: 90_000,
    })
    .toBe(true);
  expect((await request.post('/api/engines/mixed/verify')).ok()).toBe(true);
  expect((await request.put('/api/engines/mixed/settings', { data: { enabled: true } })).ok()).toBe(true);

  const projects = await (await request.get('/api/projects')).json();
  const book = projects.find((p: { name: string }) => p.name === 'E2E Voice Book');
  expect(book, 'seeded project exists').toBeTruthy();
  const chapters = await (await request.get(`/api/projects/${book.id}/chapters`)).json();
  return {
    id: book.id,
    chapters: chapters.map((c: { id: string; title: string }) => ({ id: c.id, title: c.title })),
  };
}
