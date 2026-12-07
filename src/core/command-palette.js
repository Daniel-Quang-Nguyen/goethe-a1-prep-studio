/* ==========================================================================
   Goethe A1 Studio v4 — Global ⌘K / Ctrl+K / '/' Command Palette
   Unified quick-switcher for routes, studio actions, and live A1 search.
   ========================================================================== */

import { navigate } from './router.js';
import { loadData } from './data.js';
import { getState, toggleTheme, toggleZenMode } from './state.js';
import { cycleTTSRate, speakGerman } from './tts.js';
import { icon, esc } from './icons.js';

let isOpen = false;
let searchIndex = null;
let selectedIdx = 0;
let currentResults = [];
let onSmartSessionCb = null;
let onShortcutsCb = null;
let onLiveVoiceCb = null;

const STATIC_COMMANDS = [
  { group: 'Studios', title: 'Home Launchpad', sub: 'Readiness gauge, daily target & smart session', route: '#/home', icon: 'home' },
  { group: 'Studios', title: 'Grammar Lab', sub: '8 core grammar topics & 235 A1 drills', route: '#/grammar/lab', icon: 'grammar' },
  { group: 'Studios', title: 'V2 Satzklammer', sub: '32 interactive German word-order puzzles', route: '#/grammar/v2', icon: 'layers' },
  { group: 'Studios', title: 'Case Explorer', sub: 'Nominativ, Akkusativ & Dativ matrix', route: '#/grammar/transformer', icon: 'sliders' },
  { group: 'Studios', title: 'Fehler finden (Error Hunter)', sub: '28 sentence error-spotting challenges', route: '#/grammar/hunter', icon: 'zap' },
  { group: 'Studios', title: 'Preposition Matrix', sub: 'Accusative, Dative & Wo/Wohin reference', route: '#/grammar/matrix', icon: 'map' },
  { group: 'Studios', title: '9 Vocabulary Modules', sub: 'Themed words, dialogues & spotlights', route: '#/vocab/modules', icon: 'vocab' },
  { group: 'Studios', title: '250 Everyday Sayings', sub: 'Interactive 3D flip flashcards', route: '#/vocab/flashcards', icon: 'layers' },
  { group: 'Studios', title: 'Noun Gender Drill (der / die / das)', sub: '160 essential A1 nouns with suffix clues', route: '#/vocab/articles', icon: 'grammar' },
  { group: 'Studios', title: '60s Gender Blitz', sub: 'Rapid-fire gender & meaning speed round', route: '#/vocab/blitz', icon: 'zap' },
  { group: 'Studios', title: 'Hör & Schreib Dictation', sub: 'Audio dictation with character-level diff', route: '#/vocab/dictation', icon: 'headphones' },
  { group: 'Studios', title: 'Living Germany', sub: 'Interactive SVG scenes & Goethe Quest', route: '#/vocab/living', icon: 'map' },
  { group: 'Studios', title: 'Exam Hub — Hören', sub: '15 listening tasks & trap autopsy', route: '#/exam/hoeren', icon: 'exam' },
  { group: 'Studios', title: 'Live Chatting — Roleplay', sub: 'Real-time voice A1 Café, Bahnhof, Arzt & Sprechen', route: '#/live/roleplay', icon: 'mic' },
  { group: 'Studios', title: 'Live Chatting — Free Talk Tutor', sub: 'Open German conversation with Gemini 4 Live', route: '#/live/free', icon: 'mic' },
  { group: 'Studios', title: 'Live Chatting — Ask About Chat', sub: 'Ask English grammar & vocab questions about your German chat', route: '#/live/ask', icon: 'sparkles' },
  { group: 'Studios', title: 'Exam Hub — Lesen', sub: '15 reading comprehension passages', route: '#/exam/lesen', icon: 'book' },
  { group: 'Studios', title: 'Exam Hub — Schreiben', sub: 'Teil 1 form & Teil 2 email composer', route: '#/exam/schreiben', icon: 'exam' },
  { group: 'Studios', title: 'Exam Hub — Sprechen', sub: 'Reflex race, topic cards & 16 oral sims', route: '#/exam/sprechen', icon: 'volume' },
  { group: 'Studios', title: 'Review — Mistake Bank', sub: 'Targeted weakness drills & starter traps', route: '#/review/mistakes', icon: 'review' },
  { group: 'Studios', title: 'Review — Leitner SRS Board', sub: '6-box spaced repetition queue', route: '#/review/srs', icon: 'layers' },
  { group: 'Studios', title: 'Review — Reference Library', sub: 'Complete A1 manual with live search', route: '#/review/reference', icon: 'book' },
  { group: 'Studios', title: 'Review — Control Center & Print', sub: 'Trophies, soundscapes, export & cheat sheet', route: '#/review/settings', icon: 'sliders' },
  { group: 'Actions', title: 'Start 10-Min Smart Session', sub: 'Mixed daily drill across all skills', action: 'smart', icon: 'sparkles' },
  { group: 'Actions', title: 'Toggle Light / Dark Theme', sub: 'Switch studio surface contrast', action: 'theme', icon: 'sun' },
  { group: 'Actions', title: 'Toggle Zen Focus Mode (Z)', sub: 'Hide rail and center workspace', action: 'zen', icon: 'zen' },
  { group: 'Actions', title: 'Cycle German TTS Speed', sub: '0.8x / 1.0x / 1.2x voice rate', action: 'tts', icon: 'volume' },
  { group: 'Actions', title: 'Gemini Live Voice Reader & Settings', sub: 'Read any German text verbatim or as dialogue · WAV export', action: 'liveVoice', icon: 'headphones' },
  { group: 'Actions', title: 'Keyboard Shortcuts (?)', sub: 'View all keyboard controls', action: 'shortcuts', icon: 'keyboard' },
];

