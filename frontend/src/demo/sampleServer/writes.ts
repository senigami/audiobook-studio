/** The writes the demo can carry out. Anything not listed here is refused. */

import {
  chapterIdOfLine, chapterOf, charactersOf, newId, patchChapter, patchLine, type Store,
} from './store';
import { addAudiobook, isActive, queueChanged, queueRows, type Renderer } from './renders';
import { setChapterText } from './chapterText';

export interface WriteContext {
  store: Store;
  emit: (frame: unknown) => void;
  renderer: Renderer;
  params: string[];
  body: Record<string, any>;
}

export interface Reply { status: number; body: unknown }

/** Null when the request is not one this write carries out, so it is refused. */
type Handler = (context: WriteContext) => Reply | null;

const ok = (body: unknown = { status: 'ok' }): Reply => ({ status: 200, body });
const missing: Reply = { status: 404, body: { status: 'error', message: 'Not in the sample library' } };

const addToQueue: Handler = ({ store, emit, renderer, body }) => {
  const chapter = chapterOf(store, body.chapter_id);
  if (!chapter) return missing;
  const running = queueRows(store).find(row => row.chapter_id === chapter.id && isActive(row));
  if (running) return ok({ status: 'ok', queue_id: running.id });
  const project = store.answers[`/api/projects/${chapter.project_id}`];
  const id = newId(store, 'job');
  const row = {
    id, project_id: chapter.project_id, chapter_id: chapter.id, project_name: project?.name,
    chapter_title: chapter.title, char_count: chapter.char_count, kind: 'synthesis', engine: 'xtts',
    predicted_audio_length: chapter.predicted_audio_length, status: 'queued', progress: 0, split_part: 0,
    created_at: Date.now() / 1000, started_at: null, completed_at: null, error: null,
    custom_title: null, force_rerender: false, chapter_audio_status: 'processing',
  };
  // Waiting jobs come first, oldest at the top, as the server lists them.
  queueRows(store).splice(queueRows(store).filter(isActive).length, 0, row);
  patchChapter(store, chapter.id, { audio_status: 'processing', done_segments_count: 0 });
  emit(queueChanged());
  renderer.publish(row);
  renderer.start();
  return ok({ status: 'ok', queue_id: id });
};

const setPaused = (paused: boolean): Handler => ({ store, emit, renderer }) => {
  store.paused = paused;
  if (paused) renderer.stop();
  emit({
    type: 'studio_event', version: 1, topic: 'queue.items', eventKind: 'queue_paused', ids: {},
    payload: { paused },
  });
  renderer.start();
  return ok();
};

const cancelRows = (context: WriteContext, rows: any[]): Reply => {
  rows.filter(isActive).forEach(row => context.renderer.finish(row, 'cancelled'));
  context.renderer.start();
  return ok({ status: 'ok', cancelled_count: rows.length });
};

const removeFromQueue: Handler = context => {
  const rows = queueRows(context.store);
  const index = rows.findIndex(row => row.id === context.params[0]);
  if (index < 0) return missing;
  cancelRows(context, [rows[index]]);
  rows.splice(index, 1);
  context.emit(queueChanged());
  return ok();
};

const reorder: Handler = ({ store, emit, body }) => {
  const ids: string[] = body.queue_ids ?? [];
  const rows = queueRows(store);
  // Only the named rows swap places; everything else keeps its slot.
  const moved = ids.map(id => rows.find(row => row.id === id)).filter(Boolean);
  let next = 0;
  rows.forEach((row, index) => { if (ids.includes(row.id)) rows[index] = moved[next++]; });
  emit(queueChanged());
  return ok();
};

const saveAssignments: Handler = ({ store, params, body }) => {
  const [chapterId] = params;
  const view = store.answers[`/api/chapters/${chapterId}/script-view`];
  if (!view) return missing;
  for (const { span_ids, ...fields } of body.assignments ?? []) {
    for (const id of span_ids) patchLine(store, chapterId, id, { ...fields, audio_status: 'unprocessed' });
  }
  patchChapter(store, chapterId, { audio_status: 'unprocessed' });
  return ok(view);
};

