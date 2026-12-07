/* ==========================================================================
   Goethe A1 Studio v4 — German TTS Engine & Active Audio Pill
   ========================================================================== */

import { getState, updateState } from './state.js';
import { icon, esc } from './icons.js';
import {
  getLiveConfig,
  detectSpeechMode,
  speakWithGeminiLive,
  stopGeminiLiveAudio,
} from './gemini-live-tts.js';

const ttsListeners = new Set();
let isSpeaking = false;
let isConnecting = false;
let currentText = '';
let currentSource = '';
let currentMode = 'read';
let currentEngineLabel = '';
let speakSessionId = 0;
let fallbackTimer = null;

function clearFallbackTimer() {
  if (fallbackTimer) {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
  }
}

function pickGermanVoice() {
  if (typeof window === 'undefined' || !window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (!voices.length) return null;
  const deVoices = voices.filter((v) => v.lang && v.lang.toLowerCase().startsWith('de'));
  if (!deVoices.length) return null;
  return (
    deVoices.find((v) => /google|natural|anna|helena|katja|petra|yannick|markus|marlene/i.test(v.name)) ||
    deVoices[0]
  );
}

function notifyTTS() {
  ttsListeners.forEach((cb) => {
    try {
      cb({
        speaking: isSpeaking,
        connecting: isConnecting,
        text: currentText,
        source: currentSource,
        mode: currentMode,
        engine: currentEngineLabel,
        rate: getState().ttsRate,
      });
    } catch (e) {}
  });
  renderAudioPill();
}

export function onTTSState(cb) {
  ttsListeners.add(cb);
  return () => ttsListeners.delete(cb);
}

export function getTTSRate() {
  return getState().ttsRate || 1.0;
}

export function cycleTTSRate() {
  const rates = [0.8, 1.0, 1.2];
  const cur = getTTSRate();
  const next = rates[(rates.indexOf(cur) + 1) % rates.length] || 1.0;
  updateState((s) => { s.ttsRate = next; });
  notifyTTS();
  return next;
}

export function stopSpeaking() {
  speakSessionId++;
  clearFallbackTimer();
  stopGeminiLiveAudio();
  isSpeaking = false;
  isConnecting = false;
  currentText = '';
  currentSource = '';
  currentEngineLabel = '';
  try {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  } catch (e) {}
  notifyTTS();
}

function speakWithBrowserTTS(clean, rate, source, myId, finishSpeak) {
  try {
    if (typeof window === 'undefined' || !window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      currentText = clean;
      currentSource = source;
      currentEngineLabel = 'Browser';
      isSpeaking = true;
      isConnecting = false;
      notifyTTS();
      fallbackTimer = setTimeout(finishSpeak, 1100);
      return;
    }

    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(clean);
    utt.lang = 'de-DE';
    utt.rate = rate;
    const v = pickGermanVoice();
    if (v) utt.voice = v;

    currentText = clean;
    currentSource = source;
    currentEngineLabel = 'Browser';
    isSpeaking = true;
    isConnecting = false;
    notifyTTS();
    const startedAt = Date.now();
    const hasVoices = Boolean(v || (window.speechSynthesis.getVoices() || []).length > 0);

    utt.onend = () => {
      const elapsed = Date.now() - startedAt;
      if ((!hasVoices && elapsed < 180) || elapsed < 90) {
        clearFallbackTimer();
        fallbackTimer = setTimeout(finishSpeak, 1100);
      } else {
        finishSpeak();
      }
    };
    utt.onerror = (ev) => {
      const errCode = ev?.error || '';
      if (errCode === 'canceled' || errCode === 'interrupted') {
        finishSpeak();
        return;
      }
      const elapsed = Date.now() - startedAt;
      if (elapsed < 250) {
        clearFallbackTimer();
        fallbackTimer = setTimeout(finishSpeak, 1100);
      } else {
        finishSpeak();
      }
    };

    window.speechSynthesis.speak(utt);
  } catch (e) {
    if (speakSessionId === myId) {
      clearFallbackTimer();
      isSpeaking = false;
      isConnecting = false;
      currentText = '';
      currentSource = '';
      currentEngineLabel = '';
      notifyTTS();
    }
  }
}

export function speakGerman(text, customRate = null, source = 'general', options = {}) {
  if (!text && !(Array.isArray(options?.turns) && options.turns.length)) return;
  const rawStr = String(text || '').replace(/<[^>]+>/g, ' ');
  // Preserve newlines so "Speaker: line" multi-speaker dialogues stay intact
  const clean = rawStr
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .trim();
  if (!clean && !(Array.isArray(options?.turns) && options.turns.length)) return;

  const rate = customRate || getTTSRate();
  const mode = detectSpeechMode(clean, source, options?.mode || 'auto');
  speakSessionId++;
  clearFallbackTimer();
  stopGeminiLiveAudio();
  try {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  } catch (e) {}

  const myId = speakSessionId;
  const finishSpeak = () => {
    if (speakSessionId === myId) {
      clearFallbackTimer();
      isSpeaking = false;
      isConnecting = false;
      currentText = '';
      currentSource = '';
      currentEngineLabel = '';
      notifyTTS();
    }
  };

  const cfg = getLiveConfig();
  const useGemini =
    (options?.engine || cfg.engine) === 'gemini' &&
    Boolean(cfg.apiKey) &&
    typeof WebSocket !== 'undefined' &&
    typeof window !== 'undefined' &&
    Boolean(window.AudioContext || window.webkitAudioContext);

  if (!useGemini) {
    currentMode = mode;
    const flatText = clean.replace(/\n+/g, ' ');
    speakWithBrowserTTS(flatText, rate, source, myId, finishSpeak);
    return;
  }

  currentText = clean.replace(/\n+/g, ' ');
  currentSource = source;
  currentMode = mode;
  currentEngineLabel = mode === 'conversation' ? 'Live · Dialogue' : 'Live · Read';
  isSpeaking = true;
  isConnecting = true;
  notifyTTS();

  speakWithGeminiLive(clean, {
    rate,
    mode,
    voice: options?.voice || null,
    turns: options?.turns || null,
    isCancelled: () => speakSessionId !== myId,
    onTurnChange: ({ speaker, voice, text: turnText }) => {
      if (speakSessionId !== myId) return;
      currentEngineLabel = `${speaker} · ${voice}`;
      currentText = turnText;
      notifyTTS();
    },
    onFirstAudio: () => {
      if (speakSessionId !== myId) return;
      isConnecting = false;
      notifyTTS();
    },
    onEnd: finishSpeak,
  }).catch((err) => {
    if (speakSessionId !== myId) return;
    console.warn('[Goethe Studio] Gemini Live fallback to browser TTS:', err?.message || err);
    speakWithBrowserTTS(clean.replace(/\n+/g, ' '), rate, source, myId, finishSpeak);
  });
}

let activeSoundLabel = '';

export function setSoundPillStatus(label) {
  activeSoundLabel = label || '';
  renderAudioPill();
}

export function renderAudioPill() {
  const pill = document.getElementById('audioPill');
  if (!pill) return;

  if (!isSpeaking && !activeSoundLabel) {
    pill.classList.remove('is-visible');
    pill.innerHTML = '';
    return;
  }

  pill.classList.add('is-visible');
  const label = isSpeaking
    ? (isConnecting
        ? `Connecting ${currentEngineLabel || 'Live'}…`
        : (currentText.length > 26 ? `${currentText.slice(0, 26)}…` : currentText))
    : activeSoundLabel;

  const badgeHtml = isSpeaking && currentEngineLabel
    ? `<span class="font-mono" style="font-size:10px;opacity:0.75;padding:1px 6px;border-radius:999px;border:1px solid currentColor">${esc(currentEngineLabel)}</span>`
    : '';

  pill.innerHTML = `
    <span class="audio-wave ${isSpeaking || activeSoundLabel ? 'is-playing' : ''}" aria-hidden="true">
      <span></span><span></span><span></span><span></span>
    </span>
    ${badgeHtml}
    <span class="font-mono" style="max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(label)}</span>
    <button type="button" class="audio-pill__btn" data-audio-stop aria-label="Stop audio playback" title="Stop audio">
      ${icon('stop', 12)}
    </button>
  `;
  const stopBtn = pill.querySelector('[data-audio-stop]');
  if (stopBtn) {
    stopBtn.onclick = () => {
      stopSpeaking();
      if (typeof window.__stopStudioSoundscape === 'function') {
        window.__stopStudioSoundscape();
      }
    };
  }
}
