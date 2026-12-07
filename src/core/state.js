/* ==========================================================================
   Goethe A1 Studio v4 — Reactive Application Store, Leitner SRS & Readiness
   ========================================================================== */

import { safeGet, safeSet, safeGetJson, safeRemove, STORAGE_KEYS } from './storage.js';

export const SRS_INTERVALS_DAYS = [0, 1, 3, 7, 14, 30];

export const DEFAULT_RANKS = [
  { level: 1, xp: 0, title: 'Der Tourist', desc: 'Basic greetings, numbers & first steps', tier: 'Bronze' },
  { level: 2, xp: 250, title: 'Der Kaffeegast', desc: 'Ordering food & café survival', tier: 'Bronze' },
  { level: 3, xp: 600, title: 'Der Zugreisende', desc: 'Train platforms, times & tickets', tier: 'Bronze' },
  { level: 4, xp: 1200, title: 'Der Nachbar', desc: 'Apartments, furniture & daily routines', tier: 'Silver' },
  { level: 5, xp: 2000, title: 'Der Sprachschüler', desc: 'Present tense mastery & modal verbs', tier: 'Silver' },
  { level: 6, xp: 3200, title: 'Der Entdecker', desc: 'City directions & two-way prepositions', tier: 'Silver' },
  { level: 7, xp: 4800, title: 'Der Briefschreiber', desc: 'A1 formal & informal email fluency', tier: 'Gold' },
  { level: 8, xp: 6800, title: 'Der Prüfling', desc: 'Mock exam simulation readiness (>80%)', tier: 'Gold' },
  { level: 9, xp: 9200, title: 'Der Berliner', desc: 'Rapid-fire gender & syntax instinct', tier: 'Gold' },
  { level: 10, xp: 12500, title: 'Der Goethe Meister', desc: '100% A1 curriculum & Leitner mastery', tier: 'Gold' },
];

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function defaultState() {
  return {
    theme: safeGet(STORAGE_KEYS.THEME, 'light') === 'dark' ? 'dark' : 'light',
    zenMode: false,
    railCollapsed: safeGet(STORAGE_KEYS.RAIL, '0') === '1',
    score: 0,
    streak: 0,
    lastActiveDate: null,
    dailyGoal: 20,
    dailyCompleted: 0,
    dailyDate: todayIso(),
    ttsRate: 1.0,
    srs: [],
    mistakes: [],
    masteredIds: [],
    checkpoints: {
      currentGrammarTopicId: 'praesens',
      grammar: {},
      quiz: 0,
      article: 0,
      flashcard: 0,
      puzzle: 0,
      sim: 0,
      sectionVocab: {},
      generalVocab: 0,
      errorHunter: 0,
      dictation: 0,
    },
    examHub: {
      hoerenAnswers: {},
      lesenAnswers: {},
      schreibenFormAnswers: {},
      schreibenEmailText: '',
      schreibenFormScore: 0,
      schreibenEmailScore: 0,
      sprechenTeil1Score: 0,
      sprechenTeil2Score: 0,
      sprechenTeil3Score: 0,
    },
    v2: {
      xp: 0,
      trophies: [],
      dictSolved: [],
      puzzlesSolved: [],
      blitzBest: 0,
      soundscape: 'off',
      soundVolume: 0.32,
      hotspotsSeen: [],
      questsDone: [],
      dailyMetrics: { date: todayIso(), blitzCorrect: 0, reviewActs: 0, dictCorrect: 0, sceneTaps: 0, raceCorrect: 0, smartDone: 0 },
    },
    lastRoute: '#/grammar/lab',
  };
}

let state = loadInitialState();
const listeners = new Set();

function loadInitialState() {
  const base = defaultState();
  const saved = safeGetJson(STORAGE_KEYS.STATE, null);
  if (!saved || typeof saved !== 'object') return base;

  const merged = {
    ...base,
    ...saved,
    checkpoints: { ...base.checkpoints, ...(saved.checkpoints || {}) },
    examHub: { ...base.examHub, ...(saved.examHub || {}) },
    v2: {
      ...base.v2,
      ...(saved.v2 || {}),
      dailyMetrics: { ...base.v2.dailyMetrics, ...((saved.v2 && saved.v2.dailyMetrics) || {}) },
    },
  };

  // Reset daily counter if day changed
  const today = todayIso();
  if (merged.dailyDate !== today) {
    merged.dailyDate = today;
    merged.dailyCompleted = 0;
  }
  if (merged.v2.dailyMetrics.date !== today) {
    merged.v2.dailyMetrics = { date: today, blitzCorrect: 0, reviewActs: 0, dictCorrect: 0, sceneTaps: 0, raceCorrect: 0, smartDone: 0 };
  }

  // Check 48h streak timeout
  if (merged.lastActiveDate) {
    const t = new Date(merged.lastActiveDate).getTime();
    if (!Number.isNaN(t) && Date.now() - t > 48 * 3600 * 1000) {
      merged.streak = 0;
    }
  }
  return merged;
}

