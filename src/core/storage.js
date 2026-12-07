/* ==========================================================================
   Goethe A1 Studio v4 — Safe Storage & One-Time Legacy Migration
   Isolated goethe_v4_* keys with in-memory fallback for restricted contexts.
   ========================================================================== */

const memStore = Object.create(null);

export const STORAGE_KEYS = {
  STATE: 'goethe_v4_state',
  THEME: 'goethe_v4_theme',
  RAIL: 'goethe_v4_rail_collapsed',
  MIGRATED: 'goethe_v4_migrated',
  GEMINI_KEY: 'goethe_v4_gemini_key',
  GEMINI_MODEL: 'goethe_v4_gemini_model',
  GEMINI_VOICE: 'goethe_v4_gemini_voice',
  TTS_ENGINE: 'goethe_v4_tts_engine',
};

export function safeGet(key, fallback = null) {
  if (Object.prototype.hasOwnProperty.call(memStore, key)) {
    return memStore[key];
  }
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(key);
      if (raw !== null && raw !== undefined) {
        memStore[key] = raw;
        return raw;
      }
    }
  } catch (e) {}
  return fallback;
}

export function safeSet(key, value) {
  const str = typeof value === 'string' ? value : JSON.stringify(value);
  memStore[key] = str;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, str);
    }
  } catch (e) {}
}

export function safeRemove(key) {
  delete memStore[key];
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
  } catch (e) {}
}

export function safeGetJson(key, fallback = null) {
  const raw = safeGet(key, null);
  if (!raw) return fallback;
  try {
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (e) {
    return fallback;
  }
}

/**
 * Non-destructive one-time import from index.html's legacy keys
 * into isolated goethe_v4_* keys on first launch.
 */
export function migrateLegacyStorageIfNeeded() {
  if (safeGet(STORAGE_KEYS.MIGRATED, null)) return false;

  const existingV4 = safeGetJson(STORAGE_KEYS.STATE, null);
  if (existingV4) {
    safeSet(STORAGE_KEYS.MIGRATED, '1');
    return false;
  }

  const legacyProgress = safeGetJson('goethe_a1_progress', null);
  const legacyV2 = safeGetJson('goethe_a1_v2_state', null);
  const legacyCheckpoints = safeGetJson('goethe_checkpoints', null);
  const legacyTheme = safeGet('goethe_a1_theme', null);
  const legacyScore = parseInt(safeGet('goethe_score', '0'), 10) || 0;
  const legacyStreak = parseInt(safeGet('goethe_streak', '0'), 10) || 0;
  const legacyLastActive = safeGet('lastActiveDate', null);

  if (legacyTheme === 'dark' || legacyTheme === 'light') {
    safeSet(STORAGE_KEYS.THEME, legacyTheme);
  }

  const hasLegacyData = Boolean(legacyProgress || legacyV2 || legacyScore > 0 || legacyStreak > 0);
  if (!hasLegacyData) {
    safeSet(STORAGE_KEYS.MIGRATED, '1');
    return false;
  }

  const p = legacyProgress || {};
  const v2 = legacyV2 || {};
  const cp = legacyCheckpoints || p.checkpoints || {};

  const migratedState = {
    score: typeof p.score === 'number' ? p.score : legacyScore,
    streak: typeof p.streak === 'number' ? p.streak : legacyStreak,
    lastActiveDate: legacyLastActive || null,
    dailyGoal: typeof p.dailyGoal === 'number' ? p.dailyGoal : 20,
    dailyCompleted: typeof p.dailyCompleted === 'number' ? p.dailyCompleted : 0,
    ttsRate: typeof p.ttsRate === 'number' ? p.ttsRate : 1.0,
    srs: Array.isArray(p.srs) ? p.srs : [],
    mistakes: Array.isArray(p.mistakes) ? p.mistakes : [],
    checkpoints: {
      currentGrammarTopicId: cp.currentGrammarTopicId || 'praesens',
      grammar: cp.grammar || {},
      quiz: cp.quiz || 0,
      article: cp.article || 0,
      flashcard: cp.flashcard || 0,
      puzzle: cp.puzzle || 0,
      sim: cp.sim || 0,
      sectionVocab: cp.sectionVocab || {},
      generalVocab: cp.generalVocab || 0,
      errorHunter: cp.errorHunter || 0,
      dictation: cp.dictation || 0,
    },
    examHub: p.examHub || null,
    v2: {
      xp: typeof v2.xp === 'number' ? v2.xp : (typeof p.score === 'number' ? p.score : 0),
      trophies: Array.isArray(v2.trophies) ? v2.trophies : [],
      dictSolved: Array.isArray(v2.dictSolved) ? v2.dictSolved : [],
      blitzBest: typeof v2.blitzBest === 'number' ? v2.blitzBest : 0,
      soundscape: v2.soundscape || 'off',
      soundVolume: typeof v2.soundVolume === 'number' ? v2.soundVolume : 0.32,
      hotspotsSeen: Array.isArray(v2.hotspotsSeen) ? v2.hotspotsSeen : [],
      questsDone: Array.isArray(v2.questsDone) ? v2.questsDone : [],
    },
  };

  safeSet(STORAGE_KEYS.STATE, migratedState);
  safeSet(STORAGE_KEYS.MIGRATED, '1');
  return true;
}
