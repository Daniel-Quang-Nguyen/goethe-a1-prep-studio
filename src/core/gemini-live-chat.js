/* ==========================================================================
   Goethe A1 Studio v4 — Bidirectional Gemini Live Chat Engine
   Single-WebSocket real-time voice + text conversation with live dual
   transcription (inputAudioTranscription + outputAudioTranscription),
   Hands-Free VAD + Push-to-Talk (audioStreamEnd), barge-in interruption,
   and support for models/gemini-4-live & models/gemini-3.8-live-extended-thinking.
   ========================================================================== */

import { getLiveConfig, DEFAULT_LIVE_MODEL, DEFAULT_LIVE_VOICE } from './gemini-live-tts.js';

const WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

const INPUT_SAMPLE_RATE = 16000;
const OUTPUT_SAMPLE_RATE = 24000;
const TRANSLATE_MODEL = 'models/gemini-3.1-flash-lite';
const TRANSLATE_FALLBACK = 'models/gemini-2.5-flash';
const translationCache = new Map();
const translationInFlight = new Map();

/**
 * Fast German -> English translation for collapsible chat bubbles.
 * Uses thinkingLevel: 'minimal' (~2.5x faster) + in-flight deduplication + cache.
 */
export async function translateGermanToEnglish(text) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  if (translationCache.has(clean)) return translationCache.get(clean);
  if (translationInFlight.has(clean)) return translationInFlight.get(clean);

  const cfg = getLiveConfig();
  const apiKey = cfg.apiKey;
  if (!apiKey) throw new Error('Missing Gemini API key');

  const callModel = async (model, extraGenCfg = {}) => {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text:
                    'Translate to concise, natural English. Output ONLY the English translation:\n' +
                    clean,
                },
              ],
            },
          ],
          generationConfig: { temperature: 0.1, maxOutputTokens: 160, ...extraGenCfg },
        }),
      }
    );
    if (!res.ok) throw new Error(`Translate HTTP ${res.status}`);
    const data = await res.json();
    const out = (data?.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('')
      .trim();
    if (!out) throw new Error('Empty translation');
    return out;
  };

  const promise = (async () => {
    let translated = '';
    try {
      translated = await callModel(TRANSLATE_MODEL, {
        thinkingConfig: { thinkingLevel: 'minimal' },
      });
    } catch (err) {
      translated = await callModel(TRANSLATE_FALLBACK, {
        thinkingConfig: { thinkingBudget: 0 },
      });
    }
    translationCache.set(clean, translated);
    return translated;
  })().finally(() => {
    translationInFlight.delete(clean);
  });

  translationInFlight.set(clean, promise);
  return promise;
}

/**
 * Ask a German tutor/coach questions in English (or German) with full context
 * of the user's current Live Chatting German conversation.
 */