const updateLines = ({ store }: WriteContext, ids: string[], fields: Record<string, any>): Reply => {
  for (const id of ids) {
    const chapterId = chapterIdOfLine(store, id);
    if (!chapterId) return missing;
    patchLine(store, chapterId, id, fields);
  }
  return ok();
};

const renderLines: Handler = ({ store, emit, renderer, body }) => {
  const ids = String(body.segment_ids ?? '').split(',').filter(Boolean);
  const chapterId = ids[0] && chapterIdOfLine(store, ids[0]);
  if (!chapterId) return missing;
  const chapter = chapterOf(store, chapterId);
  const id = newId(store, 'job');
  const row = {
    id, project_id: chapter.project_id, chapter_id: chapterId, chapter_title: chapter.title,
    kind: 'synthesis', status: 'queued', progress: 0, created_at: Date.now() / 1000, segment_ids: ids,
  };
  queueRows(store).splice(queueRows(store).filter(isActive).length, 0, row);
  emit(queueChanged());
  renderer.publish(row);
  renderer.start();
  return ok({ status: 'ok', job_id: id });
};

/** Write's text save, checked against the revision it started from as the real server does. */
const saveChapterText: Handler = ({ store, params, body }) => {
  if (typeof body.text_content !== 'string') return null;
  const chapter = chapterOf(store, params[0]);
  if (!chapter) return missing;
  if (body.base_revision && chapter.text_revision && body.base_revision !== chapter.text_revision) {
    return {
      status: 409,
      body: { status: 'conflict', message: "This chapter's text changed since you started editing.", current_revision: chapter.text_revision },
    };
  }
  setChapterText(store, chapter.id, body.text_content);
  return ok({ status: 'ok', chapter: chapterOf(store, chapter.id), lost_assignments_count: 0 });
};

const addCharacter: Handler = ({ store, params, body }) => {
  const id = newId(store, 'char');
  charactersOf(store, params[0]).push({
    id, project_id: params[0], name: body.name, speaker_profile_name: body.speaker_profile_name || null,
    default_emotion: 'Neutral', color: body.color || '#8b5cf6', chapter_id: null,
  });
  return ok({ status: 'ok', character_id: id });
};

const updateCharacter: Handler = ({ store, params, body }) => {
  for (const route of Object.keys(store.answers).filter(key => key.endsWith('/characters'))) {
    const character = store.answers[route].characters.find((item: any) => item.id === params[0]);
    if (character) {
      Object.assign(character, body);
      return ok();
    }
  }
  return missing;
};

const addLexicon: Handler = ({ store, params, body }) => {
  const entry = { id: newId(store, 'lex'), project_id: params[0], word: body.word, replacement: body.replacement };
  const answer = store.answers[`/api/projects/${params[0]}/lexicon`];
  answer.entries.push(entry);
  return ok(entry);
};

/** A question asked with POST; it changes nothing. */
const analyzeText: Handler = ({ body }) => {
  const text = String(body.text_content ?? '');
  return ok({
    status: 'ok', char_count: text.length, word_count: text.split(/\s+/).filter(Boolean).length,
    sent_count: text.split(/[.!?]+/).filter(Boolean).length, predicted_seconds: Math.ceil(text.length / 15),
  });
};

