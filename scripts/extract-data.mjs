#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const root = process.cwd();
const htmlPath = path.join(root, 'index.html');
const dataDir = path.join(root, 'data');

fs.mkdirSync(dataDir, { recursive: true });

const html = fs.readFileSync(htmlPath, 'utf8');
const lines = html.split(/\r?\n/);

function extractBalancedDecl(anchorRegex, startHintLine = 0) {
  let startLineIdx = -1;
  for (let i = startHintLine; i < lines.length; i++) {
    if (anchorRegex.test(lines[i])) {
      startLineIdx = i;
      break;
    }
  }
  if (startLineIdx < 0) {
    throw new Error(`Could not find anchor: ${anchorRegex}`);
  }

  // Find opening { or [ on startLineIdx
  const firstLine = lines[startLineIdx];
  const eqIdx = firstLine.indexOf('=');
  if (eqIdx < 0) throw new Error(`No '=' on line ${startLineIdx + 1}`);

  let rawLines = [firstLine.slice(eqIdx + 1)];
  let depth = 0;
  let inStr = false;
  let strChar = '';
  let escaped = false;
  let started = false;

  for (let i = startLineIdx; i < lines.length; i++) {
    const chunk = i === startLineIdx ? firstLine.slice(eqIdx + 1) : lines[i];
    if (i > startLineIdx) rawLines.push(chunk);

    for (let c = 0; c < chunk.length; c++) {
      const ch = chunk[c];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (inStr) {
        if (ch === '\\') escaped = true;
        else if (ch === strChar) inStr = false;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        inStr = true;
        strChar = ch;
        continue;
      }
      if (ch === '/' && chunk[c + 1] === '/') break; // line comment
      if (ch === '{' || ch === '[') {
        depth++;
        started = true;
      } else if (ch === '}' || ch === ']') {
        depth--;
        if (started && depth === 0) {
          // Trim trailing semicolon after closing bracket on last line
          const joined = rawLines.join('\n').trim().replace(/;\s*$/, '');
          return vm.runInNewContext(`(${joined})`, Object.create(null));
        }
      }
    }
  }
  throw new Error(`Unbalanced declaration for ${anchorRegex}`);
}

function extractHtmlBlock(startMarkerRegex, endLineAnchorRegex) {
  let startIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (startMarkerRegex.test(lines[i])) {
      startIdx = i;
      break;
    }
  }
  if (startIdx < 0) throw new Error(`HTML start not found: ${startMarkerRegex}`);
  let endIdx = -1;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (endLineAnchorRegex.test(lines[i])) {
      endIdx = i;
      break;
    }
  }
  if (endIdx < 0) throw new Error(`HTML end not found: ${endLineAnchorRegex}`);
  return lines.slice(startIdx, endIdx).join('\n');
}

function sanitizeReferenceHtml(raw) {
  return raw
    // Map legacy hex utility classes to semantic CSS variables (no hardcoded white/linen/purple)
    .replaceAll('bg-[#ffffff]', 'bg-[var(--card)]')
    .replaceAll('bg-[#faf9f5]', 'bg-[var(--surface)]')
    .replaceAll('bg-[#f7f6f2]', 'bg-[var(--bg)]')
    .replaceAll('border-[#e7e4dc]', 'border-[var(--line)]')
    .replaceAll('text-[#1f1d1a]', 'text-[var(--ink)]')
    .replaceAll('text-[#524b45]', 'text-[var(--ink-secondary)]')
    .replaceAll('text-[#736b63]', 'text-[var(--muted)]')
    .replaceAll('text-[#8c827a]', 'text-[var(--muted)]')
    .replaceAll('text-[#433428]', 'text-[var(--action)]')
    .replaceAll('bg-[#433428]', 'bg-[var(--action)]')
    // Replace any violet/purple Tailwind classes with cobalt/teal/amber (zero violet rule)
    .replace(/purple-\d+|violet-\d+|indigo-\d+/g, (m) => {
      if (m.startsWith('purple')) return m.replace('purple', 'teal');
      if (m.startsWith('violet')) return m.replace('violet', 'sky');
      return m.replace('indigo', 'blue');
    })
    // Strip leading emojis and raw pictographics cleanly while keeping German/English text intact
    .replace(/<span class="text-2xl">[^<]*<\/span>/g, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '');
}

console.log('Extracting datasets from index.html...');