export async function askGermanCoach({
  question,
  askHistory = [],
  germanChatMessages = [],
  level = 'A1',
  scenario = null,
} = {}) {
  const q = String(question || '').trim();
  if (!q) throw new Error('Question is empty');

  const cfg = getLiveConfig();
  const apiKey = cfg.apiKey;
  if (!apiKey) throw new Error('Missing Gemini API key');

  const lvl = getCefrLevel(level);
  const recentGerman = germanChatMessages
    .slice(-14)
    .map((m) => `${m.role === 'user' ? 'Learner' : scenario?.partner || 'Partner'}: ${m.text}`)
    .join('\n');

  const systemText =
    `You are a clear, practical German language coach helping a CEFR ${lvl.id} (${lvl.name}) learner.\n` +
    `Answer in concise, friendly English with clear German examples (bold or quoted).\n` +
    `Explain grammar simply at ${lvl.id} level — avoid unnecessary jargon. Keep answers scannable (short bullets or 2–4 crisp sentences).\n\n` +
    (recentGerman
      ? `CURRENT GERMAN CHAT TRANSCRIPT (Scenario: ${scenario?.title || 'German Conversation'}):\n${recentGerman}`
      : 'No German chat turns recorded yet — answer the learner question directly.');

  const contents = [];
  for (const turn of askHistory.slice(-8)) {
    contents.push({
      role: turn.role === 'user' ? 'user' : 'model',
      parts: [{ text: turn.text }],
    });
  }
  contents.push({ role: 'user', parts: [{ text: q }] });

  const callModel = async (model, extraGenCfg = {}) => {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemText }] },
          contents,
          generationConfig: { temperature: 0.3, maxOutputTokens: 520, ...extraGenCfg },
        }),
      }
    );
    if (!res.ok) throw new Error(`Coach HTTP ${res.status}`);
    const data = await res.json();
    const out = (data?.candidates?.[0]?.content?.parts || [])
      .map((p) => p.text || '')
      .join('')
      .trim();
    if (!out) throw new Error('Empty coach reply');
    return out;
  };

  try {
    return await callModel(TRANSLATE_MODEL, { thinkingConfig: { thinkingLevel: 'low' } });
  } catch (err) {
    return await callModel(TRANSLATE_FALLBACK, { thinkingConfig: { thinkingBudget: 0 } });
  }
}

export const CEFR_LEVELS = [
  {
    id: 'A1',
    name: 'Beginner',
    pace: 'measured, clear pace',
    summary: 'Simple present tense, basic modals, short 1–2 sentence turns.',
    calibration:
      'STRICT CEFR A1 CALIBRATION: Use only simple present tense (Präsens), basic modal verbs (möchten, können, müssen), and core everyday A1 vocabulary. Avoid passive voice, relative clauses, Konjunktiv II, and B1+ vocabulary. Keep turns short (1–2 simple sentences). Speak clearly at a slightly measured pace with crisp German articulation.',
    coachFocus: 'basic A1 grammar (articles der/die/das, V2 verb position, present-tense conjugation)',
  },
  {
    id: 'A2',
    name: 'Elementary',
    pace: 'clear everyday pace',
    summary: 'Perfekt past tense, simple connectors (weil, dass, wenn), daily routines.',
    calibration:
      'CEFR A2 CALIBRATION: Use everyday A2 vocabulary, present tense, Perfekt (haben/sein), and simple subordinate clauses (weil, dass, wenn). Keep replies concise (2–3 clear sentences). Speak clearly at a natural, slightly measured pace.',
    coachFocus: 'A2 grammar (Perfekt auxiliaries, weil/dass verb-final order, accusative/dative prepositions)',
  },
  {
    id: 'B1',
    name: 'Intermediate',
    pace: 'natural conversational pace',
    summary: 'Opinions, reasons, Perfekt & Präteritum, relative clauses, polite Konjunktiv II.',
    calibration:
      'CEFR B1 CALIBRATION: Speak natural intermediate German covering opinions, plans, and everyday problems. Use Perfekt, basic Präteritum, relative clauses, and polite Konjunktiv II (würde, könnte, hätte). Keep turns conversational (2–4 sentences) at a natural pace.',
    coachFocus: 'B1 grammar (word order in subordinate/relative clauses, adjective endings, Konjunktiv II, preposition cases)',
  },
  {
    id: 'B2',
    name: 'Upper Int.',
    pace: 'fluid native pace',
    summary: 'Nuanced arguments, passive voice, idiomatic phrasing, natural speed.',
    calibration:
      'CEFR B2 CALIBRATION: Speak fluid, natural German with nuanced vocabulary, passive constructions, connectors (obwohl, trotzdem, einerseits/andererseits), and common idioms. Respond naturally in 2–4 sentences at normal native speed.',
    coachFocus: 'B2 precision (idiomatic phrasing, passive/Konjunktiv nuances, complex sentence flow, case accuracy)',
  },
  {
    id: 'C1',
    name: 'Advanced',
    pace: 'native speed & register',
    summary: 'Abstract topics, precise idioms, register shifts, subtle nuance.',
    calibration:
      'CEFR C1 CALIBRATION: Speak advanced, articulate native German with rich idiomatic expressions, nuanced argumentation, nominalization where natural, and appropriate formal/informal register. Speak at full natural native speed.',
    coachFocus: 'C1 style (collocations, register appropriateness, subtle modal particles like doch/halt/eben, syntax)',
  },
  {
    id: 'C2',
    name: 'Mastery',
    pace: 'unfiltered native speed',
    summary: 'Effortless native nuance, colloquialisms, irony, cultural references.',
    calibration:
      'CEFR C2 CALIBRATION: Speak completely natural, unfiltered native German with effortless nuance, colloquialisms, modal particles, subtle humor/irony, and idiomatic elegance at full native speed. Do not simplify your language.',
    coachFocus: 'C2 mastery (near-native idiomaticity, subtle tonal/register polish, pragmatic nuance)',
  },
];