const addProject: Handler = ({ store, body }) => {
  const id = newId(store, 'book');
  const now = Date.now() / 1000;
  const project = {
    id, name: body.name, author: body.author ?? null, series: body.series ?? null, series_position: null,
    description: null, cover_image_path: null, speaker_profile_name: null, status: 'draft',
    chapter_count: 0, chapters_rendered_count: 0, created_at: now, updated_at: now,
  };
  store.answers['/api/projects'].unshift(project);
  store.answers[`/api/projects/${id}`] = project;
  for (const tail of ['chapters', 'audiobooks', 'backups']) store.answers[`/api/projects/${id}/${tail}`] = [];
  store.answers[`/api/projects/${id}/characters`] = { status: 'ok', characters: [] };
  store.answers[`/api/projects/${id}/lexicon`] = { status: 'ok', entries: [] };
  store.answers[`/api/projects/${id}/characters/rollup`] = {
    status: 'ok', characters: [], narrator: { line_count: 0, overridden_line_count: 0, voice_source: 'default', word_count: 0 },
  };
  return ok({ status: 'ok', project_id: id });
};

const addChapter: Handler = ({ store, params, body }) => {
  const [projectId] = params;
  const list = store.answers[`/api/projects/${projectId}/chapters`];
  if (!list) return missing;
  const id = newId(store, 'ch');
  const text = String(body.file ?? body.text_content ?? '');
  const words = text.split(/\s+/).filter(Boolean).length;
  const chapter = {
    id, project_id: projectId, title: body.title, text_content: text, sort_order: list.length,
    audio_status: 'unprocessed', audio_file_path: null, audio_generated_at: null, audio_length_seconds: null,
    char_count: text.length, word_count: words, predicted_audio_length: Math.ceil(text.length / 15),
    speaker_profile_name: null, has_wav: false, has_mp3: false, has_m4a: false,
    done_segments_count: 0, total_segments_count: 0, render_epoch: 0, text_last_modified: Date.now() / 1000,
  };
  list.push(chapter);
  store.answers[`/api/chapters/${id}`] = { ...chapter };
  store.answers[`/api/chapters/${id}/segments`] = { segments: [] };
  store.answers[`/api/chapters/${id}/script-view`] = {
    chapter_id: id, base_revision_id: null, paragraphs: [], spans: [], render_batches: [], audio_groups: [],
  };
  const project = store.answers[`/api/projects/${projectId}`];
  if (project) project.chapter_count = list.length;
  return ok({ status: 'ok', chapter });
};

/** Installing a cloud engine from the official list, as two steps like the real one. */
const previewEngine: Handler = ({ store, body }) => {
  const listed = store.answers['/api/engines/registry'].find((item: any) => item.repo_url === body.git_url);
  if (!listed) return missing;
  return ok({
    ok: true, staging_token: listed.id, engine_id: listed.id.replace(/^tts_/, ''), display_name: listed.name,
    version: listed.version, requirements: [], official: true,
  });
};

const KEY_SCHEMA = {
  type: 'object',
  description: 'ElevenLabs needs your API key before it can speak.',
  properties: {
    elevenlabs_api_key: { type: 'string', title: 'ElevenLabs API Key', format: 'password', secret: true, default: '' },
  },
};

const saveEngineSettings: Handler = ({ store, params, body }) => {
  for (const engines of [store.answers['/api/engines'], store.answers['/api/home'].engines]) {
    const engine = engines.find((item: any) => item.engine_id === params[0]);
    if (!engine) return missing;
    if (body.elevenlabs_api_key) {
      Object.assign(engine, { status: 'ready', verified: true, enabled: true, can_enable: true, setup_message: null });
    }
    if (body.model && engine.cue_support) Object.assign(engine.cue_support, { status: 'acts', current: body.model });
  }
  return ok();
};

