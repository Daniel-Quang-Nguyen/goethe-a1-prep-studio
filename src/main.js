/* ==========================================================================
   Goethe A1 Studio v4 — Application Bootstrapper
   Initializes storage migration, collapsible rail, mobile dock,
   Command Palette (⌘K), Umlaut Dock, Audio Pill, and Studio Router.
   ========================================================================== */

import { migrateLegacyStorageIfNeeded } from './core/storage.js';
import {
  getState,
  subscribe,
  updateState,
  toggleTheme,
  setRailCollapsed,
  toggleZenMode,
} from './core/state.js';
import { initRouter, navigate, getRoute } from './core/router.js';
import { initUmlautDock } from './core/umlaut.js';
import { cycleTTSRate, renderAudioPill } from './core/tts.js';
import { openLiveVoiceModal } from './core/live-voice-modal.js';
import { updateHeroShaderTheme } from './core/shader.js';
import {
  openCommandPalette,
  isCommandPaletteOpen,
  registerCommandCallbacks,
} from './core/command-palette.js';
import { toast } from './core/toast.js';
import { icon } from './core/icons.js';

import { renderHome } from './studios/home.js';
import { renderGrammar } from './studios/grammar.js';
import { renderVocab } from './studios/vocab.js';
import { renderExam } from './studios/exam.js';
import { renderReview, openShortcutsModal } from './studios/review.js';
import { renderLive } from './studios/live.js';
import { startSmartSession } from './studios/smart-session.js';

const NAV_ITEMS = [
  { id: 'home', label: 'Home', route: '#/home', icon: 'home', shortcut: 'H' },
  { id: 'grammar', label: 'Grammar', route: '#/grammar/lab', icon: 'grammar', shortcut: '1' },
  { id: 'vocab', label: 'Vocab', route: '#/vocab/modules', icon: 'vocab', shortcut: '2' },
  { id: 'exam', label: 'Exam Hub', route: '#/exam/hoeren', icon: 'exam', shortcut: '3' },
  { id: 'review', label: 'Review', route: '#/review/mistakes', icon: 'review', shortcut: '4' },
  { id: 'live', label: 'Live Chatting', route: '#/live/roleplay', icon: 'mic', shortcut: '5' },
];

let activeController = null;
let activeStudioId = null;
let routeSeq = 0;

function unmountActive() {
  if (!activeController) return;
  try {
    if (typeof activeController === 'function') activeController();
    else if (typeof activeController.unmount === 'function') activeController.unmount();
  } catch (e) {}
  activeController = null;
  activeStudioId = null;
}

