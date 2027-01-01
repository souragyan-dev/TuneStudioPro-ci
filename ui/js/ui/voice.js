// Voice command panel: microphone (browser Web Speech API when available) plus a
// text command palette (Ctrl/Cmd+K). The commands themselves are parsed on the
// device by ui/js/voice.js — no cloud service and no API key.

import { el, toast, openDialog } from '../controls.js';
import { runVoiceCommand, VOICE_HELP, customLexiconEntries, saveCustomLexicon } from '../voice.js';

export function createVoiceUI({ store, engine, app }) {
  const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  let recognition = null;
  let listening = false;
  let language = 'en-US';
  let history = [];

  const root = el('div', { class: 'voice-panel', hidden: true });
  const status = el('div', { class: 'voice-status' }, 'Tap the microphone or type a command');
  const transcript = el('div', { class: 'voice-transcript', hidden: true });
  const feedback = el('div', { class: 'voice-feedback', hidden: true });
  const helpList = el('div', { class: 'voice-help', hidden: true },
    ...VOICE_HELP.map((line) => el('div', {}, line)));
  const historyList = el('div', { class: 'voice-history' });

  const input = el('input', {
    class: 'input', type: 'text', placeholder: 'Type a command — e.g. "turn up the drums by 3 dB" or «صدای باس رو کم کن»',
    onkeydown: (event) => {
      if (event.key === 'Enter') { event.preventDefault(); submit(input.value); input.value = ''; }
      if (event.key === 'Escape') close();
    },
  });

  const micBtn = el('button', {
    class: 'btn active', title: 'Listen (voice)',
    onclick: () => toggleListening(),
  }, '🎤 Listen');

  const langSelect = el('select', {
    class: 'input', style: { width: 'auto' }, title: 'Recognition language',
    onchange: (event) => { language = event.target.value; },
  },
  el('option', { value: 'en-US' }, 'English'),
  el('option', { value: 'fa-IR' }, 'فارسی'),
  el('option', { value: 'ckb-IQ' }, 'کوردی · سۆرانی'),
  el('option', { value: 'haw-IR' }, 'هەورامی'),
  );

  const lexiconBtn = el('button', {
    class: 'btn sm', title: 'Your own words: Hawrami, local dialect, studio slang',
    onclick: () => openLexicon(),
  }, 'Lexicon…');

  const openLexicon = () => {
    const lines = customLexiconEntries().map((entry) => `${entry.phrase} = ${entry.command}`).join('\n');
    const area = el('textarea', {
      class: 'input', rows: '8', style: { height: '160px', padding: '8px', fontFamily: 'ui-monospace, monospace', fontSize: '12px' },
      placeholder: 'بەرز بکە = turn up\nکەم بکە = turn down\nژمارە = bar',
    });
    area.value = lines;
    const dialog = openDialog({
      title: 'Voice lexicon · your words',
      width: 'min(560px, 100%)',
      body: el('div', {},
        el('div', { class: 'hint-text', style: { marginBottom: '8px' } },
          'One rule per line: your phrase = a command. The phrase on the left is matched (any language or dialect, including Hawrami), and replaced by the command on the right before parsing.'),
        area,
        el('div', { class: 'hint-text', style: { marginTop: '10px', lineHeight: '1.7' } },
          'Commands you can put on the right: play · pause · stop · record · loop on · loop off · back to start · go to bar · tempo · undo · redo · save · export · turn up · turn down · mute · unmute · solo · unsolo · left · right · center · reverb · add audio track · add instrument track · delete track · arm · split · quantize · duplicate clip · delete clip · zoom in · zoom out · mixer · arrange · add compressor · add tape delay · add tube eq · remove compressor · bypass compressor · tuning quarter tone · tuning shur · reference 432 · open tuning · rename to Drums · plus track names (drums, bass, vocal, pad …).'),
      ),
      footer: [
        el('button', { class: 'btn', onclick: () => dialog.close() }, 'Cancel'),
        el('button', {
          class: 'btn active',
          onclick: () => {
            const saved = saveCustomLexicon(area.value);
            dialog.close();
            toast(`${saved.length} custom phrase${saved.length === 1 ? '' : 's'} saved`);
          },
        }, 'Save'),
      ],
    });
  };

  const helpBtn = el('button', {
    class: 'btn sm', title: 'What can I say?',
    onclick: () => { helpList.hidden = !helpList.hidden; },
  }, 'What can I say');

  root.append(
    el('div', { class: 'voice-head' },
      el('span', { class: 'voice-title' }, 'Tune Voice · on-device commands'),
      el('span', { style: { flex: '1' } }),
      helpBtn,
      el('button', { class: 'btn sm ghost', title: 'Close (Esc)', onclick: () => close() }, '✕'),
    ),
    el('div', { class: 'voice-row' }, micBtn, langSelect, lexiconBtn, input),
    status, transcript, feedback, helpList, historyList,
  );
  document.body.append(root);

  function open() {
    root.hidden = false;
    timelineHint();
    setTimeout(() => input.focus(), 30);
  }

  function close() {
    stopListening();
    root.hidden = true;
  }

  function timelineHint() {
    if (!SR) {
      status.textContent = 'Speech recognition is not available in this browser — type the command instead (Ctrl/Cmd+K). Kurdish and Hawrami work best by typing or with Lexicon rules.';
    } else if (!listening) {
      status.textContent = 'Tap Listen and speak, or type a command — English, فارسی, کوردی, هەورامی.';
    }
  }

  function pushHistory(command, result) {
    history.unshift({ command, result });
    history = history.slice(0, 6);
    historyList.replaceChildren(...history.map((entry) => el('div', { class: 'voice-log' },
      el('span', { class: 'voice-cmd' }, entry.command),
      el('span', { class: 'voice-answer' }, entry.result))));
  }

  function showResult(command, result) {
    feedback.hidden = false;
    feedback.textContent = result.message;
    feedback.classList.toggle('fail', !result.ok);
    if (result.help) helpList.hidden = false;
    pushHistory(command, result.message);
  }

  function submit(text) {
    const command = String(text || '').trim();
    if (!command) return Promise.resolve({ ok: false, message: 'Empty command' });
    const result = runVoiceCommand(command, { store, engine, app });
    showResult(command, result);
    return result;
  }

  function stopListening() {
    if (recognition) {
      try { recognition.stop(); } catch (error) { /* already stopped */ }
    }
    listening = false;
    micBtn.classList.remove('recording');
  }

  function toggleListening() {
    if (listening) { stopListening(); status.textContent = 'Stopped listening.'; return; }
    if (!SR) {
      status.textContent = 'Speech recognition is not available here — type the command (Ctrl/Cmd+K).';
      input.focus();
      return;
    }
    try {
      recognition = new SR();
      recognition.lang = language;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        listening = true;
        micBtn.classList.add('recording');
        status.textContent = 'Listening…';
        transcript.hidden = false;
        transcript.textContent = '…';
        feedback.hidden = true;
      };
      recognition.onresult = (event) => {
        let interim = '';
        let final = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) final += result[0].transcript;
          else interim += result[0].transcript;
        }
        transcript.textContent = final || interim || '…';
        if (final.trim()) {
          const command = final.trim();
          transcript.textContent = `“${command}”`;
          submit(command);
        }
      };
      recognition.onerror = (event) => {
        listening = false;
        micBtn.classList.remove('recording');
        status.textContent = event.error === 'not-allowed'
          ? 'Microphone permission was refused.'
          : `Speech error: ${event.error}`;
      };
      recognition.onend = () => {
        listening = false;
        micBtn.classList.remove('recording');
        if (status.textContent === 'Listening…') status.textContent = 'Done. Tap Listen to speak again.';
      };
      recognition.start();
    } catch (error) {
      status.textContent = `Speech could not start: ${error.message}`;
    }
  }

  return { open, close, submit, toggleListening, get listening() { return listening; }, get speechAvailable() { return !!SR; } };
}