const confirmEngine: Handler = ({ store, params }) => {
  const listed = store.answers['/api/engines/registry'].find((item: any) => item.id === params[0]);
  if (!listed) return missing;
  const engineId = listed.id.replace(/^tts_/, '');
  for (const engines of [store.answers['/api/engines'], store.answers['/api/home'].engines]) {
    if (engines.some((item: any) => item.engine_id === engineId)) continue;
    const like = engines.find((item: any) => item.engine_id === 'xtts');
    engines.push({
      ...structuredClone(like), engine_id: engineId, display_name: listed.name, version: listed.version,
      local: false, cloud: true, network: true, built_in: false, current_settings: { elevenlabs_api_key: '' },
      // Not the engine this entry was copied from: its own maker and none of that one's local needs.
      author: 'ElevenLabs', homepage: listed.homepage ?? null, logo_url: null, resource: null,
      capabilities: ['synthesis', 'preview'], test_sample: null,
      // As the real engine arrives: off until it has its key.
      status: 'needs_setup', verified: false, enabled: false, can_enable: false,
      setup_message: 'Add your ElevenLabs API key.', settings_schema: KEY_SCHEMA,
      behavior: { features: ['stock_voices'] },
      cue_support: {
        status: 'needs_setting', setting: 'model', current: 'eleven_multilingual_v2', current_label: 'Multilingual v2',
        recommended: 'eleven_v4', recommended_label: 'Eleven v4',
      },
    });
  }
  return ok({ ok: true, engine_id: engineId });
};

const addVoice: Handler = ({ store, body }) => {
  const id = newId(store, 'spk');
  const name = String(body.name);
  const now = Date.now() / 1000;
  store.answers['/api/speakers'].push({ id, name, default_profile_name: name, created_at: now, updated_at: now });
  store.answers['/api/voices/'].push({
    id, name, attributes: {}, default_variant: 'Default', description: '', image: null, languages: ['en-US'],
    tags: [], untagged: true, version: 2,
  });
  const like = store.answers['/api/speaker-profiles'][0];
  store.answers['/api/speaker-profiles'].push({
    ...structuredClone(like), name, speaker_id: id, engine: 'xtts', preview_url: null, samples: [],
    samples_detailed: [], sample_count: 0, wav_count: 0, is_default: false, asset_base_url: '/out/voices/Default',
    settings: { ...like.settings, speaker_id: id },
  });
  store.answers[`/api/speaker-profiles/${name}/versions`] = { versions: [] };
  return ok({ status: 'ok', id, speaker_id: id, profile_name: name });
};

const profileOf = (store: Store, name: string): any =>
  store.answers['/api/speaker-profiles'].find((item: any) => item.name === name);

const changeProfile = (change: (profile: any, body: Record<string, any>) => void): Handler =>
  ({ store, params, body }) => {
    const profile = profileOf(store, params[0]);
    if (!profile) return missing;
    change(profile, body);
    return ok();
  };

const testVoice: Handler = ({ store, emit, renderer, params }) => {
  const profile = profileOf(store, params[0]);
  if (!profile) return missing;
  const id = newId(store, 'job');
  queueRows(store).unshift({
    id, project_id: null, chapter_id: null, chapter_title: `Sample: ${profile.name}`, kind: 'voice_test',
    status: 'queued', progress: 0, created_at: Date.now() / 1000, voice: profile.name,
  });
  emit(queueChanged());
  renderer.start();
  return ok({ status: 'ok', job_id: id });
};

const saveMetadata: Handler = ({ store, params, body }) => {
  const voice = store.answers['/api/voices/'].find((item: any) => item.id === params[0]);
  if (!voice) return missing;
  Object.assign(voice, body, { untagged: false });
  return ok(voice);
};

const updateProject: Handler = ({ store, params, body }) => {
  const project = store.answers[`/api/projects/${params[0]}`];
  if (!project) return missing;
  Object.assign(project, body);
  Object.assign(store.answers['/api/projects'].find((item: any) => item.id === params[0]) ?? {}, body);
  return ok({ status: 'ok', project_id: project.id });
};

