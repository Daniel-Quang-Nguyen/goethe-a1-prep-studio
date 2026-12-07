/* ==========================================================================
   Goethe A1 Studio v4 — Gemini Live API Audio Engine (PCM 16-bit 24kHz)
   Connects to models/gemini-4-live (fallback: models/gemini-3.8-live) over
   BidiGenerateContent WebSocket for strict verbatim German reading &
   expressive conversation playback with LRU audio caching & WAV export.
   ========================================================================== */

import { safeGet, safeSet, STORAGE_KEYS } from './storage.js';

export const DEFAULT_LIVE_MODEL = 'models/gemini-4-live';
export const FALLBACK_LIVE_MODEL = 'models/gemini-3.8-live';
export const DEFAULT_LIVE_VOICE = 'Aoede';
export const DEFAULT_GEMINI_API_KEY = '';

let localEnvApiKey = '';

// Best-effort load of gitignored local .env key when served via scripts/serve-studio.mjs
if (typeof window !== 'undefined' && typeof fetch === 'function' && window.location?.protocol?.startsWith('http')) {
  fetch('/__local_env.json', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d?.apiKey && typeof d.apiKey === 'string') {
        localEnvApiKey = d.apiKey.trim();
      }
    })
    .catch(() => {});
}

export const LIVE_VOICES = [
  { id: 'Aoede', label: 'Aoede (Warm, Clear)', group: 'f' },
  { id: 'Kore', label: 'Kore (Crisp, Studio)', group: 'f' },
  { id: 'Puck', label: 'Puck (Lively, Natural)', group: 'm' },
  { id: 'Charon', label: 'Charon (Deep, Calm)', group: 'm' },
  { id: 'Fenrir', label: 'Fenrir (Resonant)', group: 'm' },
  { id: 'Leda', label: 'Leda (Gentle, Clear)', group: 'f' },
  { id: 'Orus', label: 'Orus (Steady, Formal)', group: 'm' },
  { id: 'Zephyr', label: 'Zephyr (Bright, Friendly)', group: 'f' },
];

const FEMALE_VOICES = ['Aoede', 'Kore', 'Leda', 'Zephyr'];
const MALE_VOICES = ['Puck', 'Charon', 'Fenrir', 'Orus'];
const ALTERNATING_VOICES = ['Aoede', 'Puck', 'Kore', 'Charon', 'Leda', 'Fenrir', 'Zephyr', 'Orus'];

const FEMALE_SPEAKER_RE =
  /\b(frau|anna|maria|lisa|sarah|nadine|eva|julia|lena|sophie|laura|elena|kundin|verkäuferin|kellnerin|ärztin|arzthelferin|lehrerin|rezeptionistin|sekretärin|mutter|mama|tochter|freundin|kollegin|dame|sprecherin)\b/i;
const MALE_SPEAKER_RE =
  /\b(herr|thomas|felix|markus|paul|lukas|max|jan|peter|stefan|tim|alex|kunde|verkäufer|kellner|arzt|bahnbeamter|reisender|lehrer|vater|papa|sohn|freund|kollege|mann|gast|teilnehmer|sprecher)\b/i;

export const LIVE_MODELS = [
  { id: 'models/gemini-4-live', label: 'Gemini 4 Live (Newest)' },
  { id: 'models/gemini-3.8-live', label: 'Gemini 3.8 Live' },
];

const WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const SAMPLE_RATE = 24000;
const MAX_CACHE_ENTRIES = 60;

// In-memory LRU cache: cacheKey -> Int16Array (24kHz mono PCM)
const pcmCache = new Map();

let sharedAudioCtx = null;
let activeWs = null;
let activeSources = [];
let activeAbort = null;

