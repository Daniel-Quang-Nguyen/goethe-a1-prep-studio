/* ==========================================================================
   Goethe A1 Studio v4 — Dealt Quiet WebGL Hero Shader Controller
   Supports 5 vendored tasteskill quiet shaders over fx.js:
     - Home    : gradient-mesh
     - Grammar : fluted-glass
     - Vocab   : painterly-landscape
     - Exam    : grain-gradient
     - Review  : silk-folds
   Strictly enforces <= 1 live WebGL context and cleans up on unmount.
   ========================================================================== */

import { config as fxConfig } from '../../assets/taste/effects/fx.js';
import gradientMesh from '../../assets/taste/effects/gradient-mesh/effect.js';
import flutedGlass from '../../assets/taste/effects/fluted-glass/effect.js';
import painterlyLandscape from '../../assets/taste/effects/painterly-landscape/effect.js';
import grainGradient from '../../assets/taste/effects/grain-gradient/effect.js';
import silkFolds from '../../assets/taste/effects/silk-folds/effect.js';
import { icon } from './icons.js';

const EFFECTS = {
  'gradient-mesh': {
    mod: gradientMesh,
    seed: (isDark) => (isDark ? 42 : 19),
    params: (isDark) => ({
      speed: 0.055,
      lines: 8,
      warp: 0.58,
      relief: 0.46,
      softness: 0.62,
      joins: 1,
      angle: -14,
      tint: isDark ? 0.36 : 0.58,
      calm: 0.94,
      calmX: 0.25,
      calmY: 0.56,
    }),
  },
  'fluted-glass': {
    mod: flutedGlass,
    seed: (isDark) => (isDark ? 71 : 31),
    params: (isDark) => ({
      ribWidth: 26,
      angle: 6,
      distortion: 0.46,
      highlight: isDark ? 0.14 : 0.18,
      shadow: isDark ? 0.19 : 0.13,
      background: 0,
      blur: 0.18,
      speed: 0.038,
      clear: 0,
      calm: 0.84,
      calmX: 0.22,
      calmY: 0.5,
    }),
  },
  'painterly-landscape': {
    mod: painterlyLandscape,
    seed: (isDark) => (isDark ? 88 : 27),
    params: () => ({
      horizon: 0.48,
      slope: 19,
      side: 1,
      hillY: 0.25,
      blur: 0.62,
      brush: 0.54,
      grain: 0.024,
      drift: 0.03,
      calm: 0.96,
      calmX: 0.24,
      calmY: 0.64,
    }),
  },
  'grain-gradient': {
    mod: grainGradient,
    seed: (isDark) => (isDark ? 63 : 14),
    params: (isDark) => ({
      speed: 0.42,
      softness: 0.52,
      warp: 0.56,
      grain: 0.48,
      scatter: 0.48,
      tint: isDark ? 0.44 : 0.64,
      contrast: 0.52,
      calm: 0.86,
      calmX: 0.22,
      calmY: 0.5,
      grainMotion: 1,
    }),
  },
  'silk-folds': {
    mod: silkFolds,
    seed: (isDark) => (isDark ? 55 : 23),
    params: (isDark) => ({
      tone: 0,
      scale: 1.12,
      folds: 0.56,
      sheen: isDark ? 0.54 : 0.5,
      speed: 0.045,
      grain: 0.02,
      angle: 22,
      calm: 0.93,
      calmX: 0.23,
      calmY: 0.54,
    }),
  },
};

let activeInstance = null;
let activeEffectId = null;
let activeContainer = null;
let activeToken = 0;
let nextMountToken = 0;
let userPaused = false;
const pauseListeners = new Set();

function syncPausedHeroClass() {
  if (!activeContainer) return;
  const hero = activeContainer.closest('.home-hero, .studio-hero');
  if (hero) hero.classList.toggle('is-fx-paused', userPaused);
}

function notifyPauseListeners() {
  pauseListeners.forEach((fn) => {
    try { fn(userPaused); } catch (e) {}
  });
}

export function onShaderPauseChange(fn) {
  pauseListeners.add(fn);
  return () => pauseListeners.delete(fn);
}

function readLivePalette() {
  const cs = getComputedStyle(document.documentElement);
  const val = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    bg: val('--p-bg', '#ffffff'),
    surface: val('--p-surface', '#f3f3f3'),
    ink: val('--p-ink', '#232323'),
    muted: val('--p-muted', '#5c5c5c'),
    accent: val('--p-accent', '#a1ffcb'),
    accentInk: val('--p-accent-ink', '#112a1d'),
  };
}

export function destroyHeroShader(expectedToken = null) {
  if (expectedToken !== null && expectedToken !== activeToken) {
    return;
  }
  if (activeInstance) {
    try { activeInstance.destroy(); } catch (e) {}
    activeInstance = null;
  }
  activeEffectId = null;
  activeContainer = null;
  activeToken = 0;
}

export function isShaderPaused() {
  return userPaused;
}

export function toggleShaderPause() {
  userPaused = !userPaused;
  if (activeInstance) {
    try {
      if (userPaused) activeInstance.pause();
      else activeInstance.resume();
    } catch (e) {}
  }
  syncPausedHeroClass();
  notifyPauseListeners();
  return userPaused;
}

export function bindShaderPauseButton(btnEl) {
  if (!btnEl) return;
  const syncBtn = (paused) => {
    btnEl.innerHTML = icon(paused ? 'play' : 'pause', 13);
    btnEl.setAttribute('aria-label', paused ? 'Play background shader' : 'Pause background shader');
    btnEl.setAttribute('aria-pressed', String(paused));
  };
  syncBtn(userPaused);
  btnEl.onclick = () => {
    const paused = toggleShaderPause();
    syncBtn(paused);
  };
}

export function updateHeroShaderTheme(theme = 'light') {
  if (!activeInstance || !activeEffectId) return;
  const spec = EFFECTS[activeEffectId];
  if (!spec) return;
  const isDark = theme === 'dark';
  const palette = readLivePalette();
  try {
    if (typeof activeInstance.setPalette === 'function') {
      activeInstance.setPalette(palette);
    }
    if (typeof activeInstance.set === 'function') {
      activeInstance.set(spec.params(isDark));
    }
  } catch (e) {
    if (activeContainer) {
      mountHeroShader(activeContainer, theme, activeEffectId);
    }
  }
}

export function mountHeroShader(containerEl, theme = 'light', effectId = 'gradient-mesh') {
  destroyHeroShader();
  if (!containerEl) return null;

  const resolvedId = EFFECTS[effectId] ? effectId : 'gradient-mesh';
  const spec = EFFECTS[resolvedId];
  const token = ++nextMountToken;

  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  fxConfig.forceFallback = reduced;
  fxConfig.maxDpr = 1.25;

  const palette = readLivePalette();
  const isDark = theme === 'dark';
  activeEffectId = resolvedId;
  activeContainer = containerEl;
  activeToken = token;
  containerEl.setAttribute('data-fx-active', resolvedId);
  syncPausedHeroClass();

  try {
    activeInstance = spec.mod.mount(containerEl, {
      palette,
      seed: spec.seed(isDark),
      params: spec.params(isDark),
    });

    if (userPaused && activeInstance?.pause) {
      activeInstance.pause();
    }
  } catch (e) {
    containerEl.setAttribute('data-fx-fallback', 'error');
    containerEl.style.background = `radial-gradient(60% 70% at 85% 20%, var(--accent-soft), transparent 70%), var(--surface)`;
  }

  return {
    token,
    instance: activeInstance,
    destroy: () => destroyHeroShader(token),
  };
}
