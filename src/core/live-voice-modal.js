/* ==========================================================================
   Goethe A1 Studio v4 — Gemini Live Voice Reader & Engine Settings Modal
   ========================================================================== */

import { openModal, toast } from './toast.js';
import { icon, esc } from './icons.js';
import { speakGerman, stopSpeaking, getTTSRate } from './tts.js';
import {
  getLiveConfig,
  setLiveConfig,
  clearLiveAudioCache,
  getLiveCacheCount,
  synthesizeGeminiWav,
  LIVE_VOICES,
  LIVE_MODELS,
} from './gemini-live-tts.js';

const PRESETS = [
  {
    label: 'Strict Read (A1)',
    mode: 'read',
    text: 'Guten Tag! Der Deutschkurs beginnt am Montag um neun Uhr in Raum zwölf.',
  },
  {
    label: 'Dialogue (Multi-Voice)',
    mode: 'conversation',
    text: 'Kundin: Entschuldigung, was kosten die roten Äpfel heute?\nVerkäufer: Guten Tag! Die kosten heute im Angebot zwei Euro fünfzig das Kilo.\nKundin: Super, dann nehme ich bitte ein Kilo!',
  },
  {
    label: 'Train Announcement',
    mode: 'read',
    text: 'Achtung an Gleis drei: Der Regionalexpress nach Köln fährt heute nicht von Gleis drei ab, sondern von Gleis fünf gegenüber.',
  },
];

