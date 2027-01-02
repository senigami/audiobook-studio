/**
 * Network mocks shared by the a11y specs that draw whole pages: the home payload,
 * engines, voices, the queue, and one book with one chapter. Long titles on purpose,
 * so a toolbar that cannot shrink shows up. Moved out of layout_overflow.spec.ts so
 * keyboard_walk.spec.ts draws the same pages (#610).
 */

import { type Page, type Route } from '@playwright/test';

export const PROJECT_ID = 'overflow-project-1';
export const CHAPTER_ID = 'overflow-chapter-1';
export const BOOK_TITLE = 'The Unexpectedly Long Chronicle of the Hollow Crown and the Lighthouse Keeper';
export const CHAPTER_TITLE = 'Chapter Twelve: In Which the Keeper Finally Climbs the Northern Stair';

export const fulfillJson = async (route: Route, payload: unknown) => {
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(payload) });
};

export const mockEmptyJobsWebSocket = async (page: Page) => {
  await page.routeWebSocket('**/ws', ws => {
    ws.onMessage(message => {
      const data = JSON.parse(typeof message === 'string' ? message : message.toString());
      if (data.type === 'jobs_snapshot_request') {
        ws.send(JSON.stringify({ type: 'jobs_snapshot', jobs: [] }));
      }
    });
  });
};

export const engine = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  engine_id: id, display_name: name, status: 'ready', verified: true, enabled: true, can_enable: true,
  version: '1.0.0', local: true, cloud: false, network: false, languages: ['en-US'],
  capabilities: [], resource: {}, author: 'Overflow', homepage: '', settings_schema: { properties: {} },
  current_settings: {}, ...over,
});

export const project = (id: string, name: string) => ({
  id, name, series: 'The Lighthouse Cycle', series_position: 2, author: 'A. Very Long Author Name',
  speaker_profile_name: null, cover_image_path: null, description: null, created_at: 0, updated_at: 0,
  chapter_count: 1, chapters_rendered_count: 0,
});

export const profile = (name: string, speakerId: string, engineId: string) => ({
  name, speaker_id: speakerId, variant_name: 'Default', engine: engineId, is_default: false, is_ready: true,
  has_latent: true, wav_count: 2, speed: 1, preview_url: null, samples: ['1.wav', '2.wav'],
  samples_detailed: [{ name: '1.wav', is_new: false }, { name: '2.wav', is_new: false }],
  is_rebuild_required: false, rebuild_reasons: [], reference_sample: null, voice_asset_id: null,
  test_text: '', settings: {},
});