async function ensureSearchIndex() {
  if (searchIndex) return searchIndex;
  const [articles, flashcards, topics] = await Promise.all([
    loadData('articles'),
    loadData('flashcards'),
    loadData('grammarTopics'),
  ]);
  const items = [];
  topics.forEach((t) => {
    items.push({
      group: 'Grammar Topic',
      title: t.title,
      sub: t.summary?.slice(0, 80) || 'A1 grammar rule',
      route: '#/grammar/lab',
      icon: 'grammar',
    });
  });
  articles.forEach((a) => {
    items.push({
      group: 'Noun Gender',
      title: `${a.gender} ${a.noun}`,
      sub: `${a.meaning} · Plural: ${a.plural}`,
      speak: `${a.gender} ${a.noun}`,
      route: '#/vocab/articles',
      icon: 'vocab',
    });
  });
  flashcards.forEach((f) => {
    items.push({
      group: '250 Sayings',
      title: f.phrase,
      sub: `${f.translation} · ${f.category}`,
      speak: f.phrase,
      route: '#/vocab/flashcards',
      icon: 'volume',
    });
  });
  searchIndex = items;
  return searchIndex;
}

export function registerCommandCallbacks({ onSmartSession, onShortcuts, onLiveVoice }) {
  onSmartSessionCb = onSmartSession;
  onShortcutsCb = onShortcuts;
  onLiveVoiceCb = onLiveVoice;
}

function executeItem(item) {
  closeCommandPalette();
  if (item.speak) speakGerman(item.speak);
  if (item.route) {
    navigate(item.route);
    return;
  }
  if (item.action === 'theme') toggleTheme();
  else if (item.action === 'zen') toggleZenMode();
  else if (item.action === 'tts') cycleTTSRate();
  else if (item.action === 'smart' && onSmartSessionCb) onSmartSessionCb();
  else if (item.action === 'shortcuts' && onShortcutsCb) onShortcutsCb();
  else if (item.action === 'liveVoice' && onLiveVoiceCb) onLiveVoiceCb();
}

function renderList(root, query = '') {
  const listEl = root.querySelector('#cmdList');
  if (!listEl) return;

  const q = query.trim().toLowerCase();
  const pool = q && searchIndex ? [...STATIC_COMMANDS, ...searchIndex] : STATIC_COMMANDS;
  currentResults = q
    ? pool.filter(
        (x) =>
          x.title.toLowerCase().includes(q) ||
          x.sub.toLowerCase().includes(q) ||
          x.group.toLowerCase().includes(q)
      ).slice(0, 24)
    : STATIC_COMMANDS;

  if (selectedIdx >= currentResults.length) selectedIdx = 0;

  if (!currentResults.length) {
    listEl.innerHTML = `<div class="panel--compact text-muted" style="text-align:center;font-size:13px">No matching German words, studios, or actions found for "${esc(query)}".</div>`;
    return;
  }

  listEl.innerHTML = currentResults
    .map(
      (item, idx) => `
      <button type="button" class="cmd-item" data-cmd-idx="${idx}" aria-selected="${idx === selectedIdx}">
        <div class="row-wrap" style="min-width:0;gap:10px">
          <span class="studio-icon-box" style="width:32px;height:32px">${icon(item.icon || 'sparkles', 15)}</span>
          <div style="min-width:0">
            <div class="cmd-item__title">${esc(item.title)}</div>
            <div class="cmd-item__sub">${esc(item.sub)}</div>
          </div>
        </div>
        <span class="kbd-chip">${esc(item.group)}</span>
      </button>
    `
    )
    .join('');

  listEl.querySelectorAll('[data-cmd-idx]').forEach((btn) => {
    btn.onclick = () => executeItem(currentResults[Number(btn.dataset.cmdIdx)]);
  });
}

export function closeCommandPalette() {
  isOpen = false;
  const root = document.getElementById('cmdPaletteRoot');
  if (root) root.innerHTML = '';
}

export function openCommandPalette() {
  if (isOpen) {
    closeCommandPalette();
    return;
  }
  isOpen = true;
  selectedIdx = 0;
  const root = document.getElementById('cmdPaletteRoot');
  if (!root) return;

  root.innerHTML = `
    <div class="overlay-backdrop" data-cmd-backdrop>
      <div class="cmd-panel" role="dialog" aria-modal="true" aria-label="Command palette and global search">
        <div class="cmd-input-row">
          ${icon('search', 18)}
          <input id="cmdSearchInput" data-german-input class="cmd-input" type="text" placeholder="Jump to studio, search 400+ German words & phrases, or run action..." autocomplete="off">
          <span class="kbd-chip">Esc</span>
        </div>
        <div id="cmdList" class="cmd-list"></div>
      </div>
    </div>
  `;

  const input = root.querySelector('#cmdSearchInput');
  const backdrop = root.querySelector('[data-cmd-backdrop]');
  renderList(root, '');
  input.focus();

  ensureSearchIndex().then(() => {
    if (isOpen && input.value.trim()) renderList(root, input.value);
  });

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeCommandPalette();
  });

  input.addEventListener('input', () => {
    selectedIdx = 0;
    renderList(root, input.value);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeCommandPalette();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIdx = currentResults.length ? (selectedIdx + 1) % currentResults.length : 0;
      renderList(root, input.value);
      root.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIdx = currentResults.length ? (selectedIdx - 1 + currentResults.length) % currentResults.length : 0;
      renderList(root, input.value);
      root.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && currentResults[selectedIdx]) {
      e.preventDefault();
      executeItem(currentResults[selectedIdx]);
    }
  });
}

export function isCommandPaletteOpen() {
  return isOpen;
}