export function openLiveVoiceModal() {
  const cfg = getLiveConfig();

  openModal({
    title: 'Gemini Live Voice & Reader',
    subtitle: 'Native 24kHz PCM German speech · Strict verbatim reading & expressive dialogues',
    maxWidth: '620px',
    bodyHtml: `
      <div class="stack-md" id="liveVoiceModalBody">
        <div class="card panel--compact stack-sm" style="background:var(--surface)">
          <div class="row-between">
            <span class="eyebrow">Instant German Reader</span>
            <div class="row-wrap" style="gap:6px">
              ${PRESETS.map(
                (p, idx) => `<button type="button" class="btn btn--sm btn--ghost" data-lv-preset="${idx}">${esc(p.label)}</button>`
              ).join('')}
            </div>
          </div>

          <textarea id="lvReaderText" rows="3" class="field-textarea" style="min-height:92px;font-size:14.5px;line-height:1.5" placeholder="Paste or type any German sentence or dialogue (use '—' between speakers for expressive dialogue)...">${esc(PRESETS[0].text)}</textarea>

          <div class="row-between" style="flex-wrap:wrap;gap:8px">
            <div class="row-wrap" style="gap:6px">
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;cursor:pointer">
                <input type="radio" name="lvMode" value="read" checked>
                <span>Strict Read</span>
              </label>
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;cursor:pointer;margin-left:8px">
                <input type="radio" name="lvMode" value="conversation">
                <span>Conversation (Multi-Voice + Emotions)</span>
              </label>
            </div>
            <div class="row-wrap" style="gap:6px">
              <button type="button" id="lvBtnSpeak" class="btn btn--sm btn--primary">${icon('volume', 14)} Read Now</button>
              <button type="button" id="lvBtnStop" class="btn btn--sm btn--secondary">${icon('stop', 13)} Stop</button>
              <button type="button" id="lvBtnWav" class="btn btn--sm btn--ghost">Download WAV</button>
            </div>
          </div>
        </div>

        <div class="stack-sm">
          <span class="eyebrow">Live API Engine Settings</span>

          <div class="bento-2" style="gap:10px">
            <label class="stack-xs" style="font-size:12.5px">
              <span class="text-muted">Audio Engine</span>
              <select id="lvEngine" class="field-select">
                <option value="gemini" ${cfg.engine === 'gemini' ? 'selected' : ''}>Gemini Live API (24kHz PCM)</option>
                <option value="browser" ${cfg.engine === 'browser' ? 'selected' : ''}>Browser SpeechSynthesis (Offline)</option>
              </select>
            </label>

            <label class="stack-xs" style="font-size:12.5px">
              <span class="text-muted">Live Model</span>
              <select id="lvModel" class="field-select">
                ${LIVE_MODELS.map(
                  (m) => `<option value="${esc(m.id)}" ${cfg.model === m.id ? 'selected' : ''}>${esc(m.label)}</option>`
                ).join('')}
              </select>
            </label>
          </div>

          <div class="bento-2" style="gap:10px">
            <label class="stack-xs" style="font-size:12.5px">
              <span class="text-muted">Voice Persona</span>
              <select id="lvVoice" class="field-select">
                ${LIVE_VOICES.map(
                  (v) => `<option value="${esc(v.id)}" ${cfg.voice === v.id ? 'selected' : ''}>${esc(v.label)}</option>`
                ).join('')}
              </select>
            </label>

            <label class="stack-xs" style="font-size:12.5px">
              <span class="text-muted">Gemini API Key</span>
              <div style="display:flex;gap:6px">
                <input id="lvApiKey" type="password" class="field-input" style="flex:1;min-width:0" value="${esc(cfg.apiKey)}" autocomplete="off" spellcheck="false" />
                <button type="button" id="lvToggleKey" class="btn btn--sm btn--ghost">Show</button>
              </div>
            </label>
          </div>

          <div class="row-between" style="flex-wrap:wrap;gap:8px;padding-top:4px">
            <span id="lvCacheMeta" class="font-mono text-muted" style="font-size:11.5px">Cached clips in memory: ${getLiveCacheCount()}</span>
            <div class="row-wrap" style="gap:6px">
              <button type="button" id="lvClearCache" class="btn btn--sm btn--ghost">Clear Cache</button>
              <button type="button" id="lvSave" class="btn btn--sm btn--primary">Save Settings</button>
            </div>
          </div>
        </div>
      </div>
    `,
    onMount(body) {
      const textEl = body.querySelector('#lvReaderText');
      const engineEl = body.querySelector('#lvEngine');
      const modelEl = body.querySelector('#lvModel');
      const voiceEl = body.querySelector('#lvVoice');
      const keyEl = body.querySelector('#lvApiKey');
      const cacheMetaEl = body.querySelector('#lvCacheMeta');

      const getSelectedMode = () =>
        body.querySelector('input[name="lvMode"]:checked')?.value || 'read';

      const saveCurrentSettings = () => {
        setLiveConfig({
          engine: engineEl.value,
          model: modelEl.value,
          voice: voiceEl.value,
          apiKey: keyEl.value,
        });
      };

      body.querySelectorAll('[data-lv-preset]').forEach((btn) => {
        btn.onclick = () => {
          const p = PRESETS[Number(btn.dataset.lvPreset)];
          if (!p) return;
          textEl.value = p.text;
          const radio = body.querySelector(`input[name="lvMode"][value="${p.mode}"]`);
          if (radio) radio.checked = true;
        };
      });

      body.querySelector('#lvToggleKey').onclick = (e) => {
        const showing = keyEl.type === 'text';
        keyEl.type = showing ? 'password' : 'text';
        e.currentTarget.textContent = showing ? 'Show' : 'Hide';
      };

      body.querySelector('#lvSave').onclick = () => {
        saveCurrentSettings();
        toast('Gemini Live voice settings saved.');
      };

      body.querySelector('#lvClearCache').onclick = () => {
        clearLiveAudioCache();
        if (cacheMetaEl) cacheMetaEl.textContent = 'Cached clips in memory: 0';
        toast('Audio cache cleared.');
      };

      body.querySelector('#lvBtnSpeak').onclick = () => {
        const text = (textEl.value || '').trim();
        if (!text) {
          toast('Enter some German text to read first.');
          return;
        }
        saveCurrentSettings();
        const mode = getSelectedMode();
        speakGerman(text, getTTSRate(), `live-reader:${mode}`, { mode });
        setTimeout(() => {
          if (cacheMetaEl) cacheMetaEl.textContent = `Cached clips in memory: ${getLiveCacheCount()}`;
        }, 2500);
      };

      body.querySelector('#lvBtnStop').onclick = () => {
        stopSpeaking();
      };

      body.querySelector('#lvBtnWav').onclick = async (e) => {
        const btn = e.currentTarget;
        const text = (textEl.value || '').trim();
        if (!text) {
          toast('Enter some German text to export first.');
          return;
        }
        saveCurrentSettings();
        const mode = getSelectedMode();
        const orig = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Generating…';
        try {
          const blob = await synthesizeGeminiWav(text, {
            rate: getTTSRate(),
            mode,
            voice: voiceEl.value,
          });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `goethe-a1-${mode}-${Date.now()}.wav`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 4000);
          if (cacheMetaEl) cacheMetaEl.textContent = `Cached clips in memory: ${getLiveCacheCount()}`;
          toast('WAV audio file downloaded.');
        } catch (err) {
          toast(`WAV export failed: ${err?.message || err}`);
        } finally {
          btn.disabled = false;
          btn.textContent = orig;
        }
      };
    },
  });
}