const sections = extractBalancedDecl(/^\s*const SECTIONS_DATA\s*=/, 5400);
const generalVocab = extractBalancedDecl(/^\s*const GENERAL_VOCAB_DATA\s*=/, 5400);
const examHoeren = extractBalancedDecl(/^\s*const EXAM_HOEREN_DATA\s*=/, 5400);
const examLesen = extractBalancedDecl(/^\s*const EXAM_LESEN_DATA\s*=/, 5400);
const examSchreiben = extractBalancedDecl(/^\s*const EXAM_SCHREIBEN_DATA\s*=/, 5400);
const examSprechen = extractBalancedDecl(/^\s*const EXAM_SPRECHEN_DATA\s*=/, 5400);
const rawGrammarTopics = extractBalancedDecl(/^\s*const GRAMMAR_TOPICS\s*=/, 5400);
function sanitizeBlueprintHtml(s) {
  if (!s) return s;
  return String(s)
    .replaceAll('bg-[#faf9f5]', 'bg-[var(--background)]')
    .replaceAll('bg-[#edf4ed]', 'bg-emerald-500/10')
    .replaceAll('bg-white', 'bg-[var(--card)]')
    .replaceAll('border-[#e7e4dc]', 'border-[var(--border)]')
    .replaceAll('border-[#d8e7d8]', 'border-[var(--border)]')
    .replaceAll('divide-[#e7e4dc]', 'divide-[var(--border)]')
    .replaceAll('text-[#1f1d1a]', 'text-[var(--foreground)]')
    .replaceAll('text-[#736b63]', 'text-[var(--muted-foreground)]')
    .replaceAll('text-[#2563eb]', 'text-[var(--accent)]')
    .replaceAll('text-[#b25e3b]', 'text-[var(--warning)]')
    .replaceAll('text-[#2d6a4f]', 'text-[var(--success)]')
    .replace(/text-purple-\d+|bg-purple-\d+/g, (m) => m.replace('purple', 'teal'))
    .replace(/[\p{Extended_Pictographic}\uFE0F]/gu, '');
}
const grammarTopics = rawGrammarTopics.map((t) => {
  if (!t.blueprint) return t;
  return {
    ...t,
    blueprint: {
      ...t.blueprint,
      anchorBadges: Array.isArray(t.blueprint.anchorBadges)
        ? t.blueprint.anchorBadges.map((b) => ({ ...b, color: b.color === 'purple' ? 'teal' : b.color }))
        : t.blueprint.anchorBadges,
      visualTable: sanitizeBlueprintHtml(t.blueprint.visualTable),
      a1Pillars: sanitizeBlueprintHtml(t.blueprint.a1Pillars),
    },
  };
});
const errorHunter = extractBalancedDecl(/^\s*const ERROR_HUNTER_DATA\s*=/, 5400);
const rawCaseTransformer = extractBalancedDecl(/^\s*window\.CASE_TRANSFORMER_DATA\s*=/, 5400);
// Replace legacy violet Dativ hexes with CSS semantic tokens (zero violet rule)
const caseColorMap = {
  nominativ: { color: 'var(--case-nom)', badgeBg: 'var(--case-nom-soft)', badgeText: 'var(--case-nom)' },
  akkusativ: { color: 'var(--case-akk)', badgeBg: 'var(--case-akk-soft)', badgeText: 'var(--case-akk)' },
  dativ:     { color: 'var(--case-dat)', badgeBg: 'var(--case-dat-soft)', badgeText: 'var(--case-dat)' },
};
const caseTransformer = {
  ...rawCaseTransformer,
  cases: rawCaseTransformer.cases.map((c) => ({
    ...c,
    ...(caseColorMap[c.id] || {}),
  })),
};
const sim = extractBalancedDecl(/^\s*const SIM_DATA\s*=/, 5400);
const quiz = extractBalancedDecl(/^\s*const QUIZ_DATA\s*=/, 5400);
const puzzles = extractBalancedDecl(/^\s*const PUZZLES_DATA\s*=/, 5400);
const articles = extractBalancedDecl(/^\s*const ARTICLES_DATA\s*=/, 5400);
const flashcards = extractBalancedDecl(/^\s*const FLASHCARD_DATA\s*=/, 5400);

const dialogueNotes = extractBalancedDecl(/^\s*const DIALOGUE_NOTES\s*=/, 6000);
const examKeywordMesh = extractBalancedDecl(/^\s*const EXAM_KEYWORD_MESH\s*=/, 6800);
const glossDict = extractBalancedDecl(/^\s*const A1_GLOSS_DICT\s*=/, 9000);

const ranks = extractBalancedDecl(/^\s*const RANKS\s*=/, 12000);
const expressStations = extractBalancedDecl(/^\s*const EXPRESS_STATIONS\s*=/, 12000);
const mysteryDrops = extractBalancedDecl(/^\s*const MYSTERY_DROPS\s*=/, 12000);
const trophies = extractBalancedDecl(/^\s*const TROPHIES\s*=/, 12000);
const starterTraps = extractBalancedDecl(/^\s*const STARTER_TRAPS\s*=/, 12000);
const dictation = extractBalancedDecl(/^\s*const DICTATION_ITEMS\s*=/, 13200);
const rawScenes = extractBalancedDecl(/^\s*const SCENES\s*=/, 13380);
const quests = extractBalancedDecl(/^\s*const QUESTS\s*=/, 13480);

