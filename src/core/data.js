/* ==========================================================================
   Goethe A1 Studio v4 — Lazy Data & HTML Loader
   Fetches extracted JSON/HTML files on demand with promise deduplication.
   ========================================================================== */

const jsonCache = new Map();
const htmlCache = new Map();

const ENDPOINTS = {
  sections: 'data/sections.json',
  generalVocab: 'data/general-vocab.json',
  grammarTopics: 'data/grammar-topics.json',
  quiz: 'data/quiz.json',
  puzzles: 'data/puzzles.json',
  errorHunter: 'data/error-hunter.json',
  caseTransformer: 'data/case-transformer.json',
  articles: 'data/articles.json',
  flashcards: 'data/flashcards.json',
  exam: 'data/exam.json',
  dialogueNotes: 'data/dialogue-notes.json',
  extras: 'data/extras.json',
};

export function loadData(key) {
  const url = ENDPOINTS[key];
  if (!url) return Promise.reject(new Error(`Unknown dataset key: ${key}`));
  if (jsonCache.has(key)) return jsonCache.get(key);

  const p = fetch(url).then((res) => {
    if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
    return res.json();
  });
  jsonCache.set(key, p);
  return p;
}

export async function loadMany(keys) {
  const entries = await Promise.all(keys.map(async (k) => [k, await loadData(k)]));
  return Object.fromEntries(entries);
}

export function loadHtml(path) {
  if (htmlCache.has(path)) return htmlCache.get(path);
  const p = fetch(path).then((res) => {
    if (!res.ok) throw new Error(`Failed to fetch ${path}: ${res.status}`);
    return res.text();
  });
  htmlCache.set(path, p);
  return p;
}

export function getLoadedSync(key) {
  // Helper for Command Palette / synchronous checks if already fetched
  return jsonCache.get(key) || null;
}