function renderRailAndMobile() {
  const s = getState();
  const route = getRoute();

  const rail = document.getElementById('studioRail');
  if (rail) {
    rail.innerHTML = `
      <div class="rail-top">
        <div class="rail-brand-row">
          <a href="#/home" class="brand-link" data-nav-link="#/home">
            <span class="brand-mark" aria-hidden="true">A1</span>
            <span class="brand-text">
              <span class="brand-name">Goethe Studio</span>
              <span class="brand-sub">Start Deutsch 1</span>
            </span>
          </a>
          <button type="button" id="btnRailCollapse" class="rail-collapse-btn" aria-label="Collapse or expand navigation rail" title="Toggle sidebar">
            ${icon('collapse', 16)}
          </button>
        </div>

        <button type="button" id="btnRailCmd" class="rail-cmd-btn" aria-label="Open command palette and search">
          <span class="rail-cmd-left">
            ${icon('search', 15)}
            <span class="rail-label">Search & Jump</span>
          </span>
          <span class="kbd-chip rail-kbd-hint">⌘K</span>
        </button>

        <nav class="rail-nav" aria-label="Primary studios">
          ${NAV_ITEMS.map(
            (n) => `
            <a href="${n.route}" class="rail-nav-item ${route.studio === n.id ? 'is-active' : ''}" data-nav-link="${n.route}" ${route.studio === n.id ? 'aria-current="page"' : ''}>
              <span class="rail-nav-left">
                ${icon(n.icon, 17)}
                <span class="rail-label">${n.label}</span>
              </span>
              <span class="rail-shortcut">${n.shortcut}</span>
            </a>
          `
          ).join('')}
        </nav>
      </div>

      <div class="rail-bottom">
        <div class="rail-metrics" title="Study Score and Streak">
          <span class="rail-metric">${icon('star', 14)} <span id="railScoreVal">${s.score || 0}</span></span>
          <span class="rail-metric">${icon('flame', 14)} <span id="railStreakVal">${s.streak || 0}d</span></span>
        </div>

        <div class="rail-utility-row">
          <button type="button" id="btnRailTheme" class="rail-icon-btn" title="Switch light or dark theme" aria-label="Toggle light or dark theme">
            ${icon(s.theme === 'dark' ? 'sun' : 'moon', 15)}
            <span class="rail-label">${s.theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          <button type="button" id="btnRailTts" class="rail-icon-btn" title="Cycle German speech rate" aria-label="Cycle speech rate">
            ${icon('volume', 15)}
            <span class="rail-label font-mono">${(s.ttsRate || 1.0).toFixed(1)}x</span>
          </button>
        </div>

        <div class="rail-utility-row">
          <button type="button" id="btnRailLiveVoice" class="rail-icon-btn" title="Gemini Live Voice Reader & Settings" aria-label="Open Gemini Live Voice Reader and Settings">
            ${icon('headphones', 15)}
            <span class="rail-label">Live AI</span>
          </button>
          <button type="button" id="btnRailZen" class="rail-icon-btn" aria-pressed="${s.zenMode}" title="Toggle Zen Focus Mode (Z)">
            ${icon('zen', 15)}
            <span class="rail-label">Zen</span>
          </button>
        </div>

        <div class="rail-utility-row">
          <button type="button" id="btnRailKeys" class="rail-icon-btn" title="Keyboard shortcuts (?)">
            ${icon('keyboard', 15)}
            <span class="rail-label">Keys</span>
          </button>
        </div>
      </div>
    `;

    rail.querySelector('#btnRailCollapse').onclick = () => setRailCollapsed(!getState().railCollapsed);
    rail.querySelector('#btnRailCmd').onclick = () => openCommandPalette();
    rail.querySelector('#btnRailTheme').onclick = () => toggleTheme();
    rail.querySelector('#btnRailTts').onclick = () => {
      const next = cycleTTSRate();
      toast(`German voice speed: ${next.toFixed(1)}x`);
    };
    rail.querySelector('#btnRailLiveVoice').onclick = () => openLiveVoiceModal();
    rail.querySelector('#btnRailZen').onclick = () => toggleZenMode();
    rail.querySelector('#btnRailKeys').onclick = () => openShortcutsModal();
  }

  const mobTop = document.getElementById('mobileTopBar');
  if (mobTop) {
    mobTop.innerHTML = `
      <a href="#/home" class="brand-link" style="padding:0">
        <span class="brand-mark" aria-hidden="true">A1</span>
        <span class="brand-name">Goethe Studio</span>
      </a>
      <div class="row-wrap">
        <button type="button" id="btnMobCmd" class="btn btn--sm btn--secondary" aria-label="Search">${icon('search', 15)}</button>
        <button type="button" id="btnMobTheme" class="btn btn--sm btn--secondary" aria-label="Toggle theme">${icon(s.theme === 'dark' ? 'sun' : 'moon', 15)}</button>
      </div>
    `;
    mobTop.querySelector('#btnMobCmd').onclick = () => openCommandPalette();
    mobTop.querySelector('#btnMobTheme').onclick = () => toggleTheme();
  }

  const mobDock = document.getElementById('mobileDock');
  if (mobDock) {
    mobDock.innerHTML = NAV_ITEMS.map(
      (n) => `
      <a href="${n.route}" class="mobile-dock__btn ${route.studio === n.id ? 'is-active' : ''}" ${route.studio === n.id ? 'aria-current="page"' : ''}>
        ${icon(n.icon, 17)}
        <span>${n.id === 'exam' ? 'Exam' : n.id === 'live' ? 'Live' : n.label}</span>
      </a>
    `
    ).join('');
  }
}