// Convert function huntFilter to serializable huntGender + clean legacy font refs in SVG
const scenes = rawScenes.map((s) => {
  let huntGender = 'die';
  if (typeof s.huntFilter === 'function') {
    const src = s.huntFilter.toString();
    const gm = src.match(/['"](der|die|das)['"]/);
    if (gm) huntGender = gm[1];
  }
  const { huntFilter, ...rest } = s;
  return {
    ...rest,
    huntGender,
    svgBg: String(s.svgBg || '')
      .replaceAll('Newsreader,Georgia,serif', 'var(--font-display)')
      .replaceAll('var(--primary)', 'var(--action)')
      .replaceAll('var(--primary-foreground)', 'var(--action-ink)')
      .replaceAll('var(--card)', 'var(--surface-raised)')
      .replaceAll('var(--muted)', 'var(--surface)')
      .replaceAll('var(--border)', 'var(--line)')
      .replaceAll('var(--accent-bg)', 'var(--info-soft)')
      .replaceAll('var(--accent)', 'var(--info)')
      .replaceAll('var(--v2-gold)', 'var(--warning)')
      .replaceAll('var(--v2-die)', 'var(--gender-die)')
      .replaceAll('var(--success-bg)', 'var(--success-soft)')
      .replaceAll('var(--warning-bg)', 'var(--warning-soft)')
  };
});

const writeJson = (name, obj) => {
  const out = path.join(dataDir, name);
  fs.writeFileSync(out, JSON.stringify(obj), 'utf8');
  return Math.round(fs.statSync(out).size / 1024);
};

const stats = {
  'sections.json': [sections.length, writeJson('sections.json', sections)],
  'general-vocab.json': [generalVocab.length, writeJson('general-vocab.json', generalVocab)],
  'grammar-topics.json': [grammarTopics.length, writeJson('grammar-topics.json', grammarTopics)],
  'quiz.json': [quiz.length, writeJson('quiz.json', quiz)],
  'puzzles.json': [puzzles.length, writeJson('puzzles.json', puzzles)],
  'error-hunter.json': [errorHunter.length, writeJson('error-hunter.json', errorHunter)],
  'case-transformer.json': [caseTransformer.cases.length, writeJson('case-transformer.json', caseTransformer)],
  'articles.json': [articles.length, writeJson('articles.json', articles)],
  'flashcards.json': [flashcards.length, writeJson('flashcards.json', flashcards)],
  'exam.json': [examHoeren.length + examLesen.length + sim.length, writeJson('exam.json', {
    hoeren: examHoeren,
    lesen: examLesen,
    schreiben: examSchreiben,
    sprechen: examSprechen,
    sim,
    keywordMesh: examKeywordMesh,
  })],
  'dialogue-notes.json': [Object.keys(dialogueNotes).length, writeJson('dialogue-notes.json', dialogueNotes)],
  'extras.json': [dictation.length + scenes.length + quests.length, writeJson('extras.json', {
    glossDict,
    dictation,
    scenes,
    quests,
    ranks,
    trophies,
    expressStations,
    mysteryDrops,
    starterTraps,
  })],
};

// Extract Reference HTML (#prep-section + #grammar-section up to closing </section> of #grammar-section)
const refRaw = extractHtmlBlock(/<section id="prep-section"/, /^\s*<!-- Inspector sidebar merged/);
// Strip trailing wrapper closing tags (</div></section></main>) right before Inspector comment
const refCleaned = sanitizeReferenceHtml(
  refRaw
    .replace(/\s*<\/div>\s*<\/section>\s*<\/main>\s*$/s, '')
    .trim()
);
fs.writeFileSync(path.join(dataDir, 'reference.html'), `<div class="ref-content">\n${refCleaned}\n</div>\n`, 'utf8');

// Extract Print Cheat Sheet (#v2PrintSheet inner)
const printRaw = extractHtmlBlock(/<div id="v2PrintSheet"/, /^\s*<button type="button" id="bagScrollTop"/);
fs.writeFileSync(path.join(dataDir, 'print-sheet.html'), printRaw.trim() + '\n', 'utf8');

console.table(stats);
console.log('reference.html KB:', Math.round(fs.statSync(path.join(dataDir, 'reference.html')).size / 1024));
console.log('print-sheet.html KB:', Math.round(fs.statSync(path.join(dataDir, 'print-sheet.html')).size / 1024));

// Strict assertions matching plan requirements
const assertions = [
  ['sections', sections.length, 9],
  ['generalVocab', generalVocab.length, 120],
  ['examHoeren', examHoeren.length, 15],
  ['examLesen', examLesen.length, 15],
  ['grammarTopics', grammarTopics.length, 8],
  ['errorHunter', errorHunter.length, 28],
  ['sim', sim.length, 16],
  ['quiz', quiz.length, 235],
  ['puzzles', puzzles.length, 32],
  ['articles', articles.length, 160],
  ['flashcards', flashcards.length, 250],
];

for (const [label, actual, expected] of assertions) {
  if (actual !== expected) {
    throw new Error(`Count mismatch for ${label}: got ${actual}, expected ${expected}`);
  }
}
console.log('All extraction counts verified cleanly.');
