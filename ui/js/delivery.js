// Delivery bundle and client review file.

import { createZip, encodeWav } from './audio/wav.js';
import { renderMix, buildStems } from './audio/export.js';
import { buildProjectBundle } from './projectfile.js';
import { bytesToBase64 } from './host.js';

function safeName(text) {
  return (text || 'project').replace(/[^\w\u0600-\u06FF-]+/g, '_');
}

export function buildReviewHtml(project, mix, audioBase64) {
  const title = (project.name || 'Untitled').replace(/[<>&]/g, '');
  const duration = mix.seconds.toFixed(1);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Review · ${title}</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 24px; background: #0d0e10; color: #ece5d8; font: 15px/1.6 -apple-system, system-ui, sans-serif; }
  h1 { font-size: 18px; letter-spacing: .04em; font-weight: 600; margin: 0 0 4px; }
  p.sub { margin: 0 0 18px; color: #a49c8c; font-size: 12px; letter-spacing: .12em; text-transform: uppercase; }
  audio { width: 100%; }
  .row { display: flex; gap: 10px; margin: 16px 0; flex-wrap: wrap; }
  button { background: linear-gradient(180deg,#f6c27a,#e3a455); color: #1a1206; border: 0; border-radius: 6px; padding: 9px 14px; font-weight: 600; cursor: pointer; }
  button.ghost { background: #1d2025; color: #ece5d8; border: 1px solid #2b2f36; font-weight: 400; }
  ol { list-style: none; padding: 0; margin: 0; }
  li { display: flex; gap: 10px; align-items: flex-start; padding: 10px 0; border-bottom: 1px solid #202328; }
  .tc { font-family: ui-monospace, monospace; color: #f6c27a; flex: none; cursor: pointer; }
  textarea { flex: 1; min-height: 42px; background: #111316; color: #ece5d8; border: 1px solid #2b2f36; border-radius: 6px; padding: 8px; font: inherit; resize: vertical; }
  .meta { color: #6f6a5f; font-size: 12px; margin-top: 22px; }
</style></head>
<body>
<h1>${title}</h1>
<p class="sub">Review copy · rendered by Tune Studio Pro · ${duration}s</p>
<audio id="player" controls preload="auto" src="data:audio/wav;base64,${audioBase64}"></audio>
<div class="row">
  <button id="add">＋ Comment at current time</button>
  <button id="copy" class="ghost">Copy feedback</button>
</div>
<ol id="list"></ol>
<p class="meta">Play the mix, pause where you have a note, and tap "Comment at current time". When you are done, tap "Copy feedback" and send the text back.</p>
<script>
  var comments = [];
  var player = document.getElementById('player');
  var list = document.getElementById('list');
  function fmt(s) {
    s = Math.max(0, s || 0);
    var m = Math.floor(s / 60);
    var r = s - m * 60;
    return String(m).padStart(2, '0') + ':' + r.toFixed(1).padStart(4, '0');
  }
  function render() {
    list.innerHTML = '';
    comments.sort(function (a, b) { return a.t - b.t; });
    comments.forEach(function (c) {
      var li = document.createElement('li');
      var tc = document.createElement('span');
      tc.className = 'tc';
      tc.textContent = fmt(c.t);
      tc.onclick = function () { player.currentTime = c.t; player.play(); };
      var ta = document.createElement('textarea');
      ta.value = c.text;
      ta.oninput = function () { c.text = ta.value; };
      li.appendChild(tc);
      li.appendChild(ta);
      list.appendChild(li);
    });
  }
  document.getElementById('add').onclick = function () {
    comments.push({ t: player.currentTime || 0, text: '' });
    render();
    var boxes = list.querySelectorAll('textarea');
    if (boxes.length) boxes[boxes.length - 1].focus();
  };
  document.getElementById('copy').onclick = function () {
    var text = comments.map(function (c) { return fmt(c.t) + ' — ' + c.text.replace(/\\s+/g, ' ').trim(); }).join('\\n');
    if (!text) text = '(no comments)';
    navigator.clipboard.writeText(text).then(function () { alert('Feedback copied. Paste it into a message to the studio.'); }, function () { alert(text); });
  };
</script>
</body></html>`;
}

/** Builds the delivery ZIP (master, stems, report, review page, project bundle). */
export async function buildDeliveryBundle(store, options = {}) {
  const project = store.project;
  const includeStems = options.includeStems !== false;
  const includeReview = options.includeReview !== false;
  const includeProject = options.includeProject !== false;
  const name = safeName(project.name);

  const mix = await renderMix(project, {});
  const files = [{ name: `${name}_master_24bit.wav`, data: encodeWav(mix.channels, mix.sampleRate, 24) }];

  const report = [
    'Tune Studio Pro — delivery report',
    `Project: ${project.name}`,
    `Rendered: ${new Date().toISOString()}`,
    `Sample rate: ${project.sampleRate} Hz`,
    `Tempo: ${project.tempo.bpm} BPM`,
    `Duration: ${mix.seconds.toFixed(2)} s`,
    `Integrated loudness: ${Number.isFinite(mix.lufsI) ? `${mix.lufsI.toFixed(1)} LUFS` : 'n/a'}`,
    `True peak: ${Number.isFinite(mix.truePeakDb) ? `${mix.truePeakDb.toFixed(2)} dBTP` : 'n/a'}`,
    `Tracks: ${project.tracks.length}`,
    '',
  ];

  if (includeStems) {
    const stems = await buildStems(project, {});
    for (const stem of stems) {
      files.push({ name: `stems/${stem.name}.wav`, data: stem.bytes });
      report.push(`Stem: ${stem.name} (${stem.seconds.toFixed(1)} s)`);
    }
  }

  if (includeReview) {
    const reviewWav = encodeWav(mix.channels, mix.sampleRate, 16);
    const html = buildReviewHtml(project, mix, bytesToBase64(reviewWav));
    files.push({ name: `${name}_review.html`, data: new TextEncoder().encode(html) });
  }

  files.push({ name: 'loudness_report.txt', data: new TextEncoder().encode(report.join('\n')) });

  if (includeProject) {
    const bundle = await buildProjectBundle(store);
    files.push({ name: `project/${bundle.name}`, data: bundle.bytes });
  }

  return { filename: `${name}_delivery.zip`, bytes: createZip(files), seconds: mix.seconds, lufsI: mix.lufsI, truePeakDb: mix.truePeakDb };
}
