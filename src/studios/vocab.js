/* ==========================================================================
   Goethe A1 Studio v4 — Vocabulary & Immersion Studio
   Lobby-scale painterly-landscape WebGL Hero + Live Audio/Gender Visualizer,
   6 Views: 9 Thematic Modules, 250 Sayings (3D Flip + Directional Swipe),
   160 Noun Gender Drill, 60s Blitz (Circular SVG Countdown Ring),
   Hör & Schreib Dictation (Live Audio Waveform Card), Living Germany.
   ========================================================================== */

import { loadMany } from '../core/data.js';
import {
  getState,
  addScore,
  bumpDailyMetric,
  saveCheckpoint,
  updateSrs,
  recordMistake,
  unlockTrophy,
  updateState,
} from '../core/state.js';
import { navigate } from '../core/router.js';
import { mountHeroShader, bindShaderPauseButton, isShaderPaused } from '../core/shader.js';
import { initTabIndicator, animateHeroEntrance, animatePaneIn } from '../core/motion.js';
import { speakGerman, onTTSState, stopSpeaking } from '../core/tts.js';
import { parseConversationTurns, getLiveConfig } from '../core/gemini-live-tts.js';
import { playSfx } from '../core/soundscape.js';
import { toast } from '../core/toast.js';
import { icon, mArrow, esc, stripEmoji } from '../core/icons.js';

const SUBTABS = [
  { id: 'modules', label: '9 Modules' },
  { id: 'flashcards', label: '250 Sayings' },
  { id: 'articles', label: 'Gender Drill' },
  { id: 'blitz', label: '60s Blitz' },
  { id: 'dictation', label: 'Dictation' },
  { id: 'living', label: 'Living Germany' },
];

const GENDER_SPOTLIGHTS = {
  der: {
    article: 'der',
    noun: 'Bahnhof',
    en: 'train station',
    clue: 'Days, months, seasons, weather & -er / -ig endings',
    phrase: 'Der Bahnhof ist gleich links.',
  },
  die: {
    article: 'die',
    noun: 'Fahrkarte',
    en: 'ticket',
    clue: 'Most -e nouns & all -ung, -heit, -keit, -schaft endings',
    phrase: 'Ich kaufe eine Fahrkarte nach München.',
  },
  das: {
    article: 'das',
    noun: 'Zimmer',
    en: 'room',
    clue: 'All -chen / -lein diminutives, Ge- collectives & infinitive nouns',
    phrase: 'Das Zimmer ist hell und ruhig.',
  },
};

const EQ_HEIGHTS = [28, 46, 72, 54, 88, 62, 40, 82, 96, 68, 44, 78, 92, 60, 48, 86, 70, 50, 76, 64, 42, 66, 48, 30];
const WAVE_BARS = [
  22, 36, 58, 44, 74, 88, 62, 36, 70, 96, 72, 48, 84, 92, 64, 42,
  78, 90, 58, 44, 82, 96, 66, 48, 76, 86, 54, 38, 72, 94, 62, 46,
  80, 88, 56, 40, 74, 92, 68, 46, 82, 76, 44, 64, 84, 54, 38, 28,
];

let local = {
  secIdx: 0,
  modPane: 'vocab',
  modCardIdx: 0,
  modCardFlipped: false,
  modFilter: '',
  modQuizIdx: 0,
  modQuizAns: null,
  fcIdx: 0,
  fcCat: 'all',
  fcQuery: '',
  fcFlipped: false,
  fcOrder: null,
  fcDealDir: null, // 'right' | 'left' | null
  artIdx: 0,
  artAns: null,
  blitzActive: false,
  blitzLeft: 60,
  blitzScore: 0,
  blitzCombo: 0,
  blitzCorrect: 0,
  blitzIdx: 0,
  blitzPool: [],
  blitzLastSummary: null,
  blitzFlash: '', // '' | 'hit' | 'miss'
  dictIdx: 0,
  dictInputVal: '',
  dictLastDiff: null,
  livingTab: 'scenes',
  sceneIdx: 0,
  hotspotId: null,
  huntActive: false,
  huntLeft: 30,
  huntFound: [],
  questIdx: 0,
  questNode: 0,
  questPolite: 50,
  questFeedback: null,
  heroGender: 'der',
};

let blitzTimer = null;
let blitzFlashTimer = null;
let huntTimer = null;
let fcSwipeTimer = null;

function stopTimers() {
  if (blitzTimer) { clearInterval(blitzTimer); blitzTimer = null; }
  if (blitzFlashTimer) { clearTimeout(blitzFlashTimer); blitzFlashTimer = null; }
  if (huntTimer) { clearInterval(huntTimer); huntTimer = null; }
  if (fcSwipeTimer) { clearTimeout(fcSwipeTimer); fcSwipeTimer = null; }
}

function normStr(s) {
  return String(s || '').trim().replace(/[.,!?;:"'„“]/g, '').replace(/\s+/g, ' ');
}

function formatInlineMd(str) {
  return esc(str)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>');
}

function levenshteinDiffHtml(expected, actual) {
  const a = normStr(expected);
  const b = normStr(actual);
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1].toLowerCase() === b[j - 1].toLowerCase() ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  let i = m;
  let j = n;
  const out = [];
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && a[i - 1].toLowerCase() === b[j - 1].toLowerCase() && dp[i][j] === dp[i - 1][j - 1]) {
      out.push(`<span class="diff-ok">${esc(a[i - 1])}</span>`);
      i--; j--;
    } else if (i > 0 && j > 0 && dp[i][j] === dp[i - 1][j - 1] + 1) {
      out.push(`<span class="diff-err" title="Typed: ${esc(b[j - 1])}">${esc(a[i - 1])}</span>`);
      i--; j--;
    } else if (i > 0 && dp[i][j] === dp[i - 1][j] + 1) {
      out.push(`<span class="diff-miss">${esc(a[i - 1])}</span>`);
      i--;
    } else {
      j--;
    }
  }
  const dist = dp[m][n];
  const acc = m ? Math.max(0, Math.round(((m - dist) / m) * 100)) : 100;
  return { html: out.reverse().join(''), acc };
}

