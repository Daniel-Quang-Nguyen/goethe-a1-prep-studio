/* ==========================================================================
   Goethe A1 Studio v4 — Procedural Web Audio Soundscapes & Micro-SFX
   Zero external audio files; gracefully guarded for headless/silent environments.
   ========================================================================== */

import { getState, updateState } from './state.js';
import { setSoundPillStatus } from './tts.js';

export const SOUNDSCAPES = [
  { id: 'off', label: 'Off' },
  { id: 'rain', label: 'Soft Rain' },
  { id: 'library', label: 'Quiet Study' },
  { id: 'cafe', label: 'Café Murmur' },
  { id: 'lofi', label: 'Warm Drone' },
];

let ctx = null;
let sfxMuted = false;
let activeNodes = [];
let activeGain = null;

function ensureCtx() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC) return null;
  try {
    ctx = new AC();
    return ctx;
  } catch (e) {
    return null;
  }
}

export function playSfx(kind) {
  if (sfxMuted) return;
  const ac = ensureCtx();
  if (!ac) return;
  try {
    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.connect(g);
    g.connect(ac.destination);

    if (kind === 'correct' || kind === 'mastered') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(kind === 'mastered' ? 587 : 523, now);
      osc.frequency.exponentialRampToValueAtTime(kind === 'mastered' ? 880 : 659, now + 0.11);
      g.gain.setValueAtTime(0.05, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.start(now);
      osc.stop(now + 0.23);
    } else if (kind === 'wrong') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(165, now + 0.14);
      g.gain.setValueAtTime(0.045, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.start(now);
      osc.stop(now + 0.19);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, now);
      g.gain.setValueAtTime(0.025, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.start(now);
      osc.stop(now + 0.07);
    }
  } catch (e) {}
}

export function stopSoundscape() {
  activeNodes.forEach((n) => {
    try { if (typeof n.stop === 'function') n.stop(); } catch (e) {}
    try { n.disconnect(); } catch (e) {}
  });
  activeNodes = [];
  activeGain = null;
  updateState((s) => { s.v2.soundscape = 'off'; });
  setSoundPillStatus('');
}

export function setSoundscape(mode) {
  stopSoundscape();
  if (!mode || mode === 'off') return 'off';

  const ac = ensureCtx();
  const vol = getState().v2?.soundVolume ?? 0.32;
  updateState((s) => { s.v2.soundscape = mode; });

  const info = SOUNDSCAPES.find((x) => x.id === mode);
  setSoundPillStatus(info ? info.label : mode);

  if (!ac) return mode;
  try {
    const master = ac.createGain();
    master.gain.value = vol * 0.16;
    master.connect(ac.destination);
    activeGain = master;
    activeNodes.push(master);

    if (mode === 'lofi') {
      [110, 164.81, 220].forEach((freq) => {
        const osc = ac.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const g = ac.createGain();
        g.gain.value = 0.25;
        osc.connect(g);
        g.connect(master);
        osc.start();
        activeNodes.push(osc, g);
      });
    } else {
      const bufferSize = ac.sampleRate * 2;
      const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = data[i];
      }
      const noise = ac.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = mode === 'rain' ? 1100 : mode === 'cafe' ? 620 : 380;

      noise.connect(filter);
      filter.connect(master);
      noise.start();
      activeNodes.push(noise, filter);
    }
  } catch (e) {}
  return mode;
}

export function setSoundVolume(val) {
  const clamped = Math.max(0, Math.min(1, Number(val)));
  updateState((s) => { s.v2.soundVolume = clamped; });
  if (activeGain && ctx) {
    try { activeGain.gain.setTargetAtTime(clamped * 0.16, ctx.currentTime, 0.05); } catch (e) {}
  }
}

if (typeof window !== 'undefined') {
  window.__stopStudioSoundscape = stopSoundscape;
}