export function getCefrLevel(levelId = 'A1') {
  return CEFR_LEVELS.find((l) => l.id === levelId) || CEFR_LEVELS[0];
}

export const CHAT_MODELS = [
  { id: 'models/gemini-4-live', label: 'Gemini 4 Live (Fastest · Default)' },
  { id: 'models/gemini-3.8-live-extended-thinking', label: 'Gemini 3.8 Live Extended Thinking (Deep Coach)' },
  { id: 'models/gemini-3.8-live', label: 'Gemini 3.8 Live' },
];

export const LIVE_SCENARIOS = [
  {
    id: 'cafe',
    group: 'roleplay',
    badge: 'Roleplay · Essen & Trinken',
    title: 'Im Café & Restaurant',
    partner: 'Kellner / Kellnerin',
    voice: 'Aoede',
    setting: 'Order coffee, cake, or lunch, ask about prices, and ask for the bill politely.',
    starters: [
      'Guten Tag! Ich möchte bitte einen Kaffee.',
      'Was kostet der Apfelkuchen?',
      'Die Rechnung, bitte. Kann ich mit Karte zahlen?',
    ],
    prompt:
      'You are a friendly waiter/waitress in a German café in Berlin. Greet the learner warmly in simple CEFR A1 German and ask what they would like to eat or drink. Keep turns short (1–2 sentences).',
  },
  {
    id: 'bahnhof',
    group: 'roleplay',
    badge: 'Roleplay · Reisen',
    title: 'Am Bahnhof (Ticket Counter)',
    partner: 'Bahnbeamter',
    voice: 'Puck',
    setting: 'Buy a train ticket, ask for departure time, platform (Gleis), and price.',
    starters: [
      'Guten Tag! Wann fährt der nächste Zug nach München?',
      'Von welchem Gleis fährt der Zug ab?',
      'Eine Fahrkarte nach Hamburg, bitte.',
    ],
    prompt:
      'You are a helpful German train ticket clerk at Hauptbahnhof. Speak strictly at CEFR A1 level using clear times, prices, and platform numbers (Gleis). Keep turns short (1–2 sentences).',
  },
  {
    id: 'arzt',
    group: 'roleplay',
    badge: 'Roleplay · Gesundheit',
    title: 'In der Arztpraxis',
    partner: 'Arzthelferin',
    voice: 'Kore',
    setting: 'Book or reschedule a doctor appointment, say what hurts, and spell your name.',
    starters: [
      'Guten Tag! Ich brauche bitte einen Termin.',
      'Ich habe Kopfschmerzen und Fieber.',
      'Passt es am Donnerstag um zehn Uhr?',
    ],
    prompt:
      'You are a polite receptionist at a German doctor office (Arztpraxis). Help the learner book an appointment using simple CEFR A1 German (days, times, name spelling). Keep turns short (1–2 sentences).',
  },
  {
    id: 'exam_sprechen',
    group: 'roleplay',
    badge: 'Exam · Start Deutsch 1',
    title: 'Goethe A1 Sprechen Teil 1–3',
    partner: 'Prüfer / Prüferin',
    voice: 'Charon',
    setting: 'Practice self-introduction, spelling your surname, W-questions, and polite requests.',
    starters: [
      'Hallo! Ich heiße Alex und ich komme aus Vietnam.',
      'Mein Nachname ist Nguyen. Soll ich buchstabieren?',
      'Können Sie mir bitte ein Glas Wasser geben?',
    ],
    prompt:
      'You are a warm, encouraging Goethe-Zertifikat A1: Start Deutsch 1 oral examiner. Guide the learner step by step through Teil 1 (Name, Alter, Land, Wohnort, Sprachen, Beruf, Hobby + Buchstabieren), then Teil 2 (simple W-questions), then Teil 3 (polite requests). Speak strictly at A1 level, 1–2 short sentences per turn.',
  },
  {
    id: 'free_tutor',
    group: 'free',
    badge: 'Free Talk · AI Tutor',
    title: 'Free A1 Conversation Tutor',
    partner: 'Deutsch-Tutor',
    voice: 'Zephyr',
    setting: 'Open-ended everyday German conversation about your day, hobbies, family, or city.',
    starters: [
      'Hallo! Wie geht es dir heute?',
      'Was machst du gern am Wochenende?',
      'Ich lerne Deutsch für die Prüfung A1.',
    ],
    prompt:
      'You are a patient, cheerful German A1 conversation partner and tutor. Chat naturally about everyday topics (hobbies, food, work, weather, weekend plans) using simple CEFR A1 vocabulary and short sentences (1–2 sentences per turn).',
  },
];