async function handleRoute(route) {
  const mySeq = ++routeSeq;

  if (route.studio !== 'home') {
    updateState((s) => { s.lastRoute = route.raw; });
  }

  renderRailAndMobile();
  const stage = document.getElementById('studioStage');
  if (!stage) return;

  // Seamless in-studio subtab swap: keeps the hero WebGL shader & FLIP tab indicator alive
  if (
    activeStudioId === route.studio &&
    activeController &&
    typeof activeController === 'object' &&
    typeof activeController.updateSub === 'function'
  ) {
    try {
      await activeController.updateSub(route.sub);
      return;
    } catch (err) {
      console.error('Subtab swap fallback:', err);
    }
  }

  unmountActive();
  const isStale = () => mySeq !== routeSeq;

  try {
    let ctrl = null;
    if (route.studio === 'home') ctrl = await renderHome(stage, { isStale });
    else if (route.studio === 'grammar') ctrl = await renderGrammar(stage, route.sub, { isStale });
    else if (route.studio === 'vocab') ctrl = await renderVocab(stage, route.sub, { isStale });
    else if (route.studio === 'exam') ctrl = await renderExam(stage, route.sub, { isStale });
    else if (route.studio === 'review') ctrl = await renderReview(stage, route.sub, { isStale });
    else if (route.studio === 'live') ctrl = await renderLive(stage, route.sub, { isStale });

    // If a newer route superseded this async render, clean it up without clobbering active studio
    if (isStale()) {
      try {
        if (typeof ctrl === 'function') ctrl();
        else if (ctrl && typeof ctrl.unmount === 'function') ctrl.unmount();
      } catch (e) {}
      return;
    }

    activeController = ctrl;
    activeStudioId = route.studio;
  } catch (err) {
    if (mySeq !== routeSeq) return;
    console.error('Studio render error:', err);
    stage.innerHTML = `
      <div class="card panel stack-sm">
        <h2 class="font-display">Unable to load studio</h2>
        <p class="text-muted">${String(err?.message || err)}</p>
        <div><a href="#/home" class="btn btn--primary btn--sm">Return Home</a></div>
      </div>
    `;
  }
}

function bindGlobalShortcuts() {
  document.addEventListener('keydown', (e) => {
    const inField = e.target && e.target.matches && e.target.matches('input,textarea,select,[contenteditable="true"]');

    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCommandPalette();
      return;
    }

    if (inField || isCommandPaletteOpen()) return;

    if (e.key === '/') {
      e.preventDefault();
      openCommandPalette();
    } else if (e.key.toLowerCase() === 'z' && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      toggleZenMode();
    } else if (e.key === '?') {
      e.preventDefault();
      openShortcutsModal();
    } else if (e.altKey) {
      if (e.key.toLowerCase() === 'h') { e.preventDefault(); navigate('#/home'); }
      else if (e.key === '1') { e.preventDefault(); navigate('#/grammar/lab'); }
      else if (e.key === '2') { e.preventDefault(); navigate('#/vocab/modules'); }
      else if (e.key === '3') { e.preventDefault(); navigate('#/exam/hoeren'); }
      else if (e.key === '4') { e.preventDefault(); navigate('#/review/mistakes'); }
      else if (e.key === '5') { e.preventDefault(); navigate('#/live/roleplay'); }
    } else if (getRoute().studio === 'home') {
      if (e.key === '1') navigate('#/grammar/lab');
      else if (e.key === '2') navigate('#/vocab/modules');
      else if (e.key === '3') navigate('#/exam/hoeren');
      else if (e.key === '4') navigate('#/review/mistakes');
      else if (e.key === '5') navigate('#/live/roleplay');
    }
  });
}

function boot() {
  const migrated = migrateLegacyStorageIfNeeded();
  const s = getState();

  if (s.theme === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
  document.body.classList.toggle('rail-collapsed', Boolean(s.railCollapsed));

  registerCommandCallbacks({
    onSmartSession: () => startSmartSession(),
    onShortcuts: () => openShortcutsModal(),
    onLiveVoice: () => openLiveVoiceModal(),
  });

  document.getElementById('zenExitBtn')?.addEventListener('click', () => toggleZenMode(false));

  initUmlautDock();
  renderAudioPill();
  bindGlobalShortcuts();

  let prevTheme = s.theme;
  subscribe((nextState) => {
    const scoreEl = document.getElementById('railScoreVal');
    const streakEl = document.getElementById('railStreakVal');
    if (scoreEl) scoreEl.textContent = String(nextState.score || 0);
    if (streakEl) streakEl.textContent = `${nextState.streak || 0}d`;

    if (nextState.theme !== prevTheme) {
      prevTheme = nextState.theme;
      renderRailAndMobile();
      updateHeroShaderTheme(nextState.theme);
    }
  });

  initRouter(handleRoute);

  if (migrated) {
    toast('Imported your existing Goethe A1 study progress cleanly.');
  }
}

boot();