export function getLiveConfig() {
  const apiKey =
    (safeGet(STORAGE_KEYS.GEMINI_KEY, '') || '').trim() ||
    localEnvApiKey ||
    DEFAULT_GEMINI_API_KEY;
  const model = (safeGet(STORAGE_KEYS.GEMINI_MODEL, '') || '').trim() || DEFAULT_LIVE_MODEL;
  const voice = (safeGet(STORAGE_KEYS.GEMINI_VOICE, '') || '').trim() || DEFAULT_LIVE_VOICE;
  const engine = (safeGet(STORAGE_KEYS.TTS_ENGINE, '') || '').trim() || 'gemini';
  return { apiKey, model, voice, engine };
}

export function setLiveConfig(partial = {}) {
  if (typeof partial.apiKey === 'string') safeSet(STORAGE_KEYS.GEMINI_KEY, partial.apiKey.trim());
  if (typeof partial.model === 'string') safeSet(STORAGE_KEYS.GEMINI_MODEL, partial.model.trim());
  if (typeof partial.voice === 'string') safeSet(STORAGE_KEYS.GEMINI_VOICE, partial.voice.trim());
  if (typeof partial.engine === 'string') safeSet(STORAGE_KEYS.TTS_ENGINE, partial.engine.trim());
  return getLiveConfig();
}

export function clearLiveAudioCache() {
  pcmCache.clear();
}

export function getLiveCacheCount() {
  return pcmCache.size;
}

/**
 * Detect whether a text snippet represents a multi-turn conversation/dialogue.
 */
export function detectSpeechMode(text, source = '', explicitMode = 'auto') {
  if (explicitMode === 'conversation' || explicitMode === 'read') return explicitMode;
  const src = String(source || '').toLowerCase();
  if (src.includes('dialogue') || src.includes('conversation') || src.includes('scene')) {
    return 'conversation';
  }
  const str = String(text || '');
  // Em-dash speaker switch used in Hören Teil 1 scripts, or 2+ "Speaker:" lines
  if (/\s[—–]\s/.test(str)) return 'conversation';
  const speakerLines = str.match(/(?:^|\n)[A-ZÄÖÜ][A-Za-zÄÖÜäöüß\s]{1,20}:\s/g);
  if (speakerLines && speakerLines.length >= 2) return 'conversation';
  return 'read';
}

function paceDirective(rate) {
  if (rate <= 0.85) {
    return 'Speak slowly and very clearly for an A1 beginner, with deliberate pauses between phrases and crisp articulation.';
  }
  if (rate >= 1.15) {
    return 'Speak at a brisk, natural native pace while keeping German articulation crisp and intelligible.';
  }
  return 'Speak clearly at a natural, slightly measured pace with crisp German articulation.';
}

/**
 * Parse a conversation into ordered speaker turns with distinct Gemini voices.
 * Supports:
 *  - explicit `turns` array: [{ speaker, text }]
 *  - labeled lines: "Kunde: ... \n Verkäufer: ..."
 *  - em-dash / en-dash separated turns: "Hallo! ... — Guten Tag! ..."
 */
