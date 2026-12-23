import { expect, type APIRequestContext, type Page } from '@playwright/test';

// Shared setup for the seeded specs (seeded_backend.py). Setup and read-back go
// through the API; what is under test goes through the page.

export interface SeededBook {
  id: string;
  chapters: Record<string, string>; // title -> id
}

export async function bootSeededBook(request: APIRequestContext): Promise<SeededBook> {
  // The app shows its startup skeleton until the TTS Server reports ready.
  await expect
    .poll(async () => (await (await request.get('/api/home')).json()).system_info?.startup_ready, {
      timeout: 90_000,
    })
    .toBe(true);
  // The bundled Mixed engine needs no model, so verify and enable it. Voices are
  // only selectable while their engine is ready and enabled.
  expect((await request.post('/api/engines/mixed/verify')).ok()).toBe(true);
  expect((await request.put('/api/engines/mixed/settings', { data: { enabled: true } })).ok()).toBe(true);

  const projects = await (await request.get('/api/projects')).json();
  const book = projects.find((p: { name: string }) => p.name === 'E2E Voice Book');
  expect(book, 'seeded project exists').toBeTruthy();
  const chapters = await (await request.get(`/api/projects/${book.id}/chapters`)).json();
  return {
    id: book.id,
    chapters: Object.fromEntries(chapters.map((c: { title: string; id: string }) => [c.title, c.id])),
  };
}

export async function storedProjectVoice(request: APIRequestContext, bookId: string) {
  const res = await request.get(`/api/projects/${bookId}`);
  expect(res.ok()).toBe(true);
  return (await res.json()).speaker_profile_name ?? null;
}

export async function storedChapter(request: APIRequestContext, bookId: string, chapterId: string) {
  const res = await request.get(`/api/projects/${bookId}/chapters`);
  expect(res.ok()).toBe(true);
  const chapter = (await res.json()).find((c: { id: string }) => c.id === chapterId);
  expect(chapter, 'chapter exists').toBeTruthy();
  return chapter as { speaker_profile_name: string | null; audio_status: string };
}

/** Sets the project voice through the API (setup only). null clears it. */
export async function setProjectVoice(request: APIRequestContext, bookId: string, voice: string | null) {
  const res = await request.put(`/api/projects/${bookId}`, {
    multipart: { speaker_profile_name: voice ?? '__USE_DEFAULT__' },
  });
  expect(res.ok(), await res.text()).toBe(true);
  expect(await storedProjectVoice(request, bookId)).toBe(voice);
}

/** Sets or clears a chapter voice override through the API (setup only). */
export async function setChapterVoice(request: APIRequestContext, chapterId: string, voice: string | null) {
  const res = await request.put(`/api/chapters/${chapterId}`, {
    multipart: { speaker_profile_name: voice ?? '__USE_DEFAULT__' },
  });
  expect(res.ok(), await res.text()).toBe(true);
}

/** The form fields of a multipart request, for asserting what the page sent. */
export function formFields(body: string | null): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const m of (body ?? '').matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)\r\n/g)) fields[m[1]] = m[2];
  return fields;
}

export const waitForPut = (page: Page, path: RegExp) =>
  page.waitForResponse((r) => r.request().method() === 'PUT' && path.test(new URL(r.url()).pathname));

/**
 * Waits until the server accepts a queue request for `voice`, then cancels it.
 * The enqueue check reads a short-lived engine registry cache that enabling an
 * engine does not clear, so it can report Mixed as disabled for a few seconds
 * after bootSeededBook enables it. Call with the orchestrator paused.
 */
export async function waitUntilQueueable(request: APIRequestContext, book: SeededBook, chapterId: string, voice: string) {
  await expect
    .poll(
      async () => {
        const res = await request.post('/api/processing_queue', {
          multipart: { project_id: book.id, chapter_id: chapterId, split_part: '0', speaker_profile: voice },
        });
        if (res.ok()) expect((await request.post(`/api/chapters/${chapterId}/cancel`)).ok()).toBe(true);
        return res.ok();
      },
      { timeout: 15_000, message: `${voice} never became queueable` },
    )
    .toBe(true);
}

/**
 * Waits for the startup overlay to clear. It covers the shell while /api/home
 * loads, and the page under it re-renders when that data lands, so a click made
 * before then can hit a control that is about to be replaced.
 */
export async function appReady(page: Page) {
  await expect(page.getByTestId('startup-skeleton')).toHaveCount(0);
}
