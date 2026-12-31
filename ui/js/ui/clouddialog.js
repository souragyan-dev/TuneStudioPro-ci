// Cloud & library dialog: client-side review link, session template library,
// two-person collaboration and project packets.

import { el, openDialog, toast, promptDialog } from '../controls.js';
import {
  createReviewLink, mergeReviewComments, listSessionLibrary, saveSessionTemplate,
  applySessionTemplate, deleteSessionTemplate, createCollabSession, exportCollabPacket, importCollabPacket,
} from '../cloud.js';
import { downloadBytes } from '../audio/wav.js';

export function openCloudDialog({ store }) {
  const body = el('div');
  let collab = null;
  let busy = false;

  const render = () => {
    body.replaceChildren();
    const library = listSessionLibrary();

    const commentInput = el('input', {
      type: 'file', accept: '.json,application/json', style: { display: 'none' },
      onchange: async () => {
        const file = commentInput.files[0];
        commentInput.value = '';
        if (!file) return;
        try {
          const comments = JSON.parse(await file.text());
          const count = mergeReviewComments(store, comments);
          toast(`${count} review comment${count === 1 ? '' : 's'} merged into the session journal`);
          render();
        } catch (error) {
          toast(`Could not read comments: ${error.message}`);
        }
      },
    });
    const packetInput = el('input', {
      type: 'file', accept: '.json,application/json', style: { display: 'none' },
      onchange: async () => {
        const file = packetInput.files[0];
        packetInput.value = '';
        if (!file) return;
        try {
          importCollabPacket(store, await file.text());
          toast('Collaboration packet applied');
          render();
        } catch (error) {
          toast(error.message);
        }
      },
    });

    body.append(
      // ── review link ───────────────────────────────────────────────────────
      el('div', { class: 'hint-text', style: { marginBottom: '6px' } },
        'Review link: renders the mix and writes a self-contained HTML page (player + time-coded comments) you can send to the client; '
        + 'their comments come back as JSON and land in the session journal.'),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '6px' } },
        el('button', {
          class: 'btn sm active',
          onclick: async () => {
            if (busy) return;
            busy = true;
            try {
              toast('Rendering review page…');
              await new Promise((r) => setTimeout(r, 20));
              const result = await createReviewLink(store);
              toast(`Review page ${result.filename} · ${result.seconds.toFixed(1)}s`);
            } catch (error) {
              toast(error.message);
            }
            busy = false;
          },
        }, 'Create review link (HTML)'),
        el('button', { class: 'btn sm', onclick: () => commentInput.click() }, 'Import review comments (JSON)'),
        commentInput,
      ),

      // ── session library ───────────────────────────────────────────────────
      el('div', { class: 'mini-label', style: { marginTop: '14px' } }, 'Session library (templates on this device)'),
      ...(library.length
        ? library.map((item) => el('div', { class: 'insp-row', style: { gap: '6px', flexWrap: 'wrap' } },
          el('span', { class: 'readout', style: { flex: '1' } }, `${item.name} · ${item.tracks} tracks · ${new Date(item.at).toLocaleDateString()}`),
          el('button', { class: 'btn sm', onclick: () => { if (applySessionTemplate(store, item.id)) toast(`Loaded ${item.name}`); } }, 'Apply'),
          el('button', { class: 'btn sm warn', onclick: () => { deleteSessionTemplate(item.id); render(); } }, 'Delete'),
        ))
        : [el('div', { class: 'hint-text' }, 'No saved sessions yet.')]),
      el('div', { class: 'insp-row', style: { marginTop: '4px' } },
        el('button', {
          class: 'btn sm',
          onclick: () => promptDialog('Save session to library', 'Template name', store.project.name, (name) => {
            const entry = saveSessionTemplate(store, name);
            if (entry) toast(`${entry.name} saved to the library`);
            render();
          }),
        }, 'Save current session to library'),
      ),

      // ── collaboration ─────────────────────────────────────────────────────
      el('div', { class: 'mini-label', style: { marginTop: '14px' } }, 'Collaboration'),
      el('div', { class: 'insp-row', style: { flexWrap: 'wrap', gap: '6px' } },
        el('button', {
          class: `btn sm${collab ? ' active' : ''}`,
          onclick: () => {
            if (collab) { collab.close(); collab = null; toast('Collaboration stopped'); }
            else {
              collab = createCollabSession(store);
              toast(collab.active ? 'Collaboration live — open the app in a second tab to co-edit' : 'BroadcastChannel not available here');
            }
            render();
          },
        }, collab ? 'Stop live collaboration' : 'Start live collaboration (2 tabs)'),
        el('button', {
          class: 'btn sm',
          onclick: () => downloadBytes(new TextEncoder().encode(exportCollabPacket(store)), `${(store.project.name || 'session').replace(/[^\w-]+/g, '_')}_collab.json`, 'application/json'),
        }, 'Export collab packet'),
        el('button', { class: 'btn sm', onclick: () => packetInput.click() }, 'Import collab packet'),
        packetInput,
      ),
      el('div', { class: 'hint-text', style: { marginTop: '6px' } },
        collab ? 'Live: edits mirror to other tabs of this app on this device; a remote partner can exchange packets.' : 'Live collaboration mirrors edits between tabs/windows on this device; exchange packets for a remote partner.'),
    );
  };

  const dlg = openDialog({
    title: 'Cloud & Library',
    body,
    footer: [el('button', { class: 'btn active', onclick: () => dlg.close() }, 'Close')],
    width: 'min(560px, 100%)',
  });
  render();
  const originalClose = dlg.close;
  dlg.close = () => { if (collab) { collab.close(); collab = null; } originalClose(); };
  return dlg;
}