export function buildLiveChatSystemInstruction({ scenario, coachMode = false, level = 'A1' }) {
  const lvl = getCefrLevel(level);
  const baseScenario = (scenario?.prompt || LIVE_SCENARIOS[4].prompt).replace(/CEFR A1|A1/g, `CEFR ${lvl.id}`);
  const correctionRule = coachMode
    ? `COACH MODE ENABLED (${lvl.id}): First respond naturally in German at CEFR ${lvl.id} level, gently recasting any error. Then, if the learner made a clear mistake for ${lvl.id} (${lvl.coachFocus}), add ONE brief, encouraging English coaching tip (1 short sentence max, prefixed with "Tip:"). If their German was solid, do not add a tip.`
    : `IMMERSION MODE (${lvl.id}): Stay 100% in German at CEFR ${lvl.id} level. If the learner makes a small mistake, gently model the correct form naturally inside your German reply without lecturing or switching to English.`;

  return `${baseScenario}\n\n${lvl.calibration}\n\n${correctionRule}`;
}

function downsampleTo16kInt16(float32, sourceRate) {
  if (sourceRate === INPUT_SAMPLE_RATE) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = sourceRate / INPUT_SAMPLE_RATE;
  const newLen = Math.max(1, Math.floor(float32.length / ratio));
  const out = new Int16Array(newLen);
  let offset = 0;
  for (let i = 0; i < newLen; i++) {
    const nextOffset = Math.min(float32.length, Math.round((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = offset; j < nextOffset; j++) {
      sum += float32[j];
      count++;
    }
    const sample = count > 0 ? sum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    offset = nextOffset;
  }
  return out;
}

function int16ToBase64(int16) {
  const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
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
  for (let i = 0; i < int16.length; i++) f32[i] = int16[i] / 32768;
  return f32;
}

export class GeminiLiveChatSession {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.ws = null;
    this.connected = false;
    this.status = 'idle'; // idle | connecting | ready | thinking | speaking | error

    // Mic pipeline
    this.micStream = null;
    this.micCtx = null;
    this.micSource = null;
    this.micProcessor = null;
    this.micMode = 'handsfree'; // handsfree | ptt
    this.micMuted = false;
    this.pttHeld = false;

    // Speaker playback pipeline
    this.playCtx = null;
    this.playSources = [];
    this.nextPlayTime = 0;
    this.speakingTimer = null;
    this.aiResponding = false;

    // Active turn transcript accumulators
    this.curUserText = '';
    this.curAiText = '';
  }

  setStatus(next, detail = '') {
    this.status = next;
    this.cb.onStatus?.(next, detail);
  }

  async connect({ scenario, model = null, voice = null, coachMode = false, level = 'A1', micMode = 'handsfree', autoGreet = true } = {}) {
    this.disconnect();
    const cfg = getLiveConfig();
    const apiKey = cfg.apiKey;
    if (!apiKey) {
      this.setStatus('error', 'Missing Gemini API key');
      throw new Error('Missing Gemini API key');
    }

    const useModel = model || cfg.model || DEFAULT_LIVE_MODEL;
    const useVoice = voice || scenario?.voice || cfg.voice || DEFAULT_LIVE_VOICE;
    this.level = getCefrLevel(level).id;
    this.micMode = micMode;
    this.setStatus('connecting', useModel);

    // Prepare speaker AudioContext inside user gesture
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) {
      this.playCtx = new Ctx({ sampleRate: OUTPUT_SAMPLE_RATE });
      if (this.playCtx.state === 'suspended') {
        await this.playCtx.resume().catch(() => {});
      }
    }

    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS_BASE}?key=${encodeURIComponent(apiKey)}`);
      this.ws = ws;
      let resolved = false;

      const setupTimeout = setTimeout(() => {
        if (!resolved) {
          resolved = true;
          this.disconnect();
          const err = new Error('Live Chat connection timed out');
          this.setStatus('error', err.message);
          reject(err);
        }
      }, 14000);

      ws.onopen = () => {
        const generationConfig = {
          responseModalities: ['AUDIO'],
          temperature: 0.65,
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: useVoice } },
          },
        };
        if (useModel.includes('extended-thinking')) {
          generationConfig.thinkingConfig = { thinkingLevel: 'low' };
        }

        ws.send(
          JSON.stringify({
            setup: {
              model: useModel,
              generationConfig,
              systemInstruction: {
                parts: [{ text: buildLiveChatSystemInstruction({ scenario, coachMode, level: this.level }) }],
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
            },
          })
        );
      };

      ws.onmessage = async (ev) => {
        try {
          const raw = typeof ev.data === 'string' ? ev.data : await ev.data.text();
          const msg = JSON.parse(raw);

          if (msg.setupComplete) {
            clearTimeout(setupTimeout);
            this.connected = true;
            this.setStatus('ready', useModel);
            if (!resolved) {
              resolved = true;
              resolve({ model: useModel, voice: useVoice });
            }
            if (autoGreet) {
              this.sendTextPrompt(
                `Start the conversation now with a natural German greeting calibrated to CEFR ${this.level} level appropriate to our scene.`,
                { hidden: true }
              );
            }
            return;
          }

          if (msg.interactionStatus === 'IN_PROGRESS') {
            this.setStatus('thinking');
          }

          const sc = msg.serverContent;
          if (!sc) return;

          if (sc.interrupted) {
            this.clearPlaybackQueue();
            this.flushAiTranscript();
            this.setStatus('ready');
            return;
          }

          if (sc.inputTranscription?.text) {
            this.curUserText += sc.inputTranscription.text;
            this.cb.onUserInterim?.(this.curUserText.trim());
          }

          if (sc.outputTranscription?.text) {
            // Once AI begins answering, finalize any pending user speech transcript
            this.flushUserTranscript();
            this.curAiText += sc.outputTranscription.text;
            this.cb.onAiInterim?.(this.curAiText.trim());
          }

          const parts = sc.modelTurn?.parts;
          if (Array.isArray(parts)) {
            for (const part of parts) {
              if (part?.inlineData?.data) {
                this.flushUserTranscript();
                this.enqueuePcmBase64(part.inlineData.data);
              }
            }
          }

          if (sc.turnComplete) {
            this.flushUserTranscript();
            this.flushAiTranscript();
            this.scheduleReadyAfterDrain();
          }
        } catch (err) {
          console.error('[LiveChat] message parse error:', err);
        }
      };

      ws.onerror = () => {
        clearTimeout(setupTimeout);
        if (!resolved) {
          resolved = true;
          const err = new Error(`WebSocket error on ${useModel}`);
          this.setStatus('error', err.message);
          reject(err);
        } else {
          this.setStatus('error', 'Connection error');
        }
      };

      ws.onclose = (ev) => {
        clearTimeout(setupTimeout);
        const wasConnected = this.connected;
        this.connected = false;
        this.stopMic();
        this.clearPlaybackQueue();
        if (!resolved) {
          resolved = true;
          const err = new Error(`Connection closed (${ev.code}${ev.reason ? `: ${ev.reason}` : ''})`);
          this.setStatus('error', err.message);
          reject(err);
        } else if (wasConnected) {
          this.setStatus('idle', ev.reason || 'Disconnected');
          this.cb.onClose?.(ev);
        }
      };
    });
  }

  flushUserTranscript() {
    const t = this.curUserText.trim();
    if (t) {
      this.curUserText = '';
      this.cb.onUserMessage?.(t);
    }
  }

  flushAiTranscript() {
    const t = this.curAiText.trim();
    if (t) {
      this.curAiText = '';
      this.cb.onAiMessage?.(t);
    }
  }

  enqueuePcmBase64(b64) {
    if (!this.playCtx) return;
    if (this.playCtx.state === 'suspended') {
      this.playCtx.resume().catch(() => {});
    }
    const int16 = base64ToInt16(b64);
    if (!int16.length) return;
    const f32 = int16ToFloat32(int16);
    const buf = this.playCtx.createBuffer(1, f32.length, OUTPUT_SAMPLE_RATE);
    buf.copyToChannel(f32, 0);

    const src = this.playCtx.createBufferSource();
    src.buffer = buf;
    src.connect(this.playCtx.destination);
    this.playSources.push(src);
    src.onended = () => {
      this.playSources = this.playSources.filter((s) => s !== src);
    };

    const now = this.playCtx.currentTime;
    if (this.nextPlayTime < now + 0.02) {
      this.nextPlayTime = now + 0.03;
    }
    src.start(this.nextPlayTime);
    this.nextPlayTime += buf.duration;

    // Auto-mute mic while AI is speaking to prevent speaker echo
    this.aiResponding = true;
    this.cb.onMicLevel?.(0);

    if (this.status !== 'speaking') {
      this.setStatus('speaking');
    }
  }

  scheduleReadyAfterDrain() {
    if (this.speakingTimer) clearTimeout(this.speakingTimer);
    const remainMs = this.playCtx
      ? Math.max(220, Math.ceil((this.nextPlayTime - this.playCtx.currentTime) * 1000) + 220)
      : 220;
    this.speakingTimer = setTimeout(() => {
      this.aiResponding = false;
      if (this.connected && this.status === 'speaking') {
        this.setStatus('ready');
      }
    }, remainMs);
  }

  clearPlaybackQueue() {
    this.aiResponding = false;
    if (this.speakingTimer) {
      clearTimeout(this.speakingTimer);
      this.speakingTimer = null;
    }
    for (const s of this.playSources) {
      try { s.stop(); } catch (e) {}
      try { s.disconnect(); } catch (e) {}
    }
    this.playSources = [];
    this.nextPlayTime = 0;
  }

  async startMic() {
    if (this.micStream) return true;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone API not available in this browser');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    this.micStream = stream;

    const Ctx = window.AudioContext || window.webkitAudioContext;
    const micCtx = new Ctx();
    this.micCtx = micCtx;
    if (micCtx.state === 'suspended') {
      await micCtx.resume().catch(() => {});
    }

    const source = micCtx.createMediaStreamSource(stream);
    const processor = micCtx.createScriptProcessor(4096, 1, 1);
    this.micSource = source;
    this.micProcessor = processor;

    processor.onaudioprocess = (ev) => {
      if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const aiAutoMuted = this.aiResponding || this.status === 'speaking' || this.playSources.length > 0;
      const shouldSend =
        !aiAutoMuted &&
        (this.micMode === 'handsfree' ? !this.micMuted : this.pttHeld && !this.micMuted);
      const input = ev.inputBuffer.getChannelData(0);

      // Compute RMS level for live UI meter
      let sumSq = 0;
      for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
      const rms = Math.sqrt(sumSq / input.length);
      this.cb.onMicLevel?.(shouldSend ? Math.min(1, rms * 5.5) : 0);

      if (!shouldSend) return;

      const pcm16 = downsampleTo16kInt16(input, micCtx.sampleRate);
      const b64 = int16ToBase64(pcm16);
      this.ws.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              data: b64,
              mimeType: 'audio/pcm;rate=16000',
            },
          },
        })
      );
    };

    source.connect(processor);
    // Keep node active with silent output path
    const silentGain = micCtx.createGain();
    silentGain.gain.value = 0;
    processor.connect(silentGain);
    silentGain.connect(micCtx.destination);
    return true;
  }

  stopMic() {
    this.pttHeld = false;
    this.cb.onMicLevel?.(0);
    try { this.micProcessor?.disconnect(); } catch (e) {}
    try { this.micSource?.disconnect(); } catch (e) {}
    try { this.micCtx?.close(); } catch (e) {}
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => {
        try { t.stop(); } catch (e) {}
      });
    }
    this.micProcessor = null;
    this.micSource = null;
    this.micCtx = null;
    this.micStream = null;
  }

  setMicMode(mode) {
    this.micMode = mode === 'ptt' ? 'ptt' : 'handsfree';
    this.pttHeld = false;
  }

  setMuted(muted) {
    this.micMuted = Boolean(muted);
    if (this.micMuted) this.cb.onMicLevel?.(0);
  }

  beginPushToTalk() {
    if (!this.connected) return;
    // Barge-in: stop AI audio immediately when user starts talking
    this.clearPlaybackQueue();
    this.pttHeld = true;
  }

  endPushToTalk() {
    if (!this.pttHeld) return;
    this.pttHeld = false;
    this.cb.onMicLevel?.(0);
    if (this.connected && this.ws && this.ws.readyState === WebSocket.OPEN) {
      // Hybrid VAD signal for instant zero-latency reply
      this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
      this.setStatus('thinking');
    }
  }

  sendTextPrompt(text, { hidden = false } = {}) {
    const clean = String(text || '').trim();
    if (!clean || !this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this.clearPlaybackQueue();
    if (!hidden) {
      this.cb.onUserMessage?.(clean);
    }
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: 'user', parts: [{ text: clean }] }],
          turnComplete: true,
        },
      })
    );
    this.setStatus('thinking');
    return true;
  }

  requestSessionFeedback(level = null) {
    const lvl = getCefrLevel(level || this.level || 'A1').id;
    return this.sendTextPrompt(
      `Please pause the conversation and give me a brief, encouraging Goethe ${lvl} speaking review in English: 1) what I did well, 2) 2-3 specific German grammar or vocabulary improvements from our conversation (with the corrected ${lvl} German phrases), and 3) a quick CEFR ${lvl} readiness note. Keep it concise.`,
      { hidden: true }
    );
  }

  disconnect() {
    this.connected = false;
    this.stopMic();
    this.clearPlaybackQueue();
    this.curUserText = '';
    this.curAiText = '';
    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
          this.ws.close();
        }
      } catch (e) {}
      this.ws = null;
    }
    if (this.playCtx) {
      try { this.playCtx.close(); } catch (e) {}
      this.playCtx = null;
    }
    this.setStatus('idle');
  }
}