// One home payload for every page: a book, a chapter, two engines (one off, so the
// voices banner shows), two voices and a TTS server row for the Engines pane.
export const mockShell = async (
  page: Page,
  { previewUrl = null, extraEngines = [] }: { previewUrl?: string | null; extraEngines?: Array<ReturnType<typeof engine>> } = {},
) => {
  await mockEmptyJobsWebSocket(page);
  const engines = [
    engine('xtts', 'XTTS (Local)'),
    engine('voxtral', 'Voxtral', { enabled: false, status: 'unverified', verified: false, can_enable: false, cloud: true, local: false }),
    engine('mixed', 'Mixed Synthesis', { enabled: false, behavior: { features: ['delegation_only'] } }),
    ...extraEngines,
  ];
  await page.route('**/api/home', route => fulfillJson(route, {
    jobs: {}, settings: { safe_mode: true, default_engine: 'xtts' }, engines, paused: false,
    chapters: [{ id: CHAPTER_ID, project_id: PROJECT_ID, title: CHAPTER_TITLE }],
    narrator_ok: true,
    speaker_profiles: [{ ...profile('Aria', 'overflow-aria', 'xtts'), preview_url: previewUrl }, profile('Bram', 'overflow-bram', 'voxtral')],
    speakers: [], projects: [project(PROJECT_ID, BOOK_TITLE)], version: '2.0.0',
    render_stats: { audio_duration_seconds: 3600, word_count: 1234, char_count: 5678, since_timestamp: 0 },
    runtime_services: [{
      id: 'tts_server', label: 'TTS Server', kind: 'tts_server', url: 'http://127.0.0.1:7862', port: 7862,
      healthy: true, status: 'healthy', message: 'Loaded plugins responded successfully.', can_restart: true,
    }],
    system_info: { startup_ready: true, local_url: 'http://127.0.0.1:8123' },
  }));
  await page.route('**/api/engines', route => fulfillJson(route, engines));
  await page.route('**/api/engines/concurrency', route => fulfillJson(route, {
    global_cap: 2, global_safe_max: 4, memory_measurable: true, engines: [],
  }));
  const noUpdates = { status_version: 1, updates: [], checked_at: null, last_check_failed: false };
  await page.route('**/api/engines/updates', route => fulfillJson(route, noUpdates));
  await page.route('**/api/engines/*/usage*', route => fulfillJson(route, { engine_id: 'xtts', usage: null }));
  await page.route('**/api/engines/updates/check', route => fulfillJson(route, { ...noUpdates, downloaded: false }));
  await page.route('**/api/engines/registry', route => fulfillJson(route, [
    { id: 'tts_elevenlabs', name: 'ElevenLabs', summary: 'Cloud voices.', trust_level: 'official',
      repo_url: 'https://github.com/example/elevenlabs.git', tags: ['cloud'] },
  ]));
  await page.route('**/api/settings/tts-api', route => fulfillJson(route, { enabled: false, has_key: false }));
  await page.route('**/api/settings/tts-api/requests', route => fulfillJson(route, {
    version: 1,
    requests: [{ at: 1766500000, app: 'curl/8.4', client: '127.0.0.1', method: 'GET', path: '/api/v1/tts/engines', status: 401, result: 'wrong_key', duration_ms: 3 }],
  }));
  await page.route('**/api/speakers', route => fulfillJson(route, [
    { id: 'overflow-aria', name: 'Aria', default_profile_name: 'Aria' },
    { id: 'overflow-bram', name: 'Bram', default_profile_name: 'Bram' },
  ]));
  await page.route('**/api/voices/', route => fulfillJson(route, [
    { id: 'overflow-aria', name: 'Aria', is_untagged: false, description: 'A calm narrator.', languages: ['en-US'],
      attributes: { class: 'human', gender: 'feminine', age: 'adult', style: ['warm'] }, tags: ['calm'] },
  ]));
  await page.route('**/api/voices/usage', route => fulfillJson(route, { version: 1, profiles: { Aria: [PROJECT_ID] } }));
  await page.route('**/api/projects', route => fulfillJson(route, [
    project(PROJECT_ID, BOOK_TITLE),
    project('overflow-project-2', 'A Second Book With an Equally Generous Title for the Library Grid'),
  ]));
  await page.route('**/api/templates', route => fulfillJson(route, { version: 1, templates: [] }));
  await page.route('**/api/system/insights', route => fulfillJson(route, {
    insights_version: 1, sample_window_days: 180,
    library: { books: 1, chapters: 1, chapters_rendered: 1, words_rendered: 1234, audio_seconds: 3600 },
    render_speed: [{ engine: 'xtts', renders: 3, audio_seconds: 3600, render_seconds: 1800, speed_ratio: 2, chars_per_second: 30 }],
    voices: [{ voice: 'Aria', renders: 3, words: 1234, audio_seconds: 3600 }],
  }));
  await page.route('**/api/system/resources', route => fulfillJson(route, {
    cpu_pct: 42, ram_used_gb: 12.5, ram_total_gb: 32, ram_available_gb: 19.5, vram_used_gb: 6.2, vram_total_gb: 24,
  }));
  // A notice code so the Engines page shows its hardware notice too.
  await page.route('**/api/system/hardware', route => fulfillJson(route, {
    system: 'Linux', machine: 'x86_64', has_nvidia_gpu: false, notice: 'no_gpu',
  }));
  await page.route('**/api/speaker-profiles/*/versions', route => fulfillJson(route, {
    versions: [
      { id: 'v2', created_at: 1766500000, backfilled: false, engine_id: 'xtts', model: 'xtts_v2', test_text: '',
        sample_count: 2, has_artifact: true, is_active: true, artifact_url: null },
      { id: 'v1', created_at: 1766400000, backfilled: true, engine_id: 'xtts', model: 'xtts_v2', test_text: '',
        sample_count: 1, has_artifact: true, is_active: false, artifact_url: null },
    ],
    active_version_id: 'v2',
  }));
  await page.route('**/api/processing_queue/interrupted', route => fulfillJson(route, { jobs: [] }));
  await page.route('**/api/processing_queue', route => fulfillJson(route, [
    { id: 'overflow-queue-1', project_id: PROJECT_ID, chapter_id: CHAPTER_ID, chapter_title: CHAPTER_TITLE,
      split_part: 0, status: 'queued', engine: 'xtts', created_at: Date.now() / 1000 },
  ]));
};