const assemble: Handler = ({ store, emit, renderer, params }) => {
  const project = store.answers[`/api/projects/${params[0]}`];
  if (!project) return missing;
  const id = newId(store, 'job');
  queueRows(store).unshift({
    id, project_id: project.id, chapter_id: null, project_name: project.name, chapter_title: project.name,
    kind: 'assembly', status: 'queued', progress: 0, created_at: Date.now() / 1000,
  });
  // The page reads the list once, as soon as this is answered, so the file is there already.
  addAudiobook(store, queueRows(store)[0]);
  emit(queueChanged());
  renderer.start();
  return ok({ status: 'ok', job_id: id });
};

/** The demo never looks for engine updates, so the Engines page shows no Updates group. */
export const NO_PLUGIN_UPDATES = { status_version: 1, updates: [], checked_at: null, last_check_failed: false };

export const WRITES: [method: string, route: RegExp, handler: Handler][] = [
  ['POST', /^\/api\/engines\/updates\/check$/, () => ok({ ...NO_PLUGIN_UPDATES, downloaded: false })],
  ['POST', /^\/api\/analyze_text$/, analyzeText],
  ['POST', /^\/api\/speakers$/, addVoice],
  ['POST', /^\/api\/speaker-profiles\/([^/]+)\/engine$/, changeProfile((profile, body) => { profile.engine = body.engine; })],
  ['POST', /^\/api\/speaker-profiles\/([^/]+)\/voice-asset-id$/, changeProfile(() => {})],
  ['POST', /^\/api\/speaker-profiles\/([^/]+)\/samples\/upload$/, changeProfile((profile, body) => {
    const name = body.files?.name ?? 'sample.wav';
    profile.samples = [...profile.samples, name];
    profile.samples_detailed = [...profile.samples_detailed, { name, is_new: true }];
    profile.sample_count = profile.samples.length;
    profile.wav_count = profile.samples.length;
  })],
  ['POST', /^\/api\/speaker-profiles\/([^/]+)\/(?:test|build)$/, testVoice],
  ['PATCH', /^\/api\/voices\/([^/]+)\/metadata$/, saveMetadata],
  ['PUT', /^\/api\/projects\/([^/]+)$/, updateProject],
  ['POST', /^\/api\/projects\/([^/]+)\/assemble$/, assemble],
  ['POST', /^\/api\/projects$/, addProject],
  ['POST', /^\/api\/projects\/([^/]+)\/chapters$/, addChapter],
  ['POST', /^\/api\/engines\/preview_github$/, previewEngine],
  ['POST', /^\/api\/engines\/confirm\/([^/]+)$/, confirmEngine],
  ['PUT', /^\/api\/engines\/([^/]+)\/settings$/, saveEngineSettings],
  ['POST', /^\/api\/processing_queue$/, addToQueue],
  ['PUT', /^\/api\/processing_queue\/reorder$/, reorder],
  ['DELETE', /^\/api\/processing_queue\/([^/]+)$/, removeFromQueue],
  ['POST', /^\/api\/generation\/pause$/, setPaused(true)],
  ['POST', /^\/api\/generation\/resume$/, setPaused(false)],
  ['PUT', /^\/api\/chapters\/([^/]+)$/, saveChapterText],
  ['POST', /^\/api\/chapters\/([^/]+)\/cancel$/, context =>
    cancelRows(context, queueRows(context.store).filter(row => row.chapter_id === context.params[0]))],
  ['PUT', /^\/api\/chapters\/([^/]+)\/script-view\/assignments$/, saveAssignments],
  ['POST', /^\/api\/segments\/bulk-update$/, context =>
    updateLines(context, context.body.segment_ids ?? [], context.body.updates ?? {})],
  ['PUT', /^\/api\/segments\/([^/]+)$/, context => updateLines(context, [context.params[0]], context.body)],
  ['POST', /^\/api\/segments\/generate$/, renderLines],
  ['POST', /^\/api\/projects\/([^/]+)\/characters$/, addCharacter],
  ['PUT', /^\/api\/characters\/([^/]+)$/, updateCharacter],
  ['POST', /^\/api\/projects\/([^/]+)\/lexicon$/, addLexicon],
];
