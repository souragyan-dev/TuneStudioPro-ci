// Cloud studio helpers (client-side): shareable review page with time-coded
// comments, the session template library and live two-person collaboration
// over BroadcastChannel (same browser / same device) or project packets.

import { renderMix } from './audio/export.js';
import { encodeWav } from './audio/wav.js';
import { createProject } from './store.js';
import * as actions from './actions.js';

const LIBRARY_KEY = 'tune.sessionLibrary.v1';
const REVIEW_PREFIX = 'tune.review.';

// ── review page ───────────────────────────────────────────────────────────
function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(text) {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function escapeHtml(text) {
  return String(text || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * Builds a self-contained review page: the mix embedded as an audio element,
 * a comment list bound to timecode and a form that stores comments locally and
 * lets the reviewer download them as JSON to merge into the session journal.
 */
export function buildReviewHtml({ projectName, audioBase64, mime = 'audio/wav', durationSeconds = 0, linkId = 'review', comments = [] }) {
  const initial = JSON.stringify(comments).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(projectName)} — Review</title>
<style>
  body { margin: 0; font-family: system-ui, sans-serif; background: #0f1115; color: #ece5d8; }
  header { padding: 16px 20px; border-bottom: 1px solid #262b33; }
  h1 { margin: 0 0 4px; font-size: 18px; }
  .meta { color: #9a907c; font-size: 12px; }
  main { padding: 18px 20px; max-width: 760px; margin: 0 auto; }
  audio { width: 100%; margin: 12px 0; }
  .comment { display: flex; gap: 10px; padding: 8px 0; border-bottom: 1px solid #1d222a; }
  .tc { color: #e3a455; font-variant-numeric: tabular-nums; cursor: pointer; }
  .row { display: flex; gap: 8px; margin-top: 12px; }
  input, button, textarea { font: inherit; }
  input, textarea { flex: 1; padding: 7px 9px; border-radius: 6px; border: 1px solid #2e343d; background: #171b21; color: #ece5d8; }
  button { padding: 7px 12px; border-radius: 6px; border: 1px solid #3a414c; background: #1f252e; color: #ece5d8; cursor: pointer; }
  button.primary { background: #d49a4a; border-color: #f6c27a; color: #1a1206; }
</style></head>
<body>
<header>
  <h1>${escapeHtml(projectName)}</h1>
  <div class="meta">Review link ${escapeHtml(linkId)} · ${Number(durationSeconds).toFixed(1)}s · click a timecode to jump</div>
</header>
<main>
  <audio id="player" controls preload="metadata" src="data:${mime};base64,${audioBase64}"></audio>
  <div class="row">
    <input id="who" placeholder="Your name" value="">
    <input id="when" placeholder="Timecode (mm:ss)" style="max-width:120px" value="00:00">
  </div>
  <div class="row">
    <textarea id="text" rows="2" placeholder="Write a comment at the current position…"></textarea>
    <button id="usePos" title="Use the player position">⏱ Now</button>
    <button id="add" class="primary">Comment</button>
  </div>
  <h2 style="font-size:13px;color:#9a907c;margin:18px 0 6px">Comments</h2>
  <div id="list"></div>
  <div class="row">
    <button id="export">Download comments (JSON)</button>
  </div>
</main>
<script>
const KEY = ${JSON.stringify(REVIEW_PREFIX + linkId)};
const player = document.getElementById('player');
const list = document.getElementById('list');
let comments = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || ${initial}; } catch (e) { return ${initial}; } })();
function fmt(sec) { const m = Math.floor(sec / 60); const s = Math.floor(sec % 60); return String(m).padStart(2,'0') + ':' + String(s).padStart(2,'0'); }
function parseTc(text) { const parts = String(text).split(':').map(Number); return parts.length === 2 ? parts[0]*60 + parts[1] : (Number(text) || 0); }
function draw() {
  list.innerHTML = '';
  comments.slice().sort((a,b) => a.seconds - b.seconds).forEach((c) => {
    const row = document.createElement('div'); row.className = 'comment';
    const tc = document.createElement('span'); tc.className = 'tc'; tc.textContent = fmt(c.seconds);
    tc.onclick = () => { player.currentTime = c.seconds; player.play(); };
    const body = document.createElement('div');
    body.innerHTML = '<strong>' + (c.author || 'Reviewer') + '</strong> · ' + new Date(c.at).toLocaleString() + '<br>';
    body.append(document.createTextNode(c.text || ''));
    row.append(tc, body); list.append(row);
  });
}
function save() { try { localStorage.setItem(KEY, JSON.stringify(comments)); } catch (e) {} draw(); }
document.getElementById('usePos').onclick = () => { document.getElementById('when').value = fmt(player.currentTime || 0); };
document.getElementById('add').onclick = () => {
  const text = document.getElementById('text').value.trim(); if (!text) return;
  const seconds = parseTc(document.getElementById('when').value);
  comments.push({ author: document.getElementById('who').value.trim() || 'Reviewer', text, seconds, tc: fmt(seconds), at: Date.now() });
  document.getElementById('text').value = ''; save();
};
document.getElementById('export').onclick = () => {
  const blob = new Blob([JSON.stringify(comments, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = ${JSON.stringify(`${linkId}-comments.json`)}; a.click();
};
draw();
</script>
</body></html>`;
}

/** Renders the mix, builds the review page and (optionally) downloads it. */
export async function createReviewLink(store, { download = true, bitDepth = 16 } = {}) {
  const project = store.project;
  const mix = await renderMix(project, { report: false });
  if (!mix.channels[0].length) throw new Error('Nothing to render — the project is empty.');
  const wav = encodeWav(mix.channels, mix.sampleRate, bitDepth);
  const linkId = `${String(project.name || 'session').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${Date.now().toString(36)}`;
  const comments = (project.journal || []).filter((e) => e.review).map((e) => ({
    author: e.author || 'Tune', text: e.text, seconds: e.seconds || 0, tc: e.tc || '00:00', at: e.at || Date.now(),
  }));
  const html = buildReviewHtml({
    projectName: project.name, audioBase64: bytesToBase64(wav), mime: 'audio/wav',
    durationSeconds: mix.seconds, linkId, comments,
  });
  const filename = `${linkId}.html`;
  if (download) {
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
  }
  return { linkId, filename, html, seconds: mix.seconds, comments: comments.length };
}

/** Merges exported review comments into the session journal (with timecodes). */
export function mergeReviewComments(store, comments) {
  if (!Array.isArray(comments)) return 0;
  let added = 0;
  for (const comment of comments) {
    if (!comment || typeof comment.text !== 'string') continue;
    const tc = comment.tc || (() => {
      const s = Number(comment.seconds) || 0;
      return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    })();
    store.do('Review comment', (draft) => {
      draft.journal = [{
        id: `rev-${Date.now().toString(36)}-${added}`,
        at: comment.at || Date.now(),
        text: `[${tc}] ${comment.author || 'Reviewer'}: ${comment.text}`,
        review: true,
        seconds: comment.seconds || 0,
        tc,
        author: comment.author || 'Reviewer',
      }, ...(draft.journal || [])].slice(0, 300);
    });
    added += 1;
  }
  return added;
}

// ── session template library ──────────────────────────────────────────────
function readLibrary() {
  try {
    const raw = localStorage.getItem(LIBRARY_KEY);
    const data = raw ? JSON.parse(raw) : [];
    return Array.isArray(data) ? data : [];
  } catch (error) {
    return [];
  }
}

function writeLibrary(list) {
  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(list));
  } catch (error) { /* storage unavailable */ }
}

export function listSessionLibrary() {
  return readLibrary().map((item) => ({ id: item.id, name: item.name, at: item.at, tracks: item.project?.tracks?.length || 0 }));
}

/** Saves the current session as a reusable library template on this device. */
export function saveSessionTemplate(store, name) {
  const clean = String(name || '').trim().slice(0, 40);
  if (!clean) return null;
  const entry = {
    id: `tpl-${Date.now().toString(36)}`,
    name: clean,
    at: Date.now(),
    project: structuredClone(store.project),
  };
  const list = readLibrary().filter((item) => item.name !== clean);
  list.unshift(entry);
  writeLibrary(list.slice(0, 40));
  return entry;
}

export function applySessionTemplate(store, templateId) {
  const item = readLibrary().find((entry) => entry.id === templateId);
  if (!item) return false;
  const base = createProject(item.name);
  const project = { ...base, ...structuredClone(item.project), name: item.name };
  store.replaceProject(project, `Library: ${item.name}`);
  return true;
}

export function deleteSessionTemplate(templateId) {
  writeLibrary(readLibrary().filter((entry) => entry.id !== templateId));
}

// ── two-person collaboration ──────────────────────────────────────────────
/**
 * Live collaboration over BroadcastChannel: the same session can be worked on
 * from two browser tabs/windows on this device. Every local edit is mirrored
 * (debounced) and remote edits are applied to the project.
 */
export function createCollabSession(store, channelName = 'tune-collab') {
  if (typeof BroadcastChannel === 'undefined') {
    return { active: false, close() {}, broadcast() {} };
  }
  const channel = new BroadcastChannel(channelName);
  let applying = false;
  let timer = null;
  const send = () => {
    if (applying) return;
    try {
      channel.postMessage({
        type: 'project',
        sender: sessionId,
        at: Date.now(),
        project: JSON.parse(JSON.stringify(store.project)),
      });
    } catch (error) { /* channel closed */ }
  };
  channel.onmessage = (event) => {
    const message = event.data;
    if (!message || message.type !== 'project' || message.sender === sessionId) return;
    applying = true;
    try {
      store.replaceProject(message.project, 'Collaboration');
    } finally {
      applying = false;
    }
  };
  const off = store.on('project', () => {
    if (applying) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(send, 120);
  });
  return {
    active: true,
    broadcast: send,
    close() {
      if (timer) clearTimeout(timer);
      if (typeof off === 'function') off();
      channel.close();
    },
  };
}

const sessionId = `peer-${Math.random().toString(36).slice(2, 8)}`;

/** Sends the current project as a collaboration packet to another person. */
export function exportCollabPacket(store) {
  return JSON.stringify({ type: 'tune-collab', version: 1, at: Date.now(), project: store.project }, null, 2);
}

export function importCollabPacket(store, text) {
  const packet = JSON.parse(text);
  if (!packet || packet.type !== 'tune-collab' || !packet.project) throw new Error('Not a Tune collaboration packet');
  store.replaceProject(packet.project, 'Collaboration packet');
  return true;
}

export { actions as _actions };
