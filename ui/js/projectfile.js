// Project bundle (.tune.zip = project.json + media/<id>.wav), autosave and recovery.

import { createZip, readZip, downloadBytes, encodeWav } from './audio/wav.js';
import { mediaRegistry, registerEntry, idbPut, idbGet } from './media.js';

const AUTOSAVE_KEY = 'tune.autosave.v1';

export async function buildProjectBundle(store) {
  const project = store.project;
  const encoder = new TextEncoder();
  const files = [{ name: 'project.json', data: encoder.encode(JSON.stringify(project, null, 2)) }];

  for (const media of project.media || []) {
    const entry = mediaRegistry.get(media.id);
    if (!entry || entry.kind === 'builtin') continue; // built-ins regenerate from code
    files.push({ name: `media/${media.id}.wav`, data: encodeWav(entry.channels, entry.sampleRate, 32) });
  }

  const safeName = (project.name || 'project').replace(/[^\w\u0600-\u06FF-]+/g, '_');
  return { name: `${safeName}.tune.zip`, bytes: createZip(files) };
}

export async function saveProjectBundle(store) {
  const bundle = await buildProjectBundle(store);
  downloadBytes(bundle.bytes, bundle.name, 'application/zip');
  store.dirty = false;
  return bundle.name;
}

export async function openProjectBundle(arrayBuffer, ensureBuiltin, importAudioFile) {
  const files = readZip(new Uint8Array(arrayBuffer));
  const jsonBytes = files['project.json'];
  if (!jsonBytes) throw new Error('Not a Tune Studio Pro project bundle: project.json is missing.');
  const project = JSON.parse(new TextDecoder().decode(jsonBytes));
  if (!project || !Array.isArray(project.tracks)) throw new Error('project.json is damaged.');

  const decoder = new TextDecoder();
  const importCtx = new OfflineAudioContext(2, 1, project.sampleRate || 48000);

  for (const media of project.media || []) {
    if (media.kind === 'builtin' && media.builtinId) {
      await ensureBuiltin(media.builtinId, project.sampleRate || 48000);
      continue;
    }
    const bytes = files[`media/${media.id}.wav`];
    if (!bytes) continue;
    if (mediaRegistry.has(media.id)) continue;
    try {
      const data = await importCtx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
      const channels = [];
      for (let c = 0; c < Math.min(2, data.numberOfChannels); c++) channels.push(data.getChannelData(c).slice());
      registerEntry(media.id, media.name || media.id, channels, data.sampleRate, media.kind || 'file', media.category || 'Imported');
    } catch (error) {
      console.warn('Could not restore media', media.id, error);
    }
  }
  return project;
}

export async function writeAutosave(store) {
  try {
    const project = store.project;
    const mediaMeta = [];
    for (const media of project.media || []) {
      const entry = mediaRegistry.get(media.id);
      if (!entry) continue;
      mediaMeta.push({ id: media.id, name: media.name, kind: media.kind, builtinId: media.builtinId, category: media.category });
      if (entry.kind !== 'builtin') {
        await idbPut(`media:${media.id}`, {
          channels: entry.channels, sampleRate: entry.sampleRate, name: entry.name, kind: entry.kind, category: entry.category,
        });
      }
    }
    localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ savedAt: Date.now(), project: { ...project, media: mediaMeta } }));
  } catch (error) {
    console.warn('autosave failed', error);
  }
}

export async function readAutosave() {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || !data.project) return null;
    return data;
  } catch (error) {
    return null;
  }
}

export async function restoreAutosaveMedia(project) {
  for (const media of project.media || []) {
    if (media.kind === 'builtin' && media.builtinId) continue;
    if (mediaRegistry.has(media.id)) continue;
    const stored = await idbGet(`media:${media.id}`);
    if (stored && stored.channels) {
      registerEntry(media.id, stored.name || media.name, stored.channels, stored.sampleRate, stored.kind || 'file', stored.category || 'Samples');
    }
  }
}

export function clearAutosave() {
  try { localStorage.removeItem(AUTOSAVE_KEY); } catch (error) { /* ignore */ }
}
