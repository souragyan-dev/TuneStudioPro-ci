// Browser panel: built-in library, project media, imported files and internal plugins.

import { el, toast } from '../controls.js';
import { BUILTINS, mediaRegistry, ensureBuiltin, importAudioFile } from '../media.js';
import { addInsert, addInstrumentTrack, addSamplerTrack, addPluginInsert, ensureMediaEntry } from '../actions.js';

const TABS = [
  ['instruments', 'Inst'],
  ['samples', 'Samples'],
  ['loops', 'Loops'],
  ['files', 'Files'],
  ['plugins', 'Plugins'],
];

function drawThumb(canvas, peaks) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const data = peaks[0];
  if (!data) return;
  const buckets = data.length / 2;
  ctx.fillStyle = '#e3a455';
  const mid = h / 2;
  for (let x = 0; x < w; x++) {
    const b = Math.floor((x / w) * buckets);
    const min = data[b * 2];
    const max = data[b * 2 + 1];
    const y1 = mid - max * mid * 0.95;
    const y2 = mid - min * mid * 0.95;
    ctx.fillRect(x, y1, 1, Math.max(1, y2 - y1));
  }
}

export function createBrowser({ store, engine, app }) {
  const root = document.getElementById('browser');
  let tab = 'samples';
  let query = '';
  let refreshToken = 0;
  let ghost = null;
  let drag = null;

  const head = el('div', { class: 'panel-head' },
    el('div', { class: 'panel-title' }, 'Browser'),
    el('button', { class: 'btn sm ghost', title: 'Close browser', onclick: () => app.togglePanel('browser') }, '✕'),
  );
  const tabsEl = el('div', { class: 'tabs' });
  const tabButtons = new Map();
  for (const [id, label] of TABS) {
    const btn = el('button', { class: 'tab', onclick: () => { tab = id; refresh(); } }, label);
    tabButtons.set(id, btn);
    tabsEl.append(btn);
  }

  const search = el('input', {
    class: 'input', type: 'search', placeholder: 'Search library…',
    oninput: (e) => { query = e.target.value.trim(); refresh(); },
  });
  const searchWrap = el('div', { class: 'search-wrap' }, search);
  const listEl = el('div', { class: 'list' });
  const footEl = el('div', { class: 'search-wrap', style: { borderTop: '1px solid var(--line-soft)' } });

  const fileInput = el('input', {
    type: 'file', accept: 'audio/*', multiple: true, style: { display: 'none' },
    onchange: async () => {
      const files = [...fileInput.files];
      fileInput.value = '';
      for (const file of files) {
        try {
          const entry = await importAudioFile(file, store.project.sampleRate);
          ensureMediaEntry(store, entry);
          toast(`Imported ${file.name}`);
        } catch (error) {
          toast(`Could not decode ${file.name}`);
        }
      }
      tab = 'files';
      refresh();
    },
  });

  root.append(head, tabsEl, searchWrap, listEl, footEl, fileInput);

  function itemMeta(entry) {
    const seconds = entry.seconds.toFixed(2);
    return `${entry.category || 'Audio'} · ${seconds}s · ${entry.sampleRate / 1000}k`;
  }

  function makeMediaItem(entry) {
    const thumb = el('canvas', { width: 108, height: 48 });
    drawThumb(thumb, entry.peaks);
    const playDot = el('button', {
      class: 'play-dot', title: 'Preview',
      onclick: (e) => { e.stopPropagation(); engine.previewSource(entry.id); },
    }, '▶');
    const node = el('div', { class: 'list-item', dataset: { mediaId: entry.id } },
      playDot,
      el('div', { class: 'item-main' },
        el('div', { class: 'item-name' }, entry.name),
        el('div', { class: 'item-meta' }, itemMeta(entry)),
      ),
      thumb,
    );
    node.addEventListener('pointerdown', (e) => startDrag(e, entry));
    return node;
  }

  function startDrag(event, entry) {
    if (event.target.closest('.play-dot')) return;
    const startX = event.clientX;
    const startY = event.clientY;
    drag = { entry, startX, startY, active: false, pointerId: event.pointerId };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveDrag(event) {
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.active && Math.hypot(dx, dy) > 8) {
      drag.active = true;
      ghost = el('div', {
        class: 'toast',
        style: { position: 'fixed', zIndex: 130, pointerEvents: 'none', background: 'rgba(227,164,85,0.94)', color: '#1a1206' },
      }, drag.entry.name);
      document.body.append(ghost);
    }
    if (drag.active && ghost) {
      ghost.style.left = `${event.clientX + 12}px`;
      ghost.style.top = `${event.clientY - 28}px`;
    }
  }

  function endDrag(event) {
    if (!drag) return;
    const wasActive = drag.active;
    const entry = drag.entry;
    drag = null;
    if (ghost) { ghost.remove(); ghost = null; }
    if (wasActive) {
      app.dropMediaOnTimeline(entry, event.clientX, event.clientY);
    }
  }

  listEl.addEventListener('pointermove', moveDrag);
  listEl.addEventListener('pointerup', endDrag);
  listEl.addEventListener('pointercancel', endDrag);

  async function refresh() {
    const token = ++refreshToken;
    for (const [id, btn] of tabButtons) btn.classList.toggle('active', id === tab);
    searchWrap.style.display = tab === 'plugins' ? 'none' : '';
    listEl.replaceChildren();
    const q = query.toLowerCase();
    const matches = (name) => !q || name.toLowerCase().includes(q);

    if (tab === 'plugins') {
      const tracks = store.project.tracks;
      const target = tracks.find((t) => t.id === store.selection.trackId) || tracks[0];
      listEl.append(el('div', { class: 'empty-note' }, target ? `Add to "${target.name}": tap a plugin here.` : 'Create a track first.'));
      const plugins = [
        { type: 'eq', name: 'Tune EQ', desc: '3-band EQ · low shelf, mid bell, high shelf' },
        { type: 'comp', name: 'Tune Comp', desc: 'Peak compressor · threshold / ratio / makeup' },
      ];
      for (const plugin of plugins) {
        const node = el('div', { class: 'list-item' },
          el('div', { class: 'play-dot' }, '＋'),
          el('div', { class: 'item-main' },
            el('div', { class: 'item-name' }, plugin.name),
            el('div', { class: 'item-meta' }, plugin.desc),
          ),
        );
        node.addEventListener('click', () => {
          if (!target) { toast('Add a track first'); return; }
          addInsert(store, target.id, plugin.type);
          toast(`${plugin.name} → ${target.name}`);
        });
        listEl.append(node);
      }

      const scanned = store.scannedPlugins || [];
      if (scanned.length) {
        listEl.append(el('div', { class: 'empty-note' }, 'Installed VST3 / AU plugins:'));
        for (const plugin of scanned) {
          const node = el('div', { class: 'list-item' },
            el('div', { class: 'play-dot' }, '＋'),
            el('div', { class: 'item-main' },
              el('div', { class: 'item-name' }, plugin.name),
              el('div', { class: 'item-meta' }, `${plugin.manufacturer || plugin.format} · ${plugin.format}`),
            ),
          );
          node.addEventListener('click', () => {
            if (!target) { toast('Add a track first'); return; }
            addPluginInsert(store, target.id, plugin);
            toast(`${plugin.name} → ${target.name}`);
          });
          listEl.append(node);
        }
      }
      listEl.append(el('div', { style: { padding: '10px 4px' } },
        el('button', { class: 'btn sm', style: { width: '100%' }, onclick: () => app.scanPlugins() }, 'Scan for plugins')));
      footEl.replaceChildren();
      return;
    }

    if (tab === 'instruments') {
      const defs = [
        { name: 'Tune Synth', meta: 'Analogue-style synth · saw/square/tri/sine + ADSR', add: () => addInstrumentTrack(store) },
        { name: 'Tune Sampler', meta: 'Pitched sampler · plays the selected clip source', add: async () => {
          const clipId = store.selection.clipIds[0];
          const found = clipId ? store.findClip(clipId) : null;
          const sourceId = found ? found.clip.source : 'builtin:pad';
          if (!mediaRegistry.get(sourceId)) await ensureBuiltin(sourceId, store.project.sampleRate);
          addSamplerTrack(store, sourceId);
        } },
      ];
      for (const def of defs) {
        if (!matches(def.name)) continue;
        const node = el('div', { class: 'list-item' },
          el('div', { class: 'play-dot' }, '＋'),
          el('div', { class: 'item-main' },
            el('div', { class: 'item-name' }, def.name),
            el('div', { class: 'item-meta' }, def.meta),
          ),
        );
        node.addEventListener('click', () => { def.add(); toast(`${def.name} track added`); });
        listEl.append(node);
      }
      footEl.replaceChildren(el('div', { class: 'empty-note' }, 'Instrument tracks are edited in the MIDI tab below the timeline.'));
      return;
    }

    footEl.replaceChildren(el('div', { style: { display: 'flex', gap: '6px' } },
      el('button', { class: 'btn sm', style: { flex: '1' }, onclick: () => fileInput.click() }, 'Import audio…'),
    ));

    if (tab === 'samples' || tab === 'loops') {
      const defs = BUILTINS.filter((b) => (tab === 'loops' ? b.category === 'Loops' : b.category !== 'Loops'));
      for (const def of defs) {
        if (!matches(def.name)) continue;
        let entry = mediaRegistry.get(def.id);
        if (!entry || entry.sampleRate !== store.project.sampleRate) {
          entry = await ensureBuiltin(def.id, store.project.sampleRate);
        }
        if (token !== refreshToken) return;
        if (entry) listEl.append(makeMediaItem(entry));
      }
      if (!listEl.childElementCount) listEl.append(el('div', { class: 'empty-note' }, 'Nothing matches that search.'));
    } else if (tab === 'files') {
      const mediaList = (store.project.media || []).filter((m) => matches(m.name));
      for (const media of mediaList) {
        const entry = mediaRegistry.get(media.id);
        if (!entry) continue;
        const node = makeMediaItem(entry);
        if (media.kind === 'builtin') node.querySelector('.item-meta').textContent += ' · built-in';
        listEl.append(node);
      }
      if (!listEl.childElementCount) {
        listEl.append(el('div', { class: 'empty-note' }, 'No files yet. Import audio files, or record a take — recorded takes and imported files appear here.'));
      }
    }
  }

  store.on('project', () => { if (tab === 'files' || tab === 'plugins') refresh(); });
  store.on('preview', (id) => {
    for (const node of listEl.querySelectorAll('.list-item')) {
      node.classList.toggle('playing', !!id && node.dataset.mediaId === id);
    }
  });

  refresh();
  return {
    refresh,
    showTab(id) {
      if (!TABS.some(([tid]) => tid === id)) return;
      tab = id;
      refresh();
      requestAnimationFrame(() => tabButtons.get(id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    },
    importAudio() { fileInput.click(); },
  };
}