export function parseConversationTurns(text, explicitTurns = null, primaryVoice = DEFAULT_LIVE_VOICE) {
  let rawTurns = [];

  if (Array.isArray(explicitTurns) && explicitTurns.length > 0) {
    rawTurns = explicitTurns
      .map((t, i) => ({
        speaker: String(t?.speaker || `Speaker ${i + 1}`).trim(),
        text: String(t?.text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
      }))
      .filter((t) => t.text);
  } else {
    const str = String(text || '').trim();
    if (!str) return [];

    // 1. Check for labeled "Speaker: utterance" lines (at least 2 turns)
    const lines = str.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const labeled = [];
    let allLabeled = lines.length >= 2;
    for (const line of lines) {
      const m = line.match(/^([A-ZÄÖÜ][^:]{0,28}):\s*(.+)$/);
      if (m) {
        labeled.push({ speaker: m[1].trim(), text: m[2].trim() });
      } else {
        allLabeled = false;
        break;
      }
    }

    if (allLabeled && labeled.length >= 2) {
      rawTurns = labeled;
    } else if (/\s[—–]\s/.test(str)) {
      // 2. Split on em-dash / en-dash speaker switches
      const parts = str.split(/\s[—–]\s+/).map((p) => p.trim()).filter(Boolean);
      rawTurns = parts.map((p, idx) => ({
        speaker: `Speaker ${(idx % 2) + 1}`,
        text: p,
      }));
    } else {
      rawTurns = [{ speaker: 'Speaker 1', text: str }];
    }
  }

  // Assign a distinct voice to each unique speaker
  const speakerVoiceMap = new Map();
  const usedVoices = new Set();

  const pickVoiceForSpeaker = (speaker, idx) => {
    const key = speaker.toLowerCase();
    if (speakerVoiceMap.has(key)) return speakerVoiceMap.get(key);

    let preferredPool = ALTERNATING_VOICES;
    if (FEMALE_SPEAKER_RE.test(speaker)) {
      preferredPool = [...FEMALE_VOICES, ...MALE_VOICES];
    } else if (MALE_SPEAKER_RE.test(speaker)) {
      preferredPool = [...MALE_VOICES, ...FEMALE_VOICES];
    } else if (idx === 0 && primaryVoice && !usedVoices.has(primaryVoice)) {
      speakerVoiceMap.set(key, primaryVoice);
      usedVoices.add(primaryVoice);
      return primaryVoice;
    } else {
      // Alternate gender groups for unlabeled speakers so Speaker 1 & Speaker 2 contrast clearly
      const firstIsFemale = FEMALE_VOICES.includes(primaryVoice);
      const wantFemale = idx % 2 === 0 ? firstIsFemale : !firstIsFemale;
      preferredPool = wantFemale
        ? [...FEMALE_VOICES, ...MALE_VOICES]
        : [...MALE_VOICES, ...FEMALE_VOICES];
    }

    const chosen =
      preferredPool.find((v) => !usedVoices.has(v)) ||
      ALTERNATING_VOICES[speakerVoiceMap.size % ALTERNATING_VOICES.length];
    speakerVoiceMap.set(key, chosen);
    usedVoices.add(chosen);
    return chosen;
  };

  return rawTurns.map((t, i) => ({
    speaker: t.speaker,
    text: t.text,
    voice: pickVoiceForSpeaker(t.speaker, i),
  }));
}

function makeSilenceInt16(ms, sampleRate = SAMPLE_RATE) {
  return new Int16Array(Math.max(0, Math.round((sampleRate * ms) / 1000)));
}

/**
 * Fetch raw 24kHz 16-bit mono PCM for a single utterance (with LRU cache & model fallback).
 */
async function fetchTurnPcm({ text, mode, rate, model, voice, apiKey, isCancelled }) {
  const cacheKey = `${model}|${voice}|${mode}|${rate.toFixed(1)}|${text}`;
  if (pcmCache.has(cacheKey)) {
    const cached = pcmCache.get(cacheKey);
    pcmCache.delete(cacheKey);
    pcmCache.set(cacheKey, cached);
    return cached;
  }

  const runWs = (useModel) =>
    new Promise((resolve, reject) => {
      if (isCancelled?.()) return resolve(new Int16Array(0));
      const ws = new WebSocket(`${WS_BASE}?key=${encodeURIComponent(apiKey)}`);
      const chunks = [];
      let settled = false;

      const finish = (err, data) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close();
          }
        } catch (e) {}
        if (err) reject(err);
        else resolve(data);
      };

      const timer = setTimeout(() => finish(new Error(`Turn timed out on ${useModel}`)), 15000);

      ws.onopen = () => {
        if (isCancelled?.()) return finish(null, new Int16Array(0));
        ws.send(
          JSON.stringify({
            setup: {
              model: useModel,
              generationConfig: {
                responseModalities: ['AUDIO'],
                temperature: mode === 'conversation' ? 0.35 : 0.15,
                speechConfig: {
                  voiceConfig: { prebuiltVoiceConfig: { voiceName: voice || DEFAULT_LIVE_VOICE } },
                },
              },
              systemInstruction: {
                parts: [{ text: buildSystemInstruction(mode, rate) }],
              },
            },
          })
        );
      };

      ws.onmessage = async (ev) => {
        if (isCancelled?.()) return finish(null, new Int16Array(0));
        try {
          const raw = typeof ev.data === 'string' ? ev.data : await ev.data.text();
          const msg = JSON.parse(raw);
          if (msg.setupComplete) {
            ws.send(
              JSON.stringify({
                clientContent: {
                  turns: [{ role: 'user', parts: [{ text }] }],
                  turnComplete: true,
                },
              })
            );
            return;
          }
          const parts = msg.serverContent?.modelTurn?.parts;
          if (Array.isArray(parts)) {
            for (const part of parts) {
              if (part?.inlineData?.data) {
                chunks.push(base64ToInt16(part.inlineData.data));
              }
            }
          }
          if (msg.serverContent?.turnComplete) {
            const combined = concatInt16(chunks);
            if (!combined.length) return finish(new Error('No audio returned for turn'));
            finish(null, combined);
          }
        } catch (err) {
          finish(err);
        }
      };

      ws.onerror = () => finish(new Error(`WebSocket error on ${useModel}`));
      ws.onclose = (ev) => {
        if (!settled) {
          if (chunks.length > 0) finish(null, concatInt16(chunks));
          else finish(new Error(`WebSocket closed (${ev.code})`));
        }
      };
    });

  try {
    const pcm = await runWs(model);
    if (pcm.length) setCache(cacheKey, pcm);
    return pcm;
  } catch (err) {
    if (isCancelled?.() || model === FALLBACK_LIVE_MODEL) throw err;
    const pcm = await runWs(FALLBACK_LIVE_MODEL);
    if (pcm.length) setCache(cacheKey, pcm);
    return pcm;
  }
}