function persist() {
  const { theme, zenMode, railCollapsed, ...serializable } = state;
  safeSet(STORAGE_KEYS.STATE, serializable);
  safeSet(STORAGE_KEYS.THEME, state.theme);
  safeSet(STORAGE_KEYS.RAIL, state.railCollapsed ? '1' : '0');
}

function notify() {
  listeners.forEach((fn) => {
    try { fn(state); } catch (e) {}
  });
}

export function getState() {
  return state;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function updateState(mutator) {
  mutator(state);
  persist();
  notify();
}

export function setTheme(mode) {
  const next = mode === 'dark' ? 'dark' : 'light';
  state.theme = next;
  if (next === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
  else document.documentElement.removeAttribute('data-theme');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', next === 'dark' ? '#131514' : '#ffffff');
  persist();
  notify();
  return next;
}

export function toggleTheme() {
  return setTheme(state.theme === 'dark' ? 'light' : 'dark');
}

export function setRailCollapsed(flag) {
  state.railCollapsed = Boolean(flag);
  document.body.classList.toggle('rail-collapsed', state.railCollapsed);
  persist();
  notify();
}

export function toggleZenMode(force) {
  state.zenMode = typeof force === 'boolean' ? force : !state.zenMode;
  document.body.classList.toggle('is-zen', state.zenMode);
  notify();
  return state.zenMode;
}

export function addScore(pts = 5, bumpDaily = true) {
  const today = todayIso();
  if (state.dailyDate !== today) {
    state.dailyDate = today;
    state.dailyCompleted = 0;
  }
  const prevDay = state.lastActiveDate ? state.lastActiveDate.slice(0, 10) : null;
  if (prevDay !== today) {
    state.streak = Math.max(1, (state.streak || 0) + 1);
  }
  state.lastActiveDate = new Date().toISOString();
  state.score = Math.max(0, (state.score || 0) + pts);
  state.v2.xp = Math.max(0, (state.v2.xp || 0) + pts);
  if (bumpDaily) {
    state.dailyCompleted = (state.dailyCompleted || 0) + 1;
  }
  if (new Date().getHours() >= 22) {
    unlockTrophy('midnight');
  }
  persist();
  notify();
}

export function bumpDailyMetric(key, amount = 1) {
  const today = todayIso();
  if (state.v2.dailyMetrics.date !== today) {
    state.v2.dailyMetrics = { date: today, blitzCorrect: 0, reviewActs: 0, dictCorrect: 0, sceneTaps: 0, raceCorrect: 0, smartDone: 0 };
  }
  state.v2.dailyMetrics[key] = (state.v2.dailyMetrics[key] || 0) + amount;
  persist();
  notify();
}

export function updateSrs(itemOrId, wasCorrect) {
  const now = Date.now();
  const id = typeof itemOrId === 'object' && itemOrId ? String(itemOrId.id) : String(itemOrId);
  const meta = typeof itemOrId === 'object' && itemOrId ? itemOrId : { id };

  let rec = state.srs.find((x) => x.id === id);
  if (!rec) {
    rec = { id, box: 0, interval: 0, nextReview: now, metadata: meta };
    state.srs.push(rec);
  } else {
    rec.metadata = { ...(rec.metadata || {}), ...meta };
  }

  if (wasCorrect) {
    rec.box = Math.min((rec.box || 0) + 1, 5);
    rec.interval = SRS_INTERVALS_DAYS[rec.box] || 1;
    rec.nextReview = now + rec.interval * 86400000;
    rec.mastered = rec.box >= 4;
    if (rec.mastered && !state.masteredIds.includes(id)) {
      state.masteredIds.push(id);
    }
  } else {
    rec.box = 0;
    rec.interval = 0;
    rec.nextReview = now;
    rec.mastered = false;
    state.masteredIds = state.masteredIds.filter((x) => x !== id);
  }

  persist();
  notify();
  return rec;
}

export function recordMistake({ id, type = 'grammar', domain = 'grammar', topic = 'General', prompt = '', sentence = '', correct = '', wrong = '', rule = '' }) {
  const key = String(id || prompt.slice(0, 40));
  const existing = state.mistakes.find((m) => m.id === key);
  if (existing) {
    existing.count = (existing.count || 1) + 1;
    existing.wrong = wrong || existing.wrong;
    existing.updatedAt = Date.now();
  } else {
    state.mistakes.unshift({
      id: key,
      type,
      domain,
      topic,
      prompt,
      sentence,
      correct,
      wrong,
      rule,
      count: 1,
      updatedAt: Date.now(),
    });
  }
  updateSrs({ id: key, type, label: prompt || sentence, answer: correct, rule }, false);
}

export function resolveMistake(id) {
  state.mistakes = state.mistakes.filter((m) => m.id !== String(id));
  updateSrs({ id: String(id) }, true);
}

export function getDueSrsItems(now = Date.now()) {
  return state.srs.filter((x) => (x.nextReview || 0) <= now);
}

export function saveCheckpoint(key, value) {
  state.checkpoints[key] = value;
  persist();
}

export function unlockTrophy(id) {
  if (!state.v2.trophies.includes(id)) {
    state.v2.trophies.push(id);
    persist();
    notify();
    return true;
  }
  return false;
}

export function getCurrentRank(ranksList = DEFAULT_RANKS) {
  const xp = state.v2.xp || 0;
  let current = ranksList[0];
  let next = ranksList[1] || null;
  for (let i = 0; i < ranksList.length; i++) {
    if (xp >= ranksList[i].xp) {
      current = ranksList[i];
      next = ranksList[i + 1] || null;
    }
  }
  const pct = next ? Math.min(100, Math.round(((xp - current.xp) / Math.max(1, next.xp - current.xp)) * 100)) : 100;
  return { current, next, xp, pct };
}

export function computeExamBreakdown(examData = null) {
  const eh = state.examHub || {};
  let hCorrect = 0;
  let lCorrect = 0;
  if (examData?.hoeren) {
    examData.hoeren.forEach((q) => {
      if (eh.hoerenAnswers?.[q.id] === q.answer) hCorrect++;
    });
  } else {
    hCorrect = Object.keys(eh.hoerenAnswers || {}).length ? 0 : 0;
  }
  if (examData?.lesen) {
    examData.lesen.forEach((q) => {
      if (eh.lesenAnswers?.[q.id] === q.answer) lCorrect++;
    });
  }
  const hoeren = Math.round((hCorrect / 15) * 25);
  const lesen = Math.round((lCorrect / 15) * 25);
  const schreiben = Math.min(25, (eh.schreibenFormScore || 0) + (eh.schreibenEmailScore || 0));
  const sprechen = Math.min(25, (eh.sprechenTeil1Score || 0) + (eh.sprechenTeil2Score || 0) + (eh.sprechenTeil3Score || 0));
  const total = hoeren + lesen + schreiben + sprechen;
  return { hoeren, lesen, schreiben, sprechen, total, passed: total >= 60 };
}

export function computeReadiness(examData = null) {
  const gramCount = Object.keys(state.checkpoints.grammar || {}).length + (state.v2.puzzlesSolved?.length || 0);
  const grammarPct = Math.min(100, Math.round((gramCount / 16) * 100));

  const vocabSignals = (state.masteredIds?.length || 0) + (state.v2.dictSolved?.length || 0) + (state.v2.hotspotsSeen?.length || 0);
  const vocabPct = Math.min(100, Math.round((vocabSignals / 40) * 100));

  const exam = computeExamBreakdown(examData);
  const examPct = Math.min(100, exam.total);

  const srsTotal = state.srs.length;
  const due = getDueSrsItems().length;
  const srsPct = srsTotal === 0 ? Math.min(100, Math.round((state.dailyCompleted / Math.max(1, state.dailyGoal)) * 60)) : Math.min(100, Math.round(((srsTotal - due) / srsTotal) * 100));

  const overall = Math.round(grammarPct * 0.25 + vocabPct * 0.25 + examPct * 0.3 + srsPct * 0.2);
  if (overall >= 85 || examPct >= 90) unlockTrophy('flawless');
  return { overall, grammarPct, vocabPct, examPct, srsPct };
}

export function exportProgressJson() {
  return JSON.stringify({ version: 4, exportedAt: new Date().toISOString(), state }, null, 2);
}

export function importProgressJson(raw) {
  const parsed = JSON.parse(raw);
  const incoming = parsed?.state || parsed;
  if (!incoming || typeof incoming !== 'object') throw new Error('Invalid JSON payload');
  state = {
    ...defaultState(),
    ...incoming,
    theme: state.theme,
    checkpoints: { ...defaultState().checkpoints, ...(incoming.checkpoints || {}) },
    examHub: { ...defaultState().examHub, ...(incoming.examHub || {}) },
    v2: { ...defaultState().v2, ...(incoming.v2 || {}) },
  };
  persist();
  notify();
}

export function resetAllProgress() {
  const keepTheme = state.theme;
  const keepRail = state.railCollapsed;
  safeRemove(STORAGE_KEYS.STATE);
  state = defaultState();
  state.theme = keepTheme;
  state.railCollapsed = keepRail;
  persist();
  notify();
}