// Book and chapter data for the book page and the chapter editor (shapes from axe.spec.ts).
export const mockBook = async (page: Page) => {
  await page.route(url => url.pathname === `/api/chapters/${CHAPTER_ID}`, route => fulfillJson(route, {
    id: CHAPTER_ID, project_id: PROJECT_ID, title: CHAPTER_TITLE,
    text_content: 'This is some text for s1. This is some text for s2. This is some text for s3.',
  }));
  await page.route(`**/api/chapters/${CHAPTER_ID}/segments`, route => fulfillJson(route, {
    segments: ['s1', 's2', 's3'].map((id, i) => ({
      id, chapter_id: CHAPTER_ID, segment_order: i, text_content: `Paragraph segment ${i + 1}.`, character_id: null,
      speaker_profile_name: null, audio_file_path: null, audio_status: 'unprocessed', audio_generated_at: null,
    })),
  }));
  await page.route(`**/api/chapters/${CHAPTER_ID}/notes`, route => fulfillJson(route, { version: 1, notes: [] }));
  await page.route(`**/api/chapters/${CHAPTER_ID}/casting-suggestions`, route => fulfillJson(route, { version: 1, characters: [], lines: [] }));
  await page.route(`**/api/chapters/${CHAPTER_ID}/script-view`, route => fulfillJson(route, {
    chapter_id: CHAPTER_ID, base_revision_id: 'rev1',
    paragraphs: [{ id: 'p1', span_ids: ['s1', 's2'] }, { id: 'p2', span_ids: ['s3'] }],
    spans: ['s1', 's2', 's3'].map((id, i) => ({
      id, order_index: i, text: `Paragraph segment ${i + 1}.`, status: 'idle', char_count: 20, sanitized_char_count: 20,
    })),
    render_batches: [
      { id: 'b1', span_ids: ['s1', 's2'], status: 'idle', estimated_work_weight: 40 },
      { id: 'b2', span_ids: ['s3'], status: 'idle', estimated_work_weight: 20 },
    ],
    audio_groups: [],
  }));
  await page.route(new RegExp(`/api/projects/${PROJECT_ID}/characters(\\?.*)?$`), route => fulfillJson(route, []));
  await page.route(`**/api/projects/${PROJECT_ID}/chapters/${CHAPTER_ID}/render_groups`, route => fulfillJson(route, []));
  await page.route(`**/api/projects/${PROJECT_ID}/audiobooks`, route => fulfillJson(route, []));
  await page.route(`**/api/projects/${PROJECT_ID}`, route => fulfillJson(route, project(PROJECT_ID, BOOK_TITLE)));
  await page.route(`**/api/projects/${PROJECT_ID}/chapters`, route => fulfillJson(route, [
    { id: CHAPTER_ID, project_id: PROJECT_ID, title: CHAPTER_TITLE },
  ]));
};