export function buildSystemInstruction(mode, rate = 1.0) {
  const pace = paceDirective(rate);
  if (mode === 'conversation') {
    return (
      'You are a strict verbatim voice actor performing one line in a German A1 conversation. ' +
      'Read ONLY the exact words in the user input, word for word, in their original language. ' +
      'Do NOT add introductions, greetings, translations, explanations, speaker names, or commentary. ' +
      'Deliver the line with natural human emotion, realistic intonation, warmth, curiosity, politeness, or urgency fitting the sentence. ' +
      pace
    );
  }
  return (
    'You are a strict text-to-speech reader. ' +
    'Read the user input verbatim, word for word, in its original language. ' +
    'Do NOT add introductions, greetings, translations, summaries, or commentary. ' +
    'Output ONLY the spoken text. ' +
    pace
  );
}

function getAudioContext() {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx({ sampleRate: SAMPLE_RATE });
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function base64ToInt16(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  const evenLen = len - (len % 2);
  return new Int16Array(bytes.buffer, 0, evenLen / 2);
}

function int16ToFloat32(int16) {
  const f32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    f32[i] = int16[i] / 32768;
  }
  return f32;
}

function concatInt16(chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Int16Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Wrap raw 16-bit 24kHz mono PCM Int16Array with a standard 44-byte WAV header.
 */
export function encodeWavBlob(int16Samples, sampleRate = SAMPLE_RATE) {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = int16Samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let pos = 44;
  for (let i = 0; i < int16Samples.length; i++, pos += 2) {
    view.setInt16(pos, int16Samples[i], true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

function setCache(key, samples) {
  if (pcmCache.has(key)) pcmCache.delete(key);
  pcmCache.set(key, samples);
  while (pcmCache.size > MAX_CACHE_ENTRIES) {
    const oldest = pcmCache.keys().next().value;
    pcmCache.delete(oldest);
  }
}

export function stopGeminiLiveAudio() {
  if (activeAbort) {
    const fn = activeAbort;
    activeAbort = null;
    try { fn(); } catch (e) {}
  }
  if (activeWs) {
    try {
      activeWs.onopen = null;
      activeWs.onmessage = null;
      activeWs.onerror = null;
      activeWs.onclose = null;
      if (activeWs.readyState === WebSocket.OPEN || activeWs.readyState === WebSocket.CONNECTING) {
        activeWs.close();
      }
    } catch (e) {}
    activeWs = null;
  }
  for (const src of activeSources) {
    try { src.stop(); } catch (e) {}
    try { src.disconnect(); } catch (e) {}
  }
  activeSources = [];
}

function playCachedPcm(samples, { onEnd, isCancelled }) {
  return new Promise((resolve) => {
    const ctx = getAudioContext();
    if (!ctx || !samples || !samples.length) {
      onEnd?.();
      resolve({ ok: true, samples });
      return;
    }
    const f32 = int16ToFloat32(samples);
    const audioBuf = ctx.createBuffer(1, f32.length, SAMPLE_RATE);
    audioBuf.copyToChannel(f32, 0);
    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(ctx.destination);
    activeSources.push(src);
    src.onended = () => {
      activeSources = activeSources.filter((s) => s !== src);
      if (!isCancelled()) onEnd?.();
      resolve({ ok: true, samples });
    };
    src.start(ctx.currentTime + 0.01);
  });
}

function streamWithModel({ text, mode, rate, model, voice, apiKey, onFirstAudio, onEnd, isCancelled }) {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket === 'undefined') {
      reject(new Error('WebSocket unavailable'));
      return;
    }
    const ctx = getAudioContext();
    if (!ctx) {
      reject(new Error('Web Audio API unavailable'));
      return;
    }

    const ws = new WebSocket(`${WS_BASE}?key=${encodeURIComponent(apiKey)}`);
    activeWs = ws;

    const pcmChunks = [];
    let nextPlayTime = 0;
    let firstAudioFired = false;
    let turnDone = false;
    let settled = false;
    let endTimer = null;

    const cleanup = () => {
      if (endTimer) {
        clearTimeout(endTimer);
        endTimer = null;
      }
      if (activeWs === ws) activeWs = null;
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      } catch (e) {}
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const finishWhenDrained = () => {
      if (settled) return;
      if (isCancelled()) {
        settled = true;
        cleanup();
        resolve({ ok: false, cancelled: true });
        return;
      }
      const remainingMs = Math.max(40, Math.ceil((nextPlayTime - ctx.currentTime) * 1000) + 60);
      endTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        const combined = concatInt16(pcmChunks);
        if (!isCancelled()) onEnd?.();
        resolve({ ok: true, samples: combined });
      }, remainingMs);
    };

    const timeout = setTimeout(() => {
      if (!firstAudioFired && !settled) {
        fail(new Error('Gemini Live connection timed out'));
      }
    }, 12000);

    activeAbort = () => {
      clearTimeout(timeout);
      if (!settled) {
        settled = true;
        cleanup();
        resolve({ ok: false, cancelled: true });
      }
    };

    ws.onopen = () => {
      if (isCancelled()) return fail(new Error('Cancelled'));
      const setupPayload = {
        setup: {
          model,
          generationConfig: {
            responseModalities: ['AUDIO'],
            temperature: mode === 'conversation' ? 0.35 : 0.15,
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: voice || DEFAULT_LIVE_VOICE,
                },
              },
            },
          },
          systemInstruction: {
            parts: [{ text: buildSystemInstruction(mode, rate) }],
          },
        },
      };
      ws.send(JSON.stringify(setupPayload));
    };

    ws.onmessage = async (ev) => {
      if (isCancelled()) return;
      try {
        const raw = typeof ev.data === 'string' ? ev.data : await ev.data.text();
        const msg = JSON.parse(raw);

        if (msg.setupComplete) {
          ws.send(
            JSON.stringify({
              clientContent: {
                turns: [
                  {
                    role: 'user',
                    parts: [{ text }],
                  },
                ],
                turnComplete: true,
              },
            })
          );
          return;
        }

        const parts = msg.serverContent?.modelTurn?.parts;
        if (Array.isArray(parts)) {
          for (const part of parts) {
            if (part?.inlineData?.data) {
              clearTimeout(timeout);
              const int16 = base64ToInt16(part.inlineData.data);
              if (!int16.length) continue;
              pcmChunks.push(int16);

              const f32 = int16ToFloat32(int16);
              const audioBuf = ctx.createBuffer(1, f32.length, SAMPLE_RATE);
              audioBuf.copyToChannel(f32, 0);

              const src = ctx.createBufferSource();
              src.buffer = audioBuf;
              src.connect(ctx.destination);
              activeSources.push(src);
              src.onended = () => {
                activeSources = activeSources.filter((s) => s !== src);
              };

              const now = ctx.currentTime;
              if (nextPlayTime < now + 0.02) {
                nextPlayTime = now + 0.03;
              }
              src.start(nextPlayTime);
              nextPlayTime += audioBuf.duration;

              if (!firstAudioFired) {
                firstAudioFired = true;
                onFirstAudio?.();
              }
            }
          }
        }

        if (msg.serverContent?.turnComplete) {
          turnDone = true;
          clearTimeout(timeout);
          if (pcmChunks.length === 0) {
            fail(new Error('Gemini Live returned no audio'));
          } else {
            finishWhenDrained();
          }
        }
      } catch (err) {
        clearTimeout(timeout);
        fail(err);
      }
    };

    ws.onerror = () => {
      clearTimeout(timeout);
      if (!turnDone) fail(new Error(`WebSocket error on ${model}`));
    };

    ws.onclose = (ev) => {
      clearTimeout(timeout);
      if (!turnDone && !settled && !isCancelled()) {
        if (pcmChunks.length > 0) {
          finishWhenDrained();
        } else {
          fail(new Error(`WebSocket closed (${ev.code}${ev.reason ? `: ${ev.reason}` : ''})`));
        }
      }
    };
  });
}