export async function renderVocab(stageEl, initialSub = 'modules', { isStale } = {}) {
  const { sections, flashcards, articles, dialogueNotes, extras } = await loadMany([
    'sections',
    'flashcards',
    'articles',
    'dialogueNotes',
    'extras',
  ]);
  if (isStale?.()) return null;

  let activeSub = initialSub;
  const state = getState();
  const dictation = extras?.dictation || [];
  const scenes = extras?.scenes || [];
  const quests = extras?.quests || [];
  const fcCats = ['all', ...new Set(flashcards.map((c) => c.category).filter(Boolean))];

  if (!local.fcOrder) local.fcOrder = flashcards.map((_, i) => i);

  // Gender distribution from the 160-noun dataset
  const genderCounts = { der: 0, die: 0, das: 0 };
  articles.forEach((a) => {
    if (genderCounts[a.gender] !== undefined) genderCounts[a.gender]++;
  });
  const totalNouns = Math.max(1, articles.length);

  let cleanupTabInd = null;
  let keyHandler = null;
  let ttsSpeaking = false;
  let dictPlaying = false;

  const getMasteredCount = () => getState().masteredIds?.length || 0;

  // 1. Mount persistent Lobby-scale Studio Hero + Subtab Shell ONCE
  stageEl.innerHTML = `
    <div class="stack-lg">
      <section class="studio-hero" aria-labelledby="vocabHeroTitle">
        <div id="vocabShaderBg" class="studio-hero__fx" aria-hidden="true"></div>

        <div class="studio-hero__content">
          <span class="pill-badge pill-badge--accent" data-hero-stagger>
            ${icon('vocab', 13)} Studio 02 · Lexicon &amp; Immersion
          </span>
          <h1 id="vocabHeroTitle" class="studio-hero__title" data-hero-title>
            Vocab &amp; Everyday German.
          </h1>
          <p class="studio-hero__lead" data-hero-stagger>
            Train instant article instinct across 9 core themes, 250 survival sayings, 60-second gender blitzes, dictation, and interactive German scenes.
          </p>
          <div class="studio-hero__actions" data-hero-stagger>
            <button type="button" id="btnVocabHeroBlitz" class="btn btn--primary">
              ${icon('zap', 16)}
              <span>Launch 60s Blitz</span>
              ${mArrow()}
            </button>
            <button type="button" id="btnVocabHeroFc" class="btn btn--secondary">
              <span>Drill 250 Sayings</span>
            </button>
          </div>
          <div id="vocabHeroFact" class="studio-hero__fact" data-hero-stagger>
            ${sections.length} modules · ${flashcards.length} sayings · ${articles.length} nouns · ${getMasteredCount()} mastered
          </div>
        </div>

        <div class="studio-hero__visual" data-hero-stagger>
          <div id="vocabHeroVisual" class="hero-visual-card" aria-label="Live German Audio and Gender Visualizer"></div>
        </div>

        <button type="button" id="btnPauseVocabFx" class="fx-pause-btn" aria-label="${isShaderPaused() ? 'Play background shader' : 'Pause background shader'}" title="Pause or resume background shader">
          ${icon(isShaderPaused() ? 'play' : 'pause', 13)}
        </button>
      </section>

      <div class="studio-subbar">
        <div class="tabs" role="tablist" aria-label="Vocab Studio views" id="vocabTabList">
          ${SUBTABS.map(
            (t) => `<button type="button" class="tab" role="tab" aria-selected="${t.id === activeSub}" data-v-tab="${t.id}">${esc(t.label)}</button>`
          ).join('')}
        </div>
        <span class="studio-subbar__meta" id="vocabSubHint">Space flips · ← / → navigate</span>
      </div>

      <div id="vocabContent"></div>
    </div>
  `;

  const shaderHandle = mountHeroShader(stageEl.querySelector('#vocabShaderBg'), state.theme, 'painterly-landscape');
  bindShaderPauseButton(stageEl.querySelector('#btnPauseVocabFx'));
  animateHeroEntrance(stageEl.querySelector('.studio-hero'));

  cleanupTabInd = initTabIndicator(stageEl.querySelector('#vocabTabList'));

  stageEl.querySelector('#btnVocabHeroBlitz').onclick = () => navigate('#/vocab/blitz');
  stageEl.querySelector('#btnVocabHeroFc').onclick = () => navigate('#/vocab/flashcards');

  stageEl.querySelectorAll('[data-v-tab]').forEach((b) => {
    b.onclick = () => {
      stopTimers();
      local.blitzActive = false;
      local.huntActive = false;
      navigate(`#/vocab/${b.dataset.vTab}`);
    };
  });

  function updateHeroFact() {
    const el = stageEl.querySelector('#vocabHeroFact');
    if (el) {
      el.textContent = `${sections.length} modules · ${flashcards.length} sayings · ${articles.length} nouns · ${getMasteredCount()} mastered`;
    }
  }

  function syncAudioWaveDOM() {
    const heroEq = stageEl.querySelector('#vocabHeroEq');
    const heroStatus = stageEl.querySelector('#vocabHeroEqStatus');
    if (heroEq) heroEq.classList.toggle('is-active', ttsSpeaking);
    if (heroStatus) heroStatus.textContent = ttsSpeaking ? 'Speaking…' : 'Audio Ready';

    const dictDeck = stageEl.querySelector('#dictWaveDeck');
    const dictStatus = stageEl.querySelector('#dictWaveStatus');
    if (dictDeck) dictDeck.classList.toggle('is-playing', ttsSpeaking && dictPlaying);
    if (dictStatus) dictStatus.textContent = ttsSpeaking && dictPlaying ? 'Speaking German…' : 'Press Play to hear sentence';
  }

  const unsubTTS = onTTSState(({ speaking, source }) => {
    ttsSpeaking = Boolean(speaking);
    dictPlaying = Boolean(speaking && source === 'vocab-dict');
    syncAudioWaveDOM();
  });

  function renderHeroVisualizer() {
    const host = stageEl.querySelector('#vocabHeroVisual');
    if (!host) return;
    const spot = GENDER_SPOTLIGHTS[local.heroGender] || GENDER_SPOTLIGHTS.der;
    const derPct = Math.round((genderCounts.der / totalNouns) * 100);
    const diePct = Math.round((genderCounts.die / totalNouns) * 100);
    const dasPct = Math.max(0, 100 - derPct - diePct);

    host.innerHTML = `
      <div class="row-between">
        <span class="eyebrow">Audio &amp; Gender Visualizer</span>
        <span id="vocabHeroEqStatus" class="font-mono" style="font-size:11px;color:var(--accent-text)">${ttsSpeaking ? 'Speaking…' : 'Audio Ready'}</span>
      </div>

      <div class="stack-xs">
        <div class="gender-spectrum-bar" aria-label="Noun gender distribution">
          <span class="gender-seg--der" style="width:${derPct}%"></span>
          <span class="gender-seg--die" style="width:${diePct}%"></span>
          <span class="gender-seg--das" style="width:${dasPct}%"></span>
        </div>

        <div class="gender-pill-row" role="group" aria-label="Select German gender spotlight">
          ${[
            ['der', genderCounts.der],
            ['die', genderCounts.die],
            ['das', genderCounts.das],
          ]
            .map(
              ([g, cnt]) => `
            <button type="button" class="gender-vis-pill is-${g}" aria-pressed="${local.heroGender === g}" data-hero-gender="${g}">
              <strong>${g}</strong>
              <span>${cnt}</span>
            </button>
          `
            )
            .join('')}
        </div>
      </div>

      <div id="vocabHeroEq" class="audio-eq ${ttsSpeaking ? 'is-active' : ''}" aria-hidden="true">
        ${EQ_HEIGHTS.map(
          (h, idx) => `<span class="audio-eq__bar" style="--h:${h}%;--d:${idx * 55}ms"></span>`
        ).join('')}
      </div>

      <div class="row-between" style="padding:10px 12px;border-radius:var(--r-sm);background:var(--surface);border:1px solid var(--line)">
        <div style="min-width:0">
          <div class="font-display" style="font-size:17px;font-weight:600">
            <span style="color:var(--gender-${spot.article})">${esc(spot.article)}</span> ${esc(spot.noun)}
            <span class="text-muted" style="font-size:12.5px;font-weight:400">· ${esc(spot.en)}</span>
          </div>
          <div class="text-muted" style="font-size:11.5px;margin-top:2px">${esc(spot.clue)}</div>
        </div>
        <button type="button" id="btnVocabHeroSpeak" class="btn btn--sm btn--secondary" aria-label="Pronounce spotlight phrase">
          ${icon('volume', 13)}
        </button>
      </div>
    `;

    host.querySelectorAll('[data-hero-gender]').forEach((b) => {
      b.onclick = () => {
        local.heroGender = b.dataset.heroGender;
        renderHeroVisualizer();
      };
    });
    host.querySelector('#btnVocabHeroSpeak')?.addEventListener('click', () => {
      speakGerman(spot.phrase, null, 'vocab-hero');
    });
  }

  renderHeroVisualizer();

  const paintContent = (withPaneAnim = false) => {
    const content = stageEl.querySelector('#vocabContent');
    if (!content) return;
    keyHandler = null;
    updateHeroFact();

    const subHint = stageEl.querySelector('#vocabSubHint');
    if (subHint) {
      const hints = {
        modules: 'Flip cards, inspect dialogues & survival phrases',
        flashcards: 'Space flips · ← / → swipe across 250 sayings',
        articles: 'Keys 1 (der) · 2 (die) · 3 (das) · Space next',
        blitz: '60s rapid gender streak · Keys 1 / 2 / 3',
        dictation: 'Focus input to reveal ä ö ü ß Umlaut Dock',
        living: 'Tap hotspots to explore everyday German scenes',
      };
      subHint.textContent = hints[activeSub] || '';
    }

    if (activeSub === 'modules') paintModules(content, sections, dialogueNotes);
    else if (activeSub === 'flashcards') paintFlashcards(content, flashcards, fcCats);
    else if (activeSub === 'articles') paintArticles(content, articles);
    else if (activeSub === 'blitz') paintBlitz(content, articles);
    else if (activeSub === 'dictation') paintDictation(content, dictation);
    else if (activeSub === 'living') paintLiving(content, scenes, quests);

    if (withPaneAnim) animatePaneIn(content);
  };

  function paintModules(root, secs, notesMap) {
    const sec = secs[local.secIdx % secs.length];
    const vocabList = sec.vocab || [];
    const filteredVocab = local.modFilter
      ? vocabList.filter(
          (v) =>
            v.de.toLowerCase().includes(local.modFilter.toLowerCase()) ||
            v.en.toLowerCase().includes(local.modFilter.toLowerCase())
        )
      : vocabList;
    const card = vocabList[local.modCardIdx % Math.max(1, vocabList.length)];
    const notes = notesMap[sec.id] || [];
    const quizzes = sec.quizzes || sec.quiz || [];
    const qItem = quizzes[local.modQuizIdx % Math.max(1, quizzes.length)];

    root.innerHTML = `
      <div class="stack-md">
        <div class="strip-scroll">
          ${secs
            .map(
              (s, i) => `<button type="button" class="chip-btn" aria-pressed="${i === local.secIdx}" data-sec-idx="${i}">${esc(s.title)}</button>`
            )
            .join('')}
        </div>

        <div class="card panel--compact row-between">
          <div>
            <strong class="font-display" style="font-size:18px">${esc(sec.title)}</strong>
            <span class="text-muted" style="font-size:13px;margin-left:8px">${esc(sec.subtitle || '')}</span>
          </div>
          <div class="row-wrap">
            ${[
              ['vocab', `Vocab (${vocabList.length})`],
              ['dialogues', 'Dialogues (3)'],
              ['grammar', 'Spotlight'],
              ['quiz', `Mini-Quiz (${quizzes.length})`],
            ]
              .map(
                ([id, lbl]) =>
                  `<button type="button" class="chip-btn" aria-pressed="${local.modPane === id}" data-mod-pane="${id}">${esc(lbl)}</button>`
              )
              .join('')}
          </div>
        </div>

        ${
          local.modPane === 'vocab'
            ? `
          <div class="bento-2" style="align-items:start">
            <div class="stack-md">
              <div class="fc-deck-wrap">
                <div class="fc-stage">
                  <div class="fc-card ${local.modCardFlipped ? 'is-flipped' : ''}" id="modCardFlip" role="button" tabindex="0" aria-label="Flip vocabulary card">
                    <div class="fc-face">
                      <div class="row-between">
                        <span class="eyebrow">Card ${local.modCardIdx + 1} / ${vocabList.length}</span>
                        <button type="button" class="btn btn--sm btn--secondary" data-say="${esc(card?.de || '')}">${icon('volume', 14)} Listen</button>
                      </div>
                      <div class="fc-phrase">${esc(card?.de || '')}</div>
                      <span class="text-muted" style="font-size:13px">Click card to flip meaning</span>
                    </div>
                    <div class="fc-face fc-face--back">
                      <div class="row-between">
                        <span class="eyebrow">English Meaning</span>
                        <button type="button" class="btn btn--sm btn--secondary" data-say="${esc(card?.de || '')}">${icon('volume', 14)} Listen</button>
                      </div>
                      <div class="fc-phrase">${esc(card?.en || '')}</div>
                      <div class="font-mono text-muted" style="font-size:13px">${esc(card?.de || '')}</div>
                    </div>
                  </div>
                </div>
              </div>
              <div class="row-between">
                <button type="button" id="btnModPrev" class="btn btn--secondary btn--sm">${icon('chevronLeft', 14)} Prev</button>
                <div class="row-wrap">
                  <button type="button" id="btnModPractice" class="btn btn--ghost btn--sm">Needs Practice</button>
                  <button type="button" id="btnModKnow" class="btn btn--primary btn--sm">${icon('check', 14)} Mastered</button>
                </div>
                <button type="button" id="btnModNext" class="btn btn--secondary btn--sm">Next ${icon('chevronRight', 14)}</button>
              </div>
            </div>

            <div class="card panel stack-sm">
              <div class="row-between">
                <strong class="font-display" style="font-size:16px">Module Lexicon</strong>
                <input id="modSearchInp" data-german-input class="field-input" style="max-width:210px;min-height:36px;font-size:13px" type="text" placeholder="Filter words..." value="${esc(local.modFilter)}">
              </div>
              <div class="stack-xs" style="max-height:320px;overflow-y:auto">
                ${filteredVocab
                  .map(
                    (v) => `
                  <div class="row-between" style="padding:8px 10px;border-radius:8px;background:var(--surface)">
                    <div>
                      <strong style="font-size:14px">${esc(v.de)}</strong>
                      <div class="text-muted" style="font-size:12.5px">${esc(v.en)}</div>
                    </div>
                    <button type="button" class="btn btn--sm btn--ghost" data-say="${esc(v.de)}">${icon('volume', 14)}</button>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>
        `
            : local.modPane === 'dialogues'
            ? `
          <div class="stack-md">
            ${(sec.dialogues || [])
              .map((turns, dIdx) => {
                const n = notes[dIdx] || {};
                const labeledScript = turns.map((t) => `${t.speaker}: ${t.text}`).join('\n');
                return `
                <div class="card panel stack-md">
                  <div class="row-between">
                    <div>
                      <span class="pill-badge pill-badge--accent">${esc(n.register || 'A1 Dialogue')}</span>
                      <h3 class="font-display" style="font-size:19px;margin-top:6px">${esc(n.title || `Scene ${dIdx + 1}`)}</h3>
                    </div>
                    <button type="button" class="btn btn--sm btn--secondary" data-say="${esc(labeledScript)}" data-say-mode="conversation" data-say-scene="${dIdx}">${icon('volume', 14)} Play Scene</button>
                  </div>
                  ${n.setting ? `<p class="text-muted" style="font-size:13.5px">${esc(stripEmoji(n.setting))}</p>` : ''}
                  <div class="stack-sm">
                    ${turns
                      .map(
                        (turn, tIdx) => `
                      <div class="row-between" style="padding:12px 14px;border-radius:var(--r-md);background:var(--surface)">
                        <div>
                          <span class="eyebrow">${esc(turn.speaker)}</span>
                          <div class="font-display" style="font-size:17px;margin-top:2px">${esc(turn.text)}</div>
                          ${n.tr?.[tIdx] ? `<div class="text-muted" style="font-size:12.5px;margin-top:2px">${esc(stripEmoji(n.tr[tIdx]))}</div>` : ''}
                        </div>
                        <button type="button" class="btn btn--sm btn--ghost" data-say="${esc(turn.text)}" data-say-mode="conversation" data-say-scene="${dIdx}" data-say-turn="${tIdx}">${icon('volume', 14)}</button>
                      </div>
                    `
                      )
                      .join('')}
                  </div>
                  ${n.exam ? `<div class="tip-box"><strong>Exam Relevance:</strong> ${esc(stripEmoji(n.exam))}</div>` : ''}
                </div>
              `;
              })
              .join('')}
          </div>
        `
            : local.modPane === 'grammar'
            ? `
          <div class="bento-2" style="align-items:start">
            <div class="card panel stack-md">
              <span class="eyebrow">Module Grammar Spotlight</span>
              <h3 class="font-display" style="font-size:20px">${esc(sec.grammarSpotlight?.topic || 'Core Rule')}</h3>
              ${sec.grammarSpotlight?.pattern ? `<div class="pill-badge pill-badge--accent" style="align-self:flex-start">${esc(sec.grammarSpotlight.pattern)}</div>` : ''}
              <p class="text-secondary" style="font-size:14px;line-height:1.6">${esc(sec.grammarSpotlight?.rule || '')}</p>
              <div class="stack-xs">
                ${(sec.grammarSpotlight?.examples || [])
                  .map(
                    (ex) => `
                  <div class="row-between" style="padding:10px 12px;border-radius:8px;background:var(--surface)">
                    <div>
                      <div style="font-weight:600;font-size:14px">${esc(ex.de)}</div>
                      <div class="text-muted" style="font-size:12.5px">${esc(ex.en)}</div>
                    </div>
                    <button type="button" class="btn btn--sm btn--ghost" data-say="${esc(ex.de)}">${icon('volume', 14)}</button>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
            <div class="card panel stack-md">
              <span class="eyebrow">Survival Phrases</span>
              <div class="stack-xs">
                ${(sec.survivalPhrases || [])
                  .map(
                    (p) => `
                  <div class="row-between" style="padding:10px 12px;border-radius:8px;background:var(--surface)">
                    <div>
                      <div style="font-weight:600;font-size:14px">${esc(p.de)}</div>
                      <div class="text-muted" style="font-size:12.5px">${esc(p.en)}</div>
                    </div>
                    <button type="button" class="btn btn--sm btn--ghost" data-say="${esc(p.de)}">${icon('volume', 14)}</button>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          </div>
        `
            : `
          <div class="card panel stack-md">
            <div class="row-between">
              <span class="eyebrow">Module Check · ${local.modQuizIdx + 1} / ${quizzes.length}</span>
            </div>
            <div class="prompt-sentence">${esc(qItem?.q || '')}</div>
            <div class="option-grid">
              ${(qItem?.options || [])
                .map((opt, idx) => {
                  let cls = 'option-btn';
                  if (local.modQuizAns !== null) {
                    if (idx === qItem.answer) cls += ' is-correct';
                    else if (idx === local.modQuizAns) cls += ' is-wrong';
                  }
                  return `<button type="button" class="${cls}" data-mq-opt="${idx}" ${local.modQuizAns !== null ? 'disabled' : ''}><span class="option-key">${idx + 1}</span><span>${esc(opt)}</span></button>`;
                })
                .join('')}
            </div>
            ${local.modQuizAns !== null ? `<div class="rule-box">${esc(qItem.explanation)}</div>` : ''}
            <div class="row-between">
              <button type="button" id="btnMqPrev" class="btn btn--sm btn--ghost">${icon('chevronLeft', 14)} Prev</button>
              <button type="button" id="btnMqNext" class="btn btn--sm btn--primary">Next ${icon('chevronRight', 14)}</button>
            </div>
          </div>
        `
        }
      </div>
    `;

    root.querySelectorAll('[data-sec-idx]').forEach((b) => {
      b.onclick = () => {
        local.secIdx = Number(b.dataset.secIdx);
        local.modCardIdx = 0;
        local.modCardFlipped = false;
        local.modQuizIdx = 0;
        local.modQuizAns = null;
        paintContent(false);
      };
    });
    root.querySelectorAll('[data-mod-pane]').forEach((b) => {
      b.onclick = () => { local.modPane = b.dataset.modPane; paintContent(false); };
    });
    root.querySelectorAll('[data-say]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const mode = b.dataset.sayMode || 'auto';
        const sceneIdx = b.dataset.sayScene;
        const turnIdx = b.dataset.sayTurn;
        if (sceneIdx !== undefined && sec.dialogues?.[Number(sceneIdx)]) {
          const sceneTurns = sec.dialogues[Number(sceneIdx)];
          if (turnIdx === undefined) {
            speakGerman(b.dataset.say, null, 'vocab-dialogue', { mode: 'conversation', turns: sceneTurns });
            return;
          }
          const cast = parseConversationTurns('', sceneTurns, getLiveConfig().voice);
          const single = cast[Number(turnIdx)];
          if (single) {
            speakGerman(single.text, null, 'vocab-dialogue', {
              mode: 'conversation',
              voice: single.voice,
            });
            return;
          }
        }
        speakGerman(b.dataset.say, null, mode === 'conversation' ? 'vocab-dialogue' : 'vocab', { mode });
      };
    });
    const modFlipEl = root.querySelector('#modCardFlip');
    const toggleModFlip = () => {
      local.modCardFlipped = !local.modCardFlipped;
      modFlipEl?.classList.toggle('is-flipped', local.modCardFlipped);
      playSfx('tick');
    };
    modFlipEl?.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      toggleModFlip();
    });
    modFlipEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleModFlip();
      }
    });
    root.querySelector('#btnModPrev')?.addEventListener('click', () => {
      local.modCardIdx = (local.modCardIdx - 1 + vocabList.length) % vocabList.length;
      local.modCardFlipped = false;
      paintContent(false);
    });
    root.querySelector('#btnModNext')?.addEventListener('click', () => {
      local.modCardIdx = (local.modCardIdx + 1) % vocabList.length;
      local.modCardFlipped = false;
      paintContent(false);
    });
    root.querySelector('#btnModKnow')?.addEventListener('click', () => {
      updateSrs({ id: `${sec.id}_${local.modCardIdx}`, type: 'vocab', label: card.de, answer: card.en }, true);
      addScore(5, true);
      playSfx('correct');
      local.modCardIdx = (local.modCardIdx + 1) % vocabList.length;
      local.modCardFlipped = false;
      paintContent(false);
    });
    root.querySelector('#btnModPractice')?.addEventListener('click', () => {
      updateSrs({ id: `${sec.id}_${local.modCardIdx}`, type: 'vocab', label: card.de, answer: card.en }, false);
      toast('Added to Leitner SRS review queue');
      local.modCardIdx = (local.modCardIdx + 1) % vocabList.length;
      local.modCardFlipped = false;
      paintContent(false);
    });
    root.querySelector('#modSearchInp')?.addEventListener('input', (e) => {
      local.modFilter = e.target.value;
      const selStart = e.target.selectionStart;
      paintContent(false);
      const nf = root.querySelector('#modSearchInp');
      if (nf) { nf.focus(); nf.setSelectionRange(selStart, selStart); }
    });
    root.querySelectorAll('[data-mq-opt]').forEach((b) => {
      b.onclick = () => {
        local.modQuizAns = Number(b.dataset.mqOpt);
        if (local.modQuizAns === qItem.answer) { addScore(10, true); playSfx('correct'); }
        else playSfx('wrong');
        paintContent(false);
      };
    });
    root.querySelector('#btnMqNext')?.addEventListener('click', () => {
      local.modQuizIdx = (local.modQuizIdx + 1) % quizzes.length;
      local.modQuizAns = null;
      paintContent(false);
    });
    root.querySelector('#btnMqPrev')?.addEventListener('click', () => {
      local.modQuizIdx = (local.modQuizIdx - 1 + quizzes.length) % quizzes.length;
      local.modQuizAns = null;
      paintContent(false);
    });
  }

  function paintFlashcards(root, deck, cats) {
    const filtered = local.fcOrder
      .map((idx) => deck[idx])
      .filter((c) => {
        if (local.fcCat !== 'all' && c.category !== local.fcCat) return false;
        if (local.fcQuery) {
          const q = local.fcQuery.toLowerCase();
          return c.phrase.toLowerCase().includes(q) || c.translation.toLowerCase().includes(q);
        }
        return true;
      });

    const posInDeck = filtered.length ? (local.fcIdx % filtered.length) + 1 : 0;
    const progressPct = filtered.length ? Math.round((posInDeck / filtered.length) * 100) : 0;
    const card = filtered.length ? filtered[local.fcIdx % filtered.length] : null;
    const dealClass = local.fcDealDir === 'right' ? 'is-deal-right' : local.fcDealDir === 'left' ? 'is-deal-left' : '';
    local.fcDealDir = null;

    root.innerHTML = `
      <div class="stack-md">
        <div class="card panel--compact stack-sm">
          <div class="row-between">
            <div class="row-wrap">
              <select id="fcCatSel" class="field-select" style="width:auto;min-height:38px;font-size:13px">
                ${cats.map((c) => `<option value="${esc(c)}" ${c === local.fcCat ? 'selected' : ''}>${c === 'all' ? 'All 250 Sayings' : esc(c)}</option>`).join('')}
              </select>
              <input id="fcSearchInp" data-german-input class="field-input" style="width:200px;min-height:38px;font-size:13px" type="text" placeholder="Filter sayings..." value="${esc(local.fcQuery)}">
            </div>
            <div class="row-wrap">
              <button type="button" id="btnFcShuffle" class="btn btn--sm btn--secondary" ${!filtered.length ? 'disabled' : ''}>${icon('refresh', 14)} Shuffle</button>
              <span class="font-mono text-muted" style="font-size:12px">${posInDeck} / ${filtered.length}</span>
            </div>
          </div>
          <div class="progress-track" aria-label="Deck progress">
            <div class="progress-fill" style="width:${progressPct}%"></div>
          </div>
        </div>

        ${
          !card
            ? `
          <div class="card panel stack-md" style="text-align:center">
            <h3 class="font-display" style="font-size:20px">No sayings match "${esc(local.fcQuery)}"</h3>
            <p class="text-secondary" style="font-size:14px">Try another German keyword or reset your filter to browse all 250 everyday sayings.</p>
            <div>
              <button type="button" id="btnFcResetFilter" class="btn btn--primary btn--sm">Clear Filter</button>
            </div>
          </div>
        `
            : `
          <div class="fc-deck-wrap">
            <div class="fc-stage">
              <div id="fcMainCard" class="fc-card ${local.fcFlipped ? 'is-flipped' : ''} ${dealClass}" role="button" tabindex="0" aria-label="Flip saying flashcard">
                <div class="fc-face">
                  <div class="row-between">
                    <span class="pill-badge pill-badge--accent">${esc(card.category)}</span>
                    <button type="button" class="btn btn--sm btn--secondary" data-say="${esc(card.phrase)}">${icon('volume', 14)} Speak</button>
                  </div>
                  <div>
                    <div class="fc-phrase">${esc(card.phrase)}</div>
                    <p class="text-muted" style="font-size:14px;margin-top:8px">${esc(card.sentence || '')}</p>
                  </div>
                  <span class="text-muted" style="font-size:12.5px">Click or press Space to flip · Drag or ← / → to swipe</span>
                </div>
                <div class="fc-face fc-face--back">
                  <div class="row-between">
                    <span class="eyebrow">Translation &amp; Grammar Context</span>
                    <button type="button" class="btn btn--sm btn--secondary" data-say="${esc(card.sentence || card.phrase)}">${icon('volume', 14)} Example</button>
                  </div>
                  <div class="stack-sm">
                    <div class="font-mono text-muted" style="font-size:12.5px">
                      <strong style="color:var(--ink)">${esc(card.phrase)}</strong>${card.sentence ? ` — ${esc(card.sentence)}` : ''}
                    </div>
                    <div class="fc-phrase">${esc(card.translation)}</div>
                    <div class="text-secondary" style="font-size:14px">${esc(card.sentence_translation || '')}</div>
                    ${card.grammar ? `<div class="rule-box">${formatInlineMd(card.grammar)}</div>` : ''}
                    ${card.tip ? `<div class="tip-box">${formatInlineMd(card.tip)}</div>` : ''}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="row-between">
            <button type="button" id="btnFcPrev" class="btn btn--secondary">${icon('chevronLeft', 15)} Previous</button>
            <div class="row-wrap">
              <button type="button" id="btnFcAgain" class="btn btn--ghost">Needs Practice</button>
              <button type="button" id="btnFcMaster" class="btn btn--primary">${icon('check', 15)} Mastered (+10 XP)</button>
            </div>
            <button type="button" id="btnFcNext" class="btn btn--secondary">Next ${icon('chevronRight', 15)}</button>
          </div>
        `
        }
      </div>
    `;

    root.querySelector('#fcCatSel').onchange = (e) => { local.fcCat = e.target.value; local.fcIdx = 0; local.fcFlipped = false; paintContent(false); };
    root.querySelector('#fcSearchInp').oninput = (e) => {
      local.fcQuery = e.target.value;
      local.fcIdx = 0;
      local.fcFlipped = false;
      const pos = e.target.selectionStart;
      paintContent(false);
      const el = root.querySelector('#fcSearchInp');
      if (el) { el.focus(); el.setSelectionRange(pos, pos); }
    };
    root.querySelector('#btnFcResetFilter')?.addEventListener('click', () => {
      local.fcQuery = '';
      local.fcCat = 'all';
      local.fcIdx = 0;
      local.fcFlipped = false;
      paintContent(false);
    });
    if (!card) return;
    root.querySelector('#btnFcShuffle').onclick = () => {
      const arr = [...local.fcOrder];
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      local.fcOrder = arr;
      local.fcIdx = 0;
      local.fcFlipped = false;
      local.fcDealDir = 'right';
      paintContent(false);
    };
    root.querySelectorAll('[data-say]').forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        speakGerman(b.dataset.say, null, b.dataset.sayMode === 'conversation' ? 'vocab-dialogue' : 'vocab', {
          mode: b.dataset.sayMode || 'auto',
        });
      };
    });

    const toggleFlip = () => {
      local.fcFlipped = !local.fcFlipped;
      const cardEl = root.querySelector('#fcMainCard');
      if (cardEl) {
        cardEl.classList.remove('is-deal-right', 'is-deal-left');
        cardEl.classList.toggle('is-flipped', local.fcFlipped);
      }
      playSfx('tick');
    };
    const mainCardEl = root.querySelector('#fcMainCard');
    let swipeStart = null;
    let suppressFlipClick = false;
    mainCardEl.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      swipeStart = { x: e.clientX, y: e.clientY };
    });
    mainCardEl.addEventListener('pointerup', (e) => {
      if (!swipeStart) return;
      const dx = e.clientX - swipeStart.x;
      const dy = e.clientY - swipeStart.y;
      swipeStart = null;
      if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        suppressFlipClick = true;
        stepFc(dx < 0 ? 1 : -1, 'nav');
        setTimeout(() => { suppressFlipClick = false; }, 120);
      }
    });
    mainCardEl.onclick = (e) => {
      if (suppressFlipClick || e.target.closest('button')) return;
      toggleFlip();
    };
    mainCardEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        toggleFlip();
      }
    });

    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const stepFc = (d, mode = 'nav') => {
      if (!filtered.length) return;
      if (fcSwipeTimer) {
        clearTimeout(fcSwipeTimer);
        fcSwipeTimer = null;
      }
      const commitStep = () => {
        local.fcIdx = (local.fcIdx + d + filtered.length) % filtered.length;
        local.fcFlipped = false;
        local.fcDealDir = d > 0 ? 'right' : 'left';
        saveCheckpoint('flashcard', local.fcIdx);
        paintContent(false);
      };

      const cardEl = root.querySelector('#fcMainCard');
      if (reduced || !cardEl) {
        commitStep();
        return;
      }
      cardEl.classList.remove('is-deal-right', 'is-deal-left', 'is-swipe-left', 'is-swipe-right', 'is-swipe-master');
      const exitCls = mode === 'master' ? 'is-swipe-master' : d > 0 ? 'is-swipe-left' : 'is-swipe-right';
      cardEl.classList.add(exitCls);
      fcSwipeTimer = setTimeout(() => {
        fcSwipeTimer = null;
        commitStep();
      }, 175);
    };

    root.querySelector('#btnFcPrev').onclick = () => stepFc(-1, 'nav');
    root.querySelector('#btnFcNext').onclick = () => stepFc(1, 'nav');
    root.querySelector('#btnFcAgain').onclick = () => {
      updateSrs({ id: card.id, type: 'flashcard', label: card.phrase, answer: card.translation }, false);
      toast('Scheduled in Leitner Box 0');
      stepFc(1, 'nav');
    };
    root.querySelector('#btnFcMaster').onclick = () => {
      updateSrs({ id: card.id, type: 'flashcard', label: card.phrase, answer: card.translation }, true);
      addScore(10, true);
      playSfx('mastered');
      stepFc(1, 'master');
    };

    keyHandler = (e) => {
      if (e.target.matches('input,textarea,select')) return;
      if (e.key === ' ') { e.preventDefault(); toggleFlip(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stepFc(1, 'nav'); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepFc(-1, 'nav'); }
    };
  }

  function paintArticles(root, list) {
    const noun = list[local.artIdx % list.length];
    const hasFb = local.artAns !== null;

    root.innerHTML = `
      <div class="exercise-stage ${hasFb ? 'has-feedback' : ''}">
        <div class="card panel stack-md">
          <div class="row-between">
            <span class="eyebrow">Noun Gender Drill · ${local.artIdx + 1} / ${list.length}</span>
            <button type="button" class="btn btn--sm btn--secondary" data-say="${esc(noun.noun)}">${icon('volume', 14)} Pronounce</button>
          </div>

          <div style="padding:18px 0">
            <div class="font-display" style="font-size:clamp(34px,4vw,46px);font-weight:600;letter-spacing:-0.03em">${esc(noun.noun)}</div>
            <div class="text-muted" style="font-size:16px;margin-top:4px">${esc(noun.meaning)}</div>
          </div>

          <div class="bento-3">
            ${[
              ['der', 'Maskulin', '1'],
              ['die', 'Feminin', '2'],
              ['das', 'Neutrum', '3'],
            ]
              .map(([g, subLbl, key]) => {
                let extra = '';
                if (hasFb) {
                  if (g === noun.gender) extra = 'border-color:var(--success);background:var(--success-soft);color:var(--success)';
                  else if (g === local.artAns) extra = 'border-color:var(--error);background:var(--error-soft);color:var(--error)';
                }
                return `
                <button type="button" class="gender-btn gender-btn--${g}" style="${extra}" data-g-pick="${g}" ${hasFb ? 'disabled' : ''}>
                  <span>${g}</span>
                  <span class="font-mono" style="font-size:11px;font-weight:400;opacity:0.75">${subLbl} (${key})</span>
                </button>`;
              })
              .join('')}
          </div>

          <div class="row-between" style="padding-top:8px;border-top:1px solid var(--line)">
            <button type="button" id="btnArtPrev" class="btn btn--sm btn--ghost">${icon('chevronLeft', 14)} Prev</button>
            <button type="button" id="btnArtNext" class="btn btn--sm btn--primary">Next Noun ${icon('chevronRight', 14)}</button>
          </div>
        </div>

        ${
          hasFb
            ? `
          <aside class="card fb-card feedback-dock ${local.artAns === noun.gender ? 'is-pass' : 'is-fail'}">
            <div class="row-between">
              <span class="pill-badge ${local.artAns === noun.gender ? 'pill-badge--success' : 'pill-badge--error'}">
                ${local.artAns === noun.gender ? 'Correct · +5 XP' : `Correct: ${noun.gender} ${noun.noun}`}
              </span>
              <button type="button" class="btn btn--sm btn--ghost" data-say="${esc(`${noun.gender} ${noun.noun}. ${noun.example}`)}">${icon('volume', 14)} Listen</button>
            </div>
            <div class="fb-hero-sentence">
              <span style="color:var(--gender-${noun.gender})">${esc(noun.gender)}</span> ${esc(noun.noun)}
              <span class="text-muted" style="font-size:15px">(${esc(noun.plural)})</span>
            </div>
            <div class="rule-box"><strong>Memory Clue:</strong> ${esc(noun.clue)}</div>
            <div style="font-size:14px"><em>${esc(noun.example)}</em></div>
          </aside>
        `
            : ''
        }
      </div>
    `;

    root.querySelectorAll('[data-say]').forEach((b) => (b.onclick = () => speakGerman(b.dataset.say)));

    const pick = (g) => {
      if (local.artAns !== null) return;
      local.artAns = g;
      const ok = g === noun.gender;
      if (ok) {
        addScore(5, true);
        playSfx('correct');
        updateSrs({ id: noun.id, type: 'vocab', label: `${noun.noun} (${noun.meaning})`, answer: `${noun.gender} ${noun.noun}` }, true);
      } else {
        playSfx('wrong');
        recordMistake({
          id: noun.id,
          type: 'vocab',
          domain: 'vocab',
          topic: 'Noun Gender',
          prompt: `${noun.noun} (${noun.meaning})`,
          sentence: noun.example,
          correct: `${noun.gender} ${noun.noun}`,
          wrong: `${g} ${noun.noun}`,
          rule: noun.clue,
        });
      }
      speakGerman(`${noun.gender} ${noun.noun}`);
      paintContent(false);
    };

    root.querySelectorAll('[data-g-pick]').forEach((b) => (b.onclick = () => pick(b.dataset.gPick)));
    const stepArt = (d) => {
      local.artIdx = (local.artIdx + d + list.length) % list.length;
      local.artAns = null;
      saveCheckpoint('article', local.artIdx);
      paintContent(false);
    };
    root.querySelector('#btnArtPrev').onclick = () => stepArt(-1);
    root.querySelector('#btnArtNext').onclick = () => stepArt(1);

    keyHandler = (e) => {
      if (e.target.matches('input,textarea,select')) return;
      if (e.key === '1') pick('der');
      else if (e.key === '2') pick('die');
      else if (e.key === '3') pick('das');
      else if (e.key === ' ') { e.preventDefault(); stepArt(1); }
    };
  }

  function paintBlitz(root, list) {
    const best = getState().v2?.blitzBest || 0;
    const item = local.blitzPool[local.blitzIdx % Math.max(1, local.blitzPool.length)] || list[0];
    const r = 56;
    const circ = 2 * Math.PI * r;
    const frac = Math.max(0, Math.min(1, local.blitzLeft / 60));
    const offset = circ * (1 - frac);
    const ringTone = local.blitzLeft <= 5 ? 'is-danger' : local.blitzLeft <= 15 ? 'is-warn' : '';
    const flashCls = local.blitzFlash === 'hit' ? 'is-hit' : local.blitzFlash === 'miss' ? 'is-miss' : '';
    local.blitzFlash = '';

    root.innerHTML = `
      <div class="card panel stack-md">
        <div class="row-between">
          <div>
            <span class="eyebrow">60-Second Rapid Gender Challenge</span>
            <h2 class="font-display" style="font-size:22px;margin-top:2px">Der · Die · Das Blitz</h2>
          </div>
          <div class="row-wrap">
            <span class="pill-badge">Best: ${best} pts</span>
            <span class="pill-badge pill-badge--accent" id="blitzTimerBadge">${local.blitzLeft}s</span>
            <span class="pill-badge" id="blitzScoreBadge">${local.blitzScore} pts · ${local.blitzCombo}x</span>
          </div>
        </div>

        <div class="blitz-stage-grid">
          <!-- Circular SVG Countdown Ring -->
          <div class="blitz-ring-box" aria-label="60-second countdown ring">
            <svg class="blitz-ring-svg" viewBox="0 0 144 144" aria-hidden="true">
              <circle class="blitz-ring-track" cx="72" cy="72" r="${r}"></circle>
              <circle id="blitzRingArc" class="blitz-ring-arc ${ringTone}" cx="72" cy="72" r="${r}"
                stroke-dasharray="${circ.toFixed(2)}"
                stroke-dashoffset="${offset.toFixed(2)}"></circle>
            </svg>
            <div class="blitz-ring-center">
              <span id="blitzRingSec" class="blitz-ring-sec">${local.blitzLeft}s</span>
              <span id="blitzStreakLbl" class="font-mono text-muted" style="font-size:11px;margin-top:3px">${local.blitzActive ? `${local.blitzCombo}x streak` : local.blitzLastSummary ? 'Round Done' : 'Ready'}</span>
            </div>
          </div>

          ${
            !local.blitzActive
              ? `
            <div class="stack-md">
              ${
                local.blitzLastSummary
                  ? `<div class="rule-box"><strong>Round Finished:</strong> Scored <strong>${local.blitzLastSummary.score} pts</strong> (${local.blitzLastSummary.correct} correct answers).</div>`
                  : '<p class="text-secondary">Classify as many German nouns as possible before the ring closes. Use keys <strong>1</strong> (der), <strong>2</strong> (die), <strong>3</strong> (das) for instant reflex speed.</p>'
              }
              <div>
                <button type="button" id="btnStartBlitz" class="btn btn--primary">${icon('zap', 16)} Start 60s Blitz</button>
              </div>
            </div>
          `
              : `
            <div class="stack-md">
              <div id="blitzNounBox" class="blitz-noun-box ${flashCls}">
                <div id="blitzNounWord" class="font-display case-pop" style="font-size:clamp(32px,3.6vw,42px);font-weight:600">${esc(item.noun)}</div>
                <div id="blitzNounMeaning" class="text-muted" style="font-size:15px;margin-top:4px">${esc(item.meaning)}</div>
              </div>
              <div class="bento-3">
                <button type="button" class="gender-btn gender-btn--der" data-blitz-g="der">der <span class="font-mono" style="font-size:11px;opacity:0.75">(1)</span></button>
                <button type="button" class="gender-btn gender-btn--die" data-blitz-g="die">die <span class="font-mono" style="font-size:11px;opacity:0.75">(2)</span></button>
                <button type="button" class="gender-btn gender-btn--das" data-blitz-g="das">das <span class="font-mono" style="font-size:11px;opacity:0.75">(3)</span></button>
              </div>
              <div style="text-align:right">
                <button type="button" id="btnStopBlitz" class="btn btn--sm btn--ghost">End Round</button>
              </div>
            </div>
          `
          }
        </div>
      </div>
    `;

    const finishBlitz = () => {
      stopTimers();
      local.blitzActive = false;
      local.blitzFlash = '';
      local.blitzLastSummary = { score: local.blitzScore, correct: local.blitzCorrect };
      if (local.blitzCorrect >= 20) unlockTrophy('sniper');
      updateState((s) => {
        if (local.blitzScore > (s.v2.blitzBest || 0)) s.v2.blitzBest = local.blitzScore;
      });
      paintContent(false);
    };

    root.querySelector('#btnStartBlitz')?.addEventListener('click', () => {
      stopTimers();
      local.blitzPool = [...list].sort(() => Math.random() - 0.5);
      local.blitzIdx = 0;
      local.blitzLeft = 60;
      local.blitzScore = 0;
      local.blitzCombo = 0;
      local.blitzCorrect = 0;
      local.blitzFlash = '';
      local.blitzLastSummary = null;
      local.blitzActive = true;

      blitzTimer = setInterval(() => {
        local.blitzLeft--;
        const tb = stageEl.querySelector('#blitzTimerBadge');
        if (tb) tb.textContent = `${local.blitzLeft}s`;
        const rs = stageEl.querySelector('#blitzRingSec');
        if (rs) rs.textContent = `${local.blitzLeft}s`;
        const arc = stageEl.querySelector('#blitzRingArc');
        if (arc) {
          const nextOff = circ * (1 - Math.max(0, local.blitzLeft) / 60);
          arc.style.strokeDashoffset = nextOff.toFixed(2);
          arc.classList.toggle('is-warn', local.blitzLeft <= 15 && local.blitzLeft > 5);
          arc.classList.toggle('is-danger', local.blitzLeft <= 5);
        }
        if (local.blitzLeft <= 0) finishBlitz();
      }, 1000);
      paintContent(false);
    });

    root.querySelector('#btnStopBlitz')?.addEventListener('click', finishBlitz);

    const answerBlitz = (g) => {
      if (!local.blitzActive) return;
      const curItem = local.blitzPool[local.blitzIdx % Math.max(1, local.blitzPool.length)] || list[0];
      const ok = g === curItem.gender;
      if (ok) {
        local.blitzCombo++;
        local.blitzCorrect++;
        const pts = 10 + Math.min(10, local.blitzCombo);
        local.blitzScore += pts;
        addScore(5, false);
        bumpDailyMetric('blitzCorrect', 1);
        playSfx('correct');
      } else {
        local.blitzCombo = 0;
        playSfx('wrong');
      }
      local.blitzIdx++;

      // Update noun card & telemetry in-place so the SVG countdown ring transition stays seamless
      const nextItem = local.blitzPool[local.blitzIdx % Math.max(1, local.blitzPool.length)] || list[0];
      const wordEl = root.querySelector('#blitzNounWord');
      const meaningEl = root.querySelector('#blitzNounMeaning');
      const boxEl = root.querySelector('#blitzNounBox');
      const scoreBadge = root.querySelector('#blitzScoreBadge');
      const streakLbl = root.querySelector('#blitzStreakLbl');
      if (wordEl) {
        wordEl.textContent = nextItem.noun;
        wordEl.classList.remove('case-pop');
        void wordEl.offsetWidth;
        wordEl.classList.add('case-pop');
      }
      if (meaningEl) meaningEl.textContent = nextItem.meaning;
      if (scoreBadge) scoreBadge.textContent = `${local.blitzScore} pts · ${local.blitzCombo}x`;
      if (streakLbl) streakLbl.textContent = `${local.blitzCombo}x streak`;
      if (boxEl) {
        boxEl.classList.remove('is-hit', 'is-miss');
        void boxEl.offsetWidth;
        boxEl.classList.add(ok ? 'is-hit' : 'is-miss');
        if (blitzFlashTimer) clearTimeout(blitzFlashTimer);
        blitzFlashTimer = setTimeout(() => {
          blitzFlashTimer = null;
          boxEl.classList.remove('is-hit', 'is-miss');
        }, 260);
      }
    };

    root.querySelectorAll('[data-blitz-g]').forEach((b) => (b.onclick = () => answerBlitz(b.dataset.blitzG)));
    keyHandler = (e) => {
      if (!local.blitzActive) return;
      if (e.key === '1') answerBlitz('der');
      else if (e.key === '2') answerBlitz('die');
      else if (e.key === '3') answerBlitz('das');
    };
  }

  function paintDictation(root, list) {
    const item = list[local.dictIdx % list.length];
    root.innerHTML = `
      <div class="card panel stack-md">
        <div class="row-between">
          <span class="pill-badge pill-badge--accent">${esc(item.topic)} · ${local.dictIdx + 1}/${list.length}</span>
          <span id="dictWaveStatus" class="font-mono text-muted" style="font-size:11.5px">${ttsSpeaking && dictPlaying ? 'Speaking German…' : 'Press Play to hear sentence'}</span>
        </div>

        <!-- Live Audio Waveform Card -->
        <div id="dictWaveDeck" class="wave-deck ${ttsSpeaking && dictPlaying ? 'is-playing' : ''}" role="region" aria-label="Dictation audio waveform deck">
          <div class="row-between">
            <div class="row-wrap">
              <button type="button" class="btn btn--sm btn--primary" data-say-rate="1.0">${icon('volume', 14)} Play (1.0x)</button>
              <button type="button" class="btn btn--sm btn--secondary" data-say-rate="0.75">${icon('headphones', 14)} Slow (0.75x)</button>
            </div>
            <span class="font-mono text-muted" style="font-size:11px">de-DE · Hören &amp; Schreiben</span>
          </div>
          <div class="wave-deck__bars" aria-hidden="true">
            ${WAVE_BARS.map(
              (bh, i) => `<span class="wave-deck__bar" style="--bh:${bh}%;--bd:${i * 42}ms"></span>`
            ).join('')}
          </div>
        </div>

        <p class="text-muted" style="font-size:13.5px;font-style:italic">Hint: "${esc(item.en)}"</p>

        <input id="dictInput" data-german-input type="text" class="field-input" autocomplete="off" spellcheck="false"
          placeholder="Type the German sentence you hear (focus reveals ä ö ü ß dock)…" value="${esc(local.dictInputVal)}">

        <div class="row-between">
          <div class="row-wrap">
            <button type="button" id="btnDictCheck" class="btn btn--primary">${icon('check', 15)} Check Spelling</button>
            <button type="button" id="btnDictSave" class="btn btn--secondary">Save to Review</button>
          </div>
          <div class="row-wrap">
            <button type="button" id="btnDictPrev" class="btn btn--sm btn--ghost">${icon('chevronLeft', 14)} Prev</button>
            <button type="button" id="btnDictNext" class="btn btn--sm btn--ghost">Next ${icon('chevronRight', 14)}</button>
          </div>
        </div>

        ${
          local.dictLastDiff
            ? `
          <div class="rule-box stack-xs">
            <div class="row-between">
              <strong style="color:${local.dictLastDiff.acc >= 88 ? 'var(--success)' : 'var(--warning)'}">
                ${local.dictLastDiff.acc}% Accuracy ${local.dictLastDiff.acc >= 88 ? '· +10 XP' : ''}
              </strong>
              <span class="font-mono text-muted" style="font-size:11px">Red = typo · Blue = missing</span>
            </div>
            <div class="font-display" style="font-size:19px">${local.dictLastDiff.html}</div>
            <div class="text-muted" style="font-size:13px">Target: <strong style="color:var(--ink)">${esc(item.de)}</strong></div>
          </div>
        `
            : ''
        }
      </div>
    `;

    root.querySelectorAll('[data-say-rate]').forEach((b) => {
      b.onclick = () => {
        speakGerman(item.de, Number(b.dataset.sayRate), 'vocab-dict');
      };
    });

    const dictInpEl = root.querySelector('#dictInput');
    dictInpEl.oninput = (e) => { local.dictInputVal = e.target.value; };

    const runCheck = () => {
      const inp = root.querySelector('#dictInput');
      const typed = inp?.value || '';
      local.dictInputVal = typed;
      if (!typed.trim()) {
        toast('Listen to the sentence and type your answer first.');
        return;
      }
      const res = levenshteinDiffHtml(item.de, typed);
      local.dictLastDiff = res;
      if (res.acc >= 88) {
        addScore(10, true);
        bumpDailyMetric('dictCorrect', 1);
        updateState((s) => {
          if (!s.v2.dictSolved.includes(item.id)) s.v2.dictSolved.push(item.id);
        });
        playSfx('correct');
      } else {
        playSfx('wrong');
        recordMistake({
          id: item.id,
          type: 'exam',
          domain: 'hoeren',
          topic: `Dictation (${item.topic})`,
          prompt: item.en,
          sentence: item.de,
          correct: item.de,
          wrong: typed,
          rule: 'Check German noun capitalization and umlauts (ä, ö, ü, ß).',
        });
      }
      paintContent(false);
    };

    root.querySelector('#btnDictCheck').onclick = runCheck;
    dictInpEl.onkeydown = (e) => { if (e.key === 'Enter') runCheck(); };
    root.querySelector('#btnDictSave').onclick = () => {
      recordMistake({ id: item.id, type: 'exam', domain: 'hoeren', topic: `Dictation (${item.topic})`, prompt: item.en, sentence: item.de, correct: item.de, rule: 'Practice exact German orthography.' });
      toast('Saved sentence to Review Studio');
    };
    root.querySelector('#btnDictPrev').onclick = () => { stopSpeaking(); local.dictIdx = (local.dictIdx - 1 + list.length) % list.length; local.dictInputVal = ''; local.dictLastDiff = null; paintContent(false); };
    root.querySelector('#btnDictNext').onclick = () => { stopSpeaking(); local.dictIdx = (local.dictIdx + 1) % list.length; local.dictInputVal = ''; local.dictLastDiff = null; paintContent(false); };
  }

  function paintLiving(root, sceneList, questList) {
    const scene = sceneList[local.sceneIdx % sceneList.length];
    const hotspot = scene.hotspots.find((h) => h.id === local.hotspotId) || scene.hotspots[0];
    const huntTargets = scene.hotspots.filter((h) => h.gender === scene.huntGender);
    const quest = questList[local.questIdx % questList.length];
    const node = quest.nodes[Math.min(local.questNode, quest.nodes.length - 1)];

    root.innerHTML = `
      <div class="stack-md">
        <div class="row-wrap">
          <button type="button" class="chip-btn" aria-pressed="${local.livingTab === 'scenes'}" data-lt="scenes">Interactive German Scenes</button>
          <button type="button" class="chip-btn" aria-pressed="${local.livingTab === 'quest'}" data-lt="quest">Goethe Dialogue Quest</button>
        </div>

        ${
          local.livingTab === 'scenes'
            ? `
          <div class="strip-scroll">
            ${sceneList.map((sc, i) => `<button type="button" class="chip-btn" aria-pressed="${i === local.sceneIdx}" data-sc-idx="${i}">${esc(sc.title)}</button>`).join('')}
          </div>

          <div class="exercise-stage has-feedback">
            <div class="card panel stack-sm">
              <div class="row-between">
                <div>
                  <h3 class="font-display" style="font-size:18px">${esc(scene.title)}</h3>
                  <p class="text-muted" style="font-size:13px">${esc(scene.subtitle)}</p>
                </div>
                <button type="button" id="btnToggleHunt" class="btn btn--sm ${local.huntActive ? 'btn--accent' : 'btn--secondary'}">
                  ${local.huntActive ? `Hunting (${local.huntLeft}s · ${local.huntFound.length}/${huntTargets.length})` : 'Start Gender Hunt'}
                </button>
              </div>
              ${local.huntActive ? `<div class="tip-box">${esc(scene.huntPrompt)}</div>` : ''}
              <div class="scene-svg-wrap">
                <svg viewBox="0 0 760 360" style="width:100%;height:auto;display:block">
                  ${scene.svgBg}
                  ${scene.hotspots
                    .map((h) => {
                      const active = hotspot && h.id === hotspot.id;
                      const found = local.huntFound.includes(h.id);
                      return `
                      <g class="hotspot-dot" data-hs="${h.id}" tabindex="0" role="button" aria-label="${esc(h.word)}">
                        <circle cx="${h.x}" cy="${h.y}" r="${active ? 16 : 13}" fill="${found ? 'var(--success)' : 'var(--action)'}" stroke="var(--bg)" stroke-width="2.5"></circle>
                        <text x="${h.x}" y="${h.y + 4}" text-anchor="middle" font-family="var(--font-mono)" font-size="11" font-weight="600" fill="var(--action-ink)">${esc(h.gender)}</text>
                      </g>`;
                    })
                    .join('')}
                </svg>
              </div>
            </div>

            <aside class="card fb-card">
              <div class="row-between">
                <span class="pill-badge" style="color:var(--gender-${hotspot.gender})">${esc(hotspot.gender)} · ${esc(hotspot.plural)}</span>
                <button type="button" class="btn btn--sm btn--secondary" data-say="${esc(hotspot.phrase)}">${icon('volume', 14)} Speak</button>
              </div>
              <div class="fb-hero-sentence">${esc(hotspot.word)}</div>
              <div class="text-muted" style="font-size:14px">${esc(hotspot.en)}</div>
              <div class="rule-box">${esc(hotspot.phrase)}</div>
            </aside>
          </div>
        `
            : `
          <div class="stack-md">
            <div class="strip-scroll">
              ${questList.map((q, i) => `<button type="button" class="chip-btn" aria-pressed="${i === local.questIdx}" data-q-idx="${i}">${esc(q.title)}</button>`).join('')}
            </div>

            <div class="card panel stack-md">
              <div class="row-between">
                <div>
                  <span class="eyebrow">${esc(quest.npc)}</span>
                  <h3 class="font-display" style="font-size:20px">${esc(quest.title)}</h3>
                </div>
                <span class="pill-badge pill-badge--accent">Politeness: ${local.questPolite}%</span>
              </div>

              <div class="rule-box">
                <div class="row-between">
                  <strong style="font-size:16px">${esc(node.npcText)}</strong>
                  <button type="button" class="btn btn--sm btn--ghost" data-say="${esc(node.npcText)}">${icon('volume', 14)}</button>
                </div>
                <div class="text-muted" style="font-size:13px;margin-top:4px">${esc(node.npcEn)}</div>
              </div>

              ${local.questFeedback ? `<div class="tip-box">${esc(local.questFeedback)}</div>` : ''}

              <div class="stack-xs">
                ${node.choices
                  .map(
                    (c, idx) => `
                  <button type="button" class="option-btn" data-q-choice="${idx}">
                    <span class="option-key">${idx + 1}</span>
                    <span>${esc(c.text)}</span>
                  </button>`
                  )
                  .join('')}
              </div>

              ${
                node.end
                  ? `<div class="row-between" style="padding-top:8px;border-top:1px solid var(--line)">
                      <span class="text-muted" style="font-size:13px">End of scenario reached.</span>
                      <button type="button" id="btnResetQuest" class="btn btn--sm btn--primary">Restart Scenario</button>
                    </div>`
                  : ''
              }
            </div>
          </div>
        `
        }
      </div>
    `;

    root.querySelectorAll('[data-lt]').forEach((b) => (b.onclick = () => { local.livingTab = b.dataset.lt; paintContent(false); }));
    root.querySelectorAll('[data-sc-idx]').forEach((b) => {
      b.onclick = () => {
        stopTimers();
        local.huntActive = false;
        local.sceneIdx = Number(b.dataset.scIdx);
        local.hotspotId = null;
        paintContent(false);
      };
    });
    root.querySelectorAll('[data-say]').forEach((b) => (b.onclick = () => speakGerman(b.dataset.say)));

    root.querySelectorAll('[data-hs]').forEach((g) => {
      g.onclick = () => {
        const hs = scene.hotspots.find((h) => h.id === g.dataset.hs);
        if (!hs) return;
        local.hotspotId = hs.id;
        bumpDailyMetric('sceneTaps', 1);
        updateState((s) => {
          if (!s.v2.hotspotsSeen.includes(hs.id)) s.v2.hotspotsSeen.push(hs.id);
        });
        speakGerman(hs.word);
        if (local.huntActive) {
          if (hs.gender === scene.huntGender && !local.huntFound.includes(hs.id)) {
            local.huntFound.push(hs.id);
            playSfx('correct');
            addScore(10, true);
            if (local.huntFound.length >= huntTargets.length) {
              stopTimers();
              local.huntActive = false;
              toast('Scavenger Hunt Complete! +20 Bonus XP');
              addScore(20, false);
            }
          } else if (hs.gender !== scene.huntGender) {
            playSfx('wrong');
          }
        }
        paintContent(false);
      };
    });

    root.querySelector('#btnToggleHunt')?.addEventListener('click', () => {
      if (local.huntActive) {
        stopTimers();
        local.huntActive = false;
        paintContent(false);
        return;
      }
      local.huntActive = true;
      local.huntLeft = 30;
      local.huntFound = [];
      huntTimer = setInterval(() => {
        local.huntLeft--;
        if (local.huntLeft <= 0) {
          stopTimers();
          local.huntActive = false;
          toast('Time up on Scavenger Hunt!');
        }
        paintContent(false);
      }, 1000);
      paintContent(false);
    });

    root.querySelectorAll('[data-q-idx]').forEach((b) => {
      b.onclick = () => {
        local.questIdx = Number(b.dataset.qIdx);
        local.questNode = 0;
        local.questPolite = 50;
        local.questFeedback = null;
        paintContent(false);
      };
    });
    root.querySelectorAll('[data-q-choice]').forEach((b) => {
      b.onclick = () => {
        const ch = node.choices[Number(b.dataset.qChoice)];
        local.questPolite = Math.max(0, Math.min(100, local.questPolite + ch.polite));
        local.questFeedback = ch.tip;
        addScore(ch.xp || 10, true);
        playSfx(ch.polite > 0 ? 'correct' : 'wrong');
        speakGerman(ch.text);
        if (typeof ch.next === 'number') local.questNode = ch.next;
        paintContent(false);
      };
    });
    root.querySelector('#btnResetQuest')?.addEventListener('click', () => {
      local.questNode = 0;
      local.questPolite = 50;
      local.questFeedback = null;
      paintContent(false);
    });
  }

  const onKey = (e) => {
    if (keyHandler) keyHandler(e);
  };
  document.addEventListener('keydown', onKey);
  paintContent(false);

  return {
    updateSub(nextSub) {
      stopTimers();
      local.blitzActive = false;
      local.huntActive = false;
      activeSub = nextSub;
      stageEl.querySelectorAll('[data-v-tab]').forEach((btn) => {
        btn.setAttribute('aria-selected', String(btn.dataset.vTab === activeSub));
      });
      paintContent(true);
    },
    unmount() {
      stopTimers();
      local.blitzActive = false;
      local.huntActive = false;
      local.blitzFlash = '';
      unsubTTS();
      shaderHandle?.destroy();
      if (cleanupTabInd) cleanupTabInd();
      document.removeEventListener('keydown', onKey);
    },
  };
}