/**
 * Speak German text using Gemini Live API with caching, multi-speaker voices for
 * conversations, and automatic model fallback.
 */
export async function speakWithGeminiLive(
  text,
  {
    rate = 1.0,
    mode = 'read',
    voice = null,
    turns = null,
    model = null,
    apiKey = null,
    onFirstAudio = null,
    onTurnChange = null,
    onEnd = null,
    isCancelled = () => false,
  } = {}
) {
  const cfg = getLiveConfig();
  const useKey = (apiKey || cfg.apiKey || '').trim();
  if (!useKey) throw new Error('Missing Gemini API key');

  const useModel = model || cfg.model || DEFAULT_LIVE_MODEL;
  const useVoice = voice || cfg.voice || DEFAULT_LIVE_VOICE;

  stopGeminiLiveAudio();

  // Multi-speaker conversation path: each speaker gets their own distinct voice!
  const parsedTurns =
    mode === 'conversation' || (Array.isArray(turns) && turns.length > 1)
      ? parseConversationTurns(text, turns, useVoice)
      : [];

  if (parsedTurns.length > 1) {
    const ctx = getAudioContext();
    if (!ctx) throw new Error('Web Audio API unavailable');

    // Prefetch all turns in parallel (most A1 dialogues have 2–6 short turns) so playback is gapless
    const turnPromises = parsedTurns.map((t) =>
      fetchTurnPcm({
        text: t.text,
        mode: 'conversation',
        rate,
        model: useModel,
        voice: t.voice,
        apiKey: useKey,
        isCancelled,
      })
    );

    const playedChunks = [];
    const gapSamples = makeSilenceInt16(260);
    let firstFired = false;

    for (let i = 0; i < parsedTurns.length; i++) {
      if (isCancelled()) return { ok: false, cancelled: true };
      const pcm = await turnPromises[i];
      if (isCancelled()) return { ok: false, cancelled: true };
      if (!pcm || !pcm.length) continue;

      onTurnChange?.({
        index: i,
        total: parsedTurns.length,
        speaker: parsedTurns[i].speaker,
        voice: parsedTurns[i].voice,
        text: parsedTurns[i].text,
      });

      if (!firstFired) {
        firstFired = true;
        onFirstAudio?.();
      }

      playedChunks.push(pcm);
      if (i < parsedTurns.length - 1) playedChunks.push(gapSamples);

      await playCachedPcm(pcm, { onEnd: null, isCancelled });
      if (isCancelled()) return { ok: false, cancelled: true };

      // Brief natural pause between speakers
      if (i < parsedTurns.length - 1) {
        await new Promise((r) => setTimeout(r, 240));
      }
    }

    if (!isCancelled()) onEnd?.();
    return {
      ok: true,
      samples: concatInt16(playedChunks),
      cached: false,
      model: useModel,
      mode: 'conversation',
      speakers: parsedTurns.map((t) => ({ speaker: t.speaker, voice: t.voice })),
    };
  }

  // Single-speaker / strict verbatim read path (real-time streaming)
  const effectiveText = parsedTurns.length === 1 ? parsedTurns[0].text : text;
  const effectiveVoice = parsedTurns.length === 1 && !voice ? parsedTurns[0].voice : useVoice;
  const cacheKey = `${useModel}|${effectiveVoice}|${mode}|${rate.toFixed(1)}|${effectiveText}`;

  if (pcmCache.has(cacheKey)) {
    const cachedSamples = pcmCache.get(cacheKey);
    pcmCache.delete(cacheKey);
    pcmCache.set(cacheKey, cachedSamples);
    onFirstAudio?.();
    const res = await playCachedPcm(cachedSamples, { onEnd, isCancelled });
    return { ...res, cached: true, model: useModel, mode };
  }

  try {
    const res = await streamWithModel({
      text: effectiveText,
      mode,
      rate,
      model: useModel,
      voice: effectiveVoice,
      apiKey: useKey,
      onFirstAudio,
      onEnd,
      isCancelled,
    });
    if (res.ok && res.samples?.length) {
      setCache(cacheKey, res.samples);
    }
    return { ...res, cached: false, model: useModel, mode };
  } catch (primaryErr) {
    if (isCancelled() || useModel === FALLBACK_LIVE_MODEL) throw primaryErr;
    const res = await streamWithModel({
      text: effectiveText,
      mode,
      rate,
      model: FALLBACK_LIVE_MODEL,
      voice: effectiveVoice,
      apiKey: useKey,
      onFirstAudio,
      onEnd,
      isCancelled,
    });
    if (res.ok && res.samples?.length) {
      setCache(cacheKey, res.samples);
    }
    return { ...res, cached: false, model: FALLBACK_LIVE_MODEL, mode };
  }
}

/**
 * Synthesize PCM without playing (or retrieve from cache) to export a downloadable WAV file.
 * Automatically stitches multi-speaker conversations using distinct voices per speaker.
 */
export async function synthesizeGeminiWav(text, { rate = 1.0, mode = 'read', voice = null, turns = null } = {}) {
  const cfg = getLiveConfig();
  const useKey = cfg.apiKey;
  if (!useKey) throw new Error('Missing Gemini API key');
  const useModel = cfg.model || DEFAULT_LIVE_MODEL;
  const useVoice = voice || cfg.voice || DEFAULT_LIVE_VOICE;

  const parsedTurns =
    mode === 'conversation' || (Array.isArray(turns) && turns.length > 1)
      ? parseConversationTurns(text, turns, useVoice)
      : [{ speaker: 'Speaker 1', text, voice: useVoice }];

  const pcmParts = [];
  const gap = makeSilenceInt16(260);

  const fetched = await Promise.all(
    parsedTurns.map((t) =>
      fetchTurnPcm({
        text: t.text,
        mode,
        rate,
        model: useModel,
        voice: t.voice,
        apiKey: useKey,
      })
    )
  );

  for (let i = 0; i < fetched.length; i++) {
    if (fetched[i]?.length) {
      pcmParts.push(fetched[i]);
      if (i < fetched.length - 1) pcmParts.push(gap);
    }
  }

  const combined = concatInt16(pcmParts);
  if (!combined.length) throw new Error('No audio returned');
  return encodeWavBlob(combined, SAMPLE_RATE);
}
