/* ==========================================================================
   Goethe A1 Studio v4 — Grammar Studio
   Lobby-scale fluted-glass WebGL Hero + Live Interactive V2 Syntax Flow,
   5 Views: Grammar Lab (8 Topics + 235 Quiz Bank), V2 Satzklammer (FLIP),
   Case Explorer (Animated Morph Highlights), Fehler finden,
   Preposition Matrix (Interactive Wo? vs. Wohin? Spatial Diagram).
   ========================================================================== */

import { loadMany } from '../core/data.js';
import {
  getState,
  addScore,
  saveCheckpoint,
  updateSrs,
  recordMistake,
  unlockTrophy,
  updateState,
} from '../core/state.js';
import { navigate } from '../core/router.js';
import { mountHeroShader, bindShaderPauseButton, isShaderPaused } from '../core/shader.js';
import { initTabIndicator, flipMove, animateHeroEntrance, animatePaneIn } from '../core/motion.js';
import { speakGerman } from '../core/tts.js';
import { playSfx } from '../core/soundscape.js';
import { toast } from '../core/toast.js';
import { icon, mArrow, esc, stripEmoji } from '../core/icons.js';

const SUBTABS = [
  { id: 'lab', label: 'Grammar Lab' },
  { id: 'v2', label: 'V2 Satzklammer' },
  { id: 'transformer', label: 'Case Explorer' },
  { id: 'hunter', label: 'Fehler finden' },
  { id: 'matrix', label: 'Preposition Matrix' },
];

const STUDY_PATHS = [
  { id: 'all', label: 'All 235 Drills' },
  { id: 'Prepositions', label: 'Prepositions (80)' },
  { id: 'Grammar', label: 'Verbs & Syntax (80)' },
  { id: 'Everyday Sayings', label: 'Speaking & Notice (75)' },
];

const V2_HERO_PRESETS = [
  {
    id: 'aussage',
    label: 'Aussagesatz',
    slots: [
      { tag: 'Pos 1 · Vorfeld', word: 'Heute', kind: 'pos1' },
      { tag: 'Pos 2 · V2 Verb', word: 'fahre', kind: 'verb' },
      { tag: 'Mittelfeld', word: 'ich mit dem Bus', kind: 'mid' },
      { tag: 'Satzende', word: 'nach Hause.', kind: 'end' },
    ],
    sentence: 'Heute fahre ich mit dem Bus nach Hause.',
    note: 'Time in Position 1 keeps the conjugated verb locked in Position 2.',
  },
  {
    id: 'modal',
    label: 'Modalverb',
    slots: [
      { tag: 'Pos 1 · Subject', word: 'Ich', kind: 'pos1' },
      { tag: 'Pos 2 · Modal', word: 'möchte', kind: 'verb' },
      { tag: 'Mittelfeld', word: 'einen Kaffee', kind: 'mid' },
      { tag: 'End · Infinitiv', word: 'trinken.', kind: 'end' },
    ],
    sentence: 'Ich möchte einen Kaffee trinken.',
    note: 'Modal verb takes Position 2; infinitive closes the sentence bracket.',
  },
  {
    id: 'trennbar',
    label: 'Trennbar',
    slots: [
      { tag: 'Pos 1 · Subject', word: 'Der Zug', kind: 'pos1' },
      { tag: 'Pos 2 · Stem', word: 'fährt', kind: 'verb' },
      { tag: 'Mittelfeld', word: 'um neun Uhr', kind: 'mid' },
      { tag: 'End · Präfix', word: 'ab.', kind: 'end' },
    ],
    sentence: 'Der Zug fährt um neun Uhr ab.',
    note: 'Separable prefix (abfahren → fährt … ab) anchors the right bracket.',
  },
];

const SPATIAL_PREPS = [
  {
    id: 'auf',
    label: 'auf (on)',
    woSentence: 'Das Buch liegt auf dem Tisch.',
    woEn: 'The book is lying on the table. (static location)',
    woVerb: 'liegt (lies)',
    woHighlight: 'auf dem Tisch',
    wohinSentence: 'Ich lege das Buch auf den Tisch.',
    wohinEn: 'I put the book onto the table. (movement toward)',
    wohinVerb: 'lege (lay/put)',
    wohinHighlight: 'auf den Tisch',
    objLabel: 'Buch',
    woPos: [180, 96],
    wohinStart: [68, 42],
    arrowPath: 'M 86 46 Q 140 24 172 80',
  },
  {
    id: 'in',
    label: 'in (in / into)',
    woSentence: 'Der Apfel ist in der Tasche.',
    woEn: 'The apple is inside the bag. (static location)',
    woVerb: 'ist (is)',
    woHighlight: 'in der Tasche',
    wohinSentence: 'Ich lege den Apfel in die Tasche.',
    wohinEn: 'I place the apple into the bag. (movement inside)',
    wohinVerb: 'lege (put)',
    wohinHighlight: 'in die Tasche',
    objLabel: 'Apfel',
    woPos: [286, 134],
    wohinStart: [216, 48],
    arrowPath: 'M 228 56 Q 272 52 284 114',
  },
  {
    id: 'unter',
    label: 'unter (under)',
    woSentence: 'Die Katze sitzt unter dem Tisch.',
    woEn: 'The cat is sitting under the table. (static location)',
    woVerb: 'sitzt (sits)',
    woHighlight: 'unter dem Tisch',
    wohinSentence: 'Die Katze läuft unter den Tisch.',
    wohinEn: 'The cat runs under the table. (movement toward)',
    wohinVerb: 'läuft (runs)',
    wohinHighlight: 'unter den Tisch',
    objLabel: 'Katze',
    woPos: [180, 152],
    wohinStart: [64, 152],
    arrowPath: 'M 86 152 Q 124 134 160 150',
  },
  {
    id: 'neben',
    label: 'neben (next to)',
    woSentence: 'Der Stuhl steht neben dem Tisch.',
    woEn: 'The chair is standing next to the table. (static location)',
    woVerb: 'steht (stands)',
    woHighlight: 'neben dem Tisch',
    wohinSentence: 'Ich stelle den Stuhl neben den Tisch.',
    wohinEn: 'I move the chair next to the table. (movement toward)',
    wohinVerb: 'stelle (place)',
    wohinHighlight: 'neben den Tisch',
    objLabel: 'Stuhl',
    woPos: [104, 132],
    wohinStart: [46, 86],
    arrowPath: 'M 58 92 Q 86 84 98 114',
  },
];

let local = {
  labSource: 'topics',
  topicIdx: 0,
  topicQIdx: 0,
  bankPath: 'all',
  bankIdx: 0,
  showBlueprint: false,
  answered: null,
  glossWord: null,
  puzIdx: 0,
  puzSelected: [],
  puzResult: null,
  caseGender: 'maskulin',
  caseId: 'nominativ',
  caseDet: 'bestimmt',
  hunterIdx: 0,
  hunterSolved: false,
  hunterWrongIdx: null,
  matrixFilter: 'all',
  spatialMode: 'wo', // 'wo' | 'wohin'
  spatialPrep: 'auf',
  heroPresetIdx: 0,
};

function renderInteractiveWords(text, glossDict) {
  return String(text || '')
    .split(/(\s+)/)
    .map((part) => {
      if (/^\s+$/.test(part)) return part;
      const clean = part.toLowerCase().replace(/[^a-zäöüß0-9]/g, '');
      const hasGloss = clean && glossDict && glossDict[clean];
      if (!hasGloss) return esc(part);
      return `<button type="button" class="gloss-token" data-gloss-word="${esc(clean)}" title="Inspect German word">${esc(part)}</button>`;
    })
    .join('');
}

export async function renderGrammar(stageEl, initialSub = 'lab', { isStale } = {}) {
  const { grammarTopics, quiz, puzzles, errorHunter, caseTransformer, extras } = await loadMany([
    'grammarTopics',
    'quiz',
    'puzzles',
    'errorHunter',
    'caseTransformer',
    'extras',
  ]);
  if (isStale?.()) return null;

  let activeSub = initialSub;
  const state = getState();
  const glossDict = extras?.glossDict || {};

  if (local.topicIdx === 0 && state.checkpoints?.currentGrammarTopicId) {
    const found = grammarTopics.findIndex((t) => t.id === state.checkpoints.currentGrammarTopicId);
    if (found >= 0) local.topicIdx = found;
  }

  let cleanupTabInd = null;
  let keyHandler = null;
  let heroCycleTimer = null;
  let heroHoverPaused = false;
  let heroManualLock = false;

  const getSolvedV2Count = () => getState().v2?.puzzlesSolved?.length || 0;

  // 1. Mount persistent Lobby-scale Studio Hero + Subtab Shell ONCE
  stageEl.innerHTML = `
    <div class="stack-lg">
      <section class="studio-hero" aria-labelledby="gramHeroTitle">
        <div id="gramShaderBg" class="studio-hero__fx" aria-hidden="true"></div>

        <div class="studio-hero__content">
          <span class="pill-badge pill-badge--accent" data-hero-stagger>
            ${icon('grammar', 13)} Studio 01 · Syntax &amp; Cases
          </span>
          <h1 id="gramHeroTitle" class="studio-hero__title" data-hero-title>
            Grammar &amp; Satzbau.
          </h1>
          <p class="studio-hero__lead" data-hero-stagger>
            Lock the conjugated verb into Position 2, drill Akkusativ and Dativ shifts, spot classic A1 traps, and master two-way prepositions.
          </p>
          <div class="studio-hero__actions" data-hero-stagger>
            <button type="button" id="btnGramHeroV2" class="btn btn--primary">
              ${icon('layers', 16)}
              <span>Build V2 Sentences</span>
              ${mArrow()}
            </button>
            <button type="button" id="btnGramHeroMatrix" class="btn btn--secondary">
              <span>Wo? vs. Wohin? Matrix</span>
            </button>
          </div>
          <div id="gramHeroFact" class="studio-hero__fact" data-hero-stagger>
            8 rule labs · ${quiz.length} exam drills · ${getSolvedV2Count()}/${puzzles.length} V2 puzzles solved
          </div>
        </div>

        <div class="studio-hero__visual" data-hero-stagger>
          <div id="gramHeroVisual" class="hero-visual-card" aria-label="Interactive V2 Syntax Flow Diagram"></div>
        </div>

        <button type="button" id="btnPauseGramFx" class="fx-pause-btn" aria-label="${isShaderPaused() ? 'Play background shader' : 'Pause background shader'}" title="Pause or resume background shader">
          ${icon(isShaderPaused() ? 'play' : 'pause', 13)}
        </button>
      </section>

      <div class="studio-subbar">
        <div class="tabs" role="tablist" aria-label="Grammar Studio views" id="gramTabList">
          ${SUBTABS.map(
            (t) =>
              `<button type="button" class="tab" role="tab" aria-selected="${t.id === activeSub}" data-gram-tab="${t.id}">${esc(t.label)}</button>`
          ).join('')}
        </div>
        <span class="studio-subbar__meta" id="gramSubHint">Keys 1–4 select · Space advances</span>
      </div>

      <div id="gramContent"></div>
    </div>
  `;

  // Mount curated fluted-glass shader & entrance
  const shaderHandle = mountHeroShader(stageEl.querySelector('#gramShaderBg'), state.theme, 'fluted-glass');
  bindShaderPauseButton(stageEl.querySelector('#btnPauseGramFx'));
  animateHeroEntrance(stageEl.querySelector('.studio-hero'));

  cleanupTabInd = initTabIndicator(stageEl.querySelector('#gramTabList'));

  stageEl.querySelector('#btnGramHeroV2').onclick = () => navigate('#/grammar/v2');
  stageEl.querySelector('#btnGramHeroMatrix').onclick = () => navigate('#/grammar/matrix');

  stageEl.querySelectorAll('[data-gram-tab]').forEach((btn) => {
    btn.onclick = () => {
      local.answered = null;
      local.glossWord = null;
      navigate(`#/grammar/${btn.dataset.gramTab}`);
    };
  });

  function updateHeroFact() {
    const factEl = stageEl.querySelector('#gramHeroFact');
    if (factEl) {
      factEl.textContent = `8 rule labs · ${quiz.length} exam drills · ${getSolvedV2Count()}/${puzzles.length} V2 puzzles solved`;
    }
  }

  function renderHeroSyntaxFlow(animateTokens = false) {
    const host = stageEl.querySelector('#gramHeroVisual');
    if (!host) return;
    const preset = V2_HERO_PRESETS[local.heroPresetIdx % V2_HERO_PRESETS.length];

    host.innerHTML = `
      <div class="row-between">
        <span class="eyebrow">Live V2 Syntax Rail</span>
        <button type="button" id="btnHeroSayV2" class="btn btn--sm btn--ghost" title="Pronounce A1 syntax model">
          ${icon('volume', 13)} Speak
        </button>
      </div>

      <div class="v2-flow-presets" role="group" aria-label="German syntax structures">
        ${V2_HERO_PRESETS.map(
          (p, i) =>
            `<button type="button" class="v2-preset-btn" aria-pressed="${i === local.heroPresetIdx}" data-v2-preset="${i}">${esc(p.label)}</button>`
        ).join('')}
      </div>

      <div class="v2-flow-track">
        <svg class="v2-flow-svg" viewBox="0 0 320 22" preserveAspectRatio="none" aria-hidden="true">
          <path class="v2-rail-base" d="M 10 11 L 310 11"></path>
          <path class="v2-rail-pulse" d="M 10 11 L 310 11"></path>
          <circle cx="14" cy="11" r="3.5" fill="var(--ink)"></circle>
          <circle cx="114" cy="11" r="4.5" fill="var(--accent-text)"></circle>
          <circle cx="214" cy="11" r="3.5" fill="var(--ink)"></circle>
          <circle cx="306" cy="11" r="3.5" fill="var(--ink)"></circle>
        </svg>

        <div class="v2-flow-nodes">
          ${preset.slots
            .map(
              (sl) => `
            <div class="v2-node ${sl.kind === 'verb' ? 'v2-node--verb' : sl.kind === 'end' ? 'v2-node--end' : ''} ${animateTokens ? 'is-morph' : ''}">
              <span class="v2-node__tag">
                <span>${esc(sl.tag)}</span>
                ${sl.kind === 'verb' ? '<span class="v2-live-dot" aria-hidden="true"></span>' : ''}
              </span>
              <span class="v2-node__word">${esc(sl.word)}</span>
            </div>
          `
            )
            .join('')}
        </div>
      </div>

      <p class="text-muted" style="font-size:12px;line-height:1.45">${esc(preset.note)}</p>
    `;

    host.querySelectorAll('[data-v2-preset]').forEach((b) => {
      b.onclick = () => {
        heroManualLock = true;
        local.heroPresetIdx = Number(b.dataset.v2Preset);
        renderHeroSyntaxFlow(true);
      };
    });
    host.querySelector('#btnHeroSayV2')?.addEventListener('click', () => speakGerman(preset.sentence, null, 'grammar-hero'));
  }

  const heroVisHost = stageEl.querySelector('#gramHeroVisual');
  heroVisHost?.addEventListener('pointerenter', () => { heroHoverPaused = true; });
  heroVisHost?.addEventListener('pointerleave', () => { heroHoverPaused = false; });

  renderHeroSyntaxFlow(false);
  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reducedMotion) {
    heroCycleTimer = setInterval(() => {
      if (heroHoverPaused || heroManualLock || isShaderPaused() || document.hidden) return;
      if (heroVisHost && heroVisHost.contains(document.activeElement)) return;
      local.heroPresetIdx = (local.heroPresetIdx + 1) % V2_HERO_PRESETS.length;
      renderHeroSyntaxFlow(true);
    }, 3600);
  }

  const paintContent = (withPaneAnim = false) => {
    const contentEl = stageEl.querySelector('#gramContent');
    if (!contentEl) return;
    keyHandler = null;
    updateHeroFact();

    const subHint = stageEl.querySelector('#gramSubHint');
    if (subHint) {
      const hints = {
        lab: 'Keys 1–4 select · Space next drill',
        v2: 'Click tiles to snap into V2 Satzklammer',
        transformer: 'Compare Nominativ → Akkusativ → Dativ shifts',
        hunter: 'Click the single flawed German token',
        matrix: 'Toggle Wo? (Dativ) vs. Wohin? (Akkusativ)',
      };
      subHint.textContent = hints[activeSub] || '';
    }

    if (activeSub === 'lab') paintLab(contentEl, grammarTopics, quiz, glossDict);
    else if (activeSub === 'v2') paintV2(contentEl, puzzles);
    else if (activeSub === 'transformer') paintCaseExplorer(contentEl, caseTransformer);
    else if (activeSub === 'hunter') paintErrorHunter(contentEl, errorHunter);
    else if (activeSub === 'matrix') paintMatrix(contentEl);

    if (withPaneAnim) animatePaneIn(contentEl);
  };

  function paintLab(root, topics, quizBank, dict) {
    const filteredBank = local.bankPath === 'all' ? quizBank : quizBank.filter((q) => q.domain === local.bankPath);
    const activeTopic = topics[local.topicIdx % topics.length];
    const topicQs = activeTopic.questions || activeTopic.sentences || [];

    const item =
      local.labSource === 'topics'
        ? topicQs[local.topicQIdx % Math.max(1, topicQs.length)]
        : filteredBank[local.bankIdx % Math.max(1, filteredBank.length)];

    const rawPrompt = item?.template || item?.question || item?.q || '';
    const promptWithBlank = rawPrompt.replace('{0}', '______');
    const resolvedAnswerWord = item?.options?.[item.answer] || '';
    const heroSentence =
      item?.full_sentence ||
      rawPrompt.replace('{0}', resolvedAnswerWord).replace('___', resolvedAnswerWord);

    const hasFb = Boolean(local.answered);

    root.innerHTML = `
      <div class="stack-md">
        <div class="card panel--compact row-between">
          <div class="row-wrap">
            <button type="button" class="chip-btn" aria-pressed="${local.labSource === 'topics'}" data-src="topics">8 Core Topic Labs</button>
            <button type="button" class="chip-btn" aria-pressed="${local.labSource === 'bank'}" data-src="bank">235 Guided Exam Drills</button>
          </div>
          ${
            local.labSource === 'topics'
              ? `<button type="button" id="btnBlueprint" class="btn btn--sm btn--secondary" aria-pressed="${local.showBlueprint}">${icon('book', 14)} ${local.showBlueprint ? 'Hide Rule Blueprint' : 'Topic Blueprint'}</button>`
              : `<span class="font-mono text-muted" style="font-size:12px">Keys 1–4 select · Space next</span>`
          }
        </div>

        <div class="strip-scroll">
          ${
            local.labSource === 'topics'
              ? topics
                  .map(
                    (t, idx) =>
                      `<button type="button" class="chip-btn" aria-pressed="${idx === local.topicIdx}" data-topic-idx="${idx}">${esc(t.title)}</button>`
                  )
                  .join('')
              : STUDY_PATHS.map(
                  (p) =>
                    `<button type="button" class="chip-btn" aria-pressed="${p.id === local.bankPath}" data-bank-path="${p.id}">${esc(p.label)}</button>`
                ).join('')
          }
        </div>

        ${
          local.labSource === 'topics' && local.showBlueprint && activeTopic.blueprint
            ? `
          <div class="card panel stack-sm">
            <div class="row-between">
              <strong class="font-display" style="font-size:17px">${esc(activeTopic.title)} — Grammar Blueprint</strong>
              <span class="pill-badge pill-badge--accent">${esc(activeTopic.blueprint.satzklammer || 'A1 Syntax')}</span>
            </div>
            <p class="text-secondary" style="font-size:14px">${esc(activeTopic.blueprint.coreRule)}</p>
            <div class="row-wrap">
              ${(activeTopic.blueprint.anchorBadges || [])
                .map((b) => `<span class="pill-badge"><strong>${esc(stripEmoji(b.label))}</strong>: ${esc(stripEmoji(b.text))}</span>`)
                .join('')}
            </div>
            ${activeTopic.blueprint.visualTable ? `<div class="ref-content">${stripEmoji(activeTopic.blueprint.visualTable)}</div>` : ''}
            ${activeTopic.blueprint.examTrap ? `<div class="tip-box">${esc(stripEmoji(activeTopic.blueprint.examTrap))}</div>` : ''}
            ${activeTopic.blueprint.a1Pillars ? `<div class="ref-content">${stripEmoji(activeTopic.blueprint.a1Pillars)}</div>` : ''}
          </div>
        `
            : ''
        }

        <div class="exercise-stage ${hasFb ? 'has-feedback' : ''}">
          <div class="card panel stack-md">
            <div class="row-between">
              <span class="pill-badge">
                ${
                  local.labSource === 'topics'
                    ? `${esc(activeTopic.title)} · ${local.topicQIdx + 1}/${topicQs.length}`
                    : `${esc(item?.category || item?.domain || 'Drill')} · ${local.bankIdx + 1}/${filteredBank.length}`
                }
              </span>
              <button type="button" id="btnSayPrompt" class="btn btn--sm btn--secondary">
                ${icon('volume', 14)} Listen
              </button>
            </div>

            <div class="prompt-sentence">
              ${renderInteractiveWords(promptWithBlank, dict)}
            </div>

            ${
              local.glossWord
                ? `<div class="pill-badge pill-badge--accent" style="align-self:flex-start">
                    <strong>${esc(local.glossWord.word)}</strong>: ${esc(local.glossWord.meaning)}
                  </div>`
                : `<div class="text-muted" style="font-size:12px">Click underlined German words to inspect their A1 gloss.</div>`
            }

            <div class="option-grid">
              ${(item?.options || [])
                .map((opt, idx) => {
                  let cls = 'option-btn';
                  if (local.answered) {
                    if (idx === item.answer) cls += ' is-correct';
                    else if (idx === local.answered.selected) cls += ' is-wrong';
                  }
                  return `
                    <button type="button" class="${cls}" data-opt="${idx}" ${local.answered ? 'disabled' : ''}>
                      <span class="option-key">${idx + 1}</span>
                      <span>${esc(opt)}</span>
                    </button>
                  `;
                })
                .join('')}
            </div>

            <div class="row-between" style="padding-top:8px;border-top:1px solid var(--line)">
              <button type="button" id="btnPrevQ" class="btn btn--sm btn--ghost">${icon('chevronLeft', 15)} Previous</button>
              <button type="button" id="btnNextQ" class="btn btn--sm btn--primary">Next Question ${icon('chevronRight', 15)}</button>
            </div>
          </div>

          ${
            hasFb
              ? `
            <aside class="card fb-card feedback-dock ${local.answered.correct ? 'is-pass' : 'is-fail'}" aria-live="polite">
              <div class="row-between">
                <span class="pill-badge ${local.answered.correct ? 'pill-badge--success' : 'pill-badge--error'}">
                  ${icon(local.answered.correct ? 'check' : 'x', 13)}
                  ${local.answered.correct ? 'Correct · +10 XP' : 'Check Rule'}
                </span>
                <button type="button" id="btnSayFull" class="btn btn--sm btn--ghost">${icon('volume', 14)} Play Full</button>
              </div>

              <div class="fb-hero-sentence">${esc(heroSentence)}</div>
              ${item?.translation ? `<div class="text-muted" style="font-size:13.5px;font-style:italic">${esc(item.translation)}</div>` : ''}

              ${
                Array.isArray(item?.chips) && item.chips.length
                  ? `<div class="chip-pairs">${item.chips
                      .map((c) => `<span class="semantic-chip"><strong>${esc(c.de)}</strong><span>${esc(c.en)}</span></span>`)
                      .join('')}</div>`
                  : ''
              }

              ${item?.rule ? `<div class="rule-box"><strong>Rule:</strong> ${esc(item.rule)}</div>` : ''}
              ${item?.tip ? `<div class="tip-box"><strong>Exam Tip:</strong> ${esc(item.tip)}</div>` : ''}

              <div class="row-wrap" style="margin-top:auto">
                <button type="button" id="btnSaveSrs" class="btn btn--sm btn--secondary">Save to SRS</button>
                <button type="button" id="btnNextFromFb" class="btn btn--sm btn--primary">Continue ${icon('chevronRight', 14)}</button>
              </div>
            </aside>
          `
              : ''
          }
        </div>
      </div>
    `;

    root.querySelectorAll('[data-src]').forEach((b) => {
      b.onclick = () => {
        local.labSource = b.dataset.src;
        local.answered = null;
        local.glossWord = null;
        paintContent(false);
      };
    });

    root.querySelectorAll('[data-topic-idx]').forEach((b) => {
      b.onclick = () => {
        local.topicIdx = Number(b.dataset.topicIdx);
        local.topicQIdx = 0;
        local.answered = null;
        local.glossWord = null;
        saveCheckpoint('currentGrammarTopicId', topics[local.topicIdx].id);
        paintContent(false);
      };
    });

    root.querySelectorAll('[data-bank-path]').forEach((b) => {
      b.onclick = () => {
        local.bankPath = b.dataset.bankPath;
        local.bankIdx = 0;
        local.answered = null;
        local.glossWord = null;
        paintContent(false);
      };
    });

    root.querySelector('#btnBlueprint')?.addEventListener('click', () => {
      local.showBlueprint = !local.showBlueprint;
      paintContent(false);
    });

    root.querySelectorAll('[data-gloss-word]').forEach((b) => {
      b.onclick = () => {
        const w = b.dataset.glossWord;
        local.glossWord = { word: w, meaning: dict[w] };
        paintContent(false);
      };
    });

    root.querySelector('#btnSayPrompt')?.addEventListener('click', () => speakGerman(heroSentence));
    root.querySelector('#btnSayFull')?.addEventListener('click', () => speakGerman(heroSentence));

    const chooseOption = (idx) => {
      if (local.answered || !item) return;
      const correct = idx === item.answer;
      local.answered = { selected: idx, correct, item };
      if (correct) {
        addScore(10, true);
        playSfx('correct');
        updateSrs({ id: item.id, type: 'grammar', label: heroSentence, answer: resolvedAnswerWord, rule: item.rule }, true);
      } else {
        playSfx('wrong');
        recordMistake({
          id: item.id,
          type: 'grammar',
          domain: 'grammar',
          topic: item.category || activeTopic.title,
          prompt: promptWithBlank,
          sentence: heroSentence,
          correct: resolvedAnswerWord,
          wrong: item.options[idx],
          rule: item.rule || item.explanation || '',
        });
      }
      speakGerman(heroSentence);
      paintContent(false);
    };

    root.querySelectorAll('[data-opt]').forEach((b) => {
      b.onclick = () => chooseOption(Number(b.dataset.opt));
    });

    const stepNext = (dir = 1) => {
      local.answered = null;
      local.glossWord = null;
      if (local.labSource === 'topics') {
        local.topicQIdx = (local.topicQIdx + dir + topicQs.length) % topicQs.length;
      } else {
        local.bankIdx = (local.bankIdx + dir + filteredBank.length) % filteredBank.length;
        saveCheckpoint('quiz', local.bankIdx);
      }
      paintContent(false);
    };

    root.querySelector('#btnPrevQ')?.addEventListener('click', () => stepNext(-1));
    root.querySelector('#btnNextQ')?.addEventListener('click', () => stepNext(1));
    root.querySelector('#btnNextFromFb')?.addEventListener('click', () => stepNext(1));
    root.querySelector('#btnSaveSrs')?.addEventListener('click', () => {
      updateSrs({ id: item.id, type: 'grammar', label: heroSentence, answer: resolvedAnswerWord, rule: item.rule }, false);
      toast('Saved to Review Studio Leitner queue');
    });

    keyHandler = (e) => {
      if (e.target.matches('input,textarea,select')) return;
      if (['1', '2', '3', '4'].includes(e.key)) {
        const idx = Number(e.key) - 1;
        if (!local.answered && item?.options?.[idx] !== undefined) chooseOption(idx);
      } else if (e.key === ' ') {
        e.preventDefault();
        stepNext(1);
      }
    };
  }

  function paintV2(root, puzzleList) {
    const puz = puzzleList[local.puzIdx % puzzleList.length];
    const selectedSet = new Set(local.puzSelected);
    const remaining = puz.scrambled
      .map((word, origIdx) => ({ word, origIdx }))
      .filter(({ origIdx }) => !selectedSet.has(origIdx));

    const hasFb = local.puzResult !== null;

    root.innerHTML = `
      <div class="exercise-stage ${hasFb ? 'has-feedback' : ''}">
        <div id="v2BuilderBox" class="card panel stack-md">
          <div class="row-between">
            <span class="pill-badge pill-badge--accent">${esc(puz.case || puz.category)}</span>
            <span class="font-mono text-muted" style="font-size:12px">Puzzle ${local.puzIdx + 1} / ${puzzleList.length}</span>
          </div>

          <div class="stack-xs">
            <span class="eyebrow">Arrange into German V2 Syntax</span>
            <div class="prompt-sentence">"${esc(puz.english)}"</div>
          </div>

          <div class="v2-slot-zone ${local.puzResult === true ? 'is-correct' : local.puzResult === false ? 'is-wrong' : ''}">
            ${
              local.puzSelected.length
                ? local.puzSelected
                    .map(
                      (origIdx, posIdx) =>
                        `<button type="button" class="word-tile" data-flip-key="tok-${origIdx}" data-rm-slot="${posIdx}">
                          <span class="word-tile__pos">${posIdx === 1 ? 'V2' : posIdx + 1}</span>
                          <span>${esc(puz.scrambled[origIdx])}</span>
                        </button>`
                    )
                    .join('')
                : '<span class="text-muted" style="font-size:14px">Click word tiles below to snap them into Position 1, Position 2 (Verb), and end-bracket…</span>'
            }
          </div>

          <div class="row-wrap">
            ${remaining
              .map(
                ({ word, origIdx }) =>
                  `<button type="button" class="word-tile" data-flip-key="tok-${origIdx}" data-add-word="${origIdx}">${esc(word)}</button>`
              )
              .join('')}
          </div>

          <div class="row-between" style="padding-top:10px;border-top:1px solid var(--line)">
            <div class="row-wrap">
              <button type="button" id="btnPuzPrev" class="btn btn--sm btn--ghost">${icon('chevronLeft', 14)} Prev</button>
              <button type="button" id="btnPuzClear" class="btn btn--sm btn--ghost">Clear</button>
            </div>
            <div class="row-wrap">
              <button type="button" id="btnPuzCheck" class="btn btn--primary" ${local.puzSelected.length === 0 ? 'disabled' : ''}>Check Sentence</button>
              <button type="button" id="btnPuzNext" class="btn btn--secondary">Next ${icon('chevronRight', 14)}</button>
            </div>
          </div>
        </div>

        ${
          hasFb
            ? `
          <aside class="card fb-card feedback-dock ${local.puzResult ? 'is-pass' : 'is-fail'}">
            <div class="row-between">
              <span class="pill-badge ${local.puzResult ? 'pill-badge--success' : 'pill-badge--error'}">
                ${local.puzResult ? 'Perfect V2 Order · +15 XP' : 'Order Mismatch'}
              </span>
              <button type="button" id="btnSayPuz" class="btn btn--sm btn--ghost">${icon('volume', 14)} Listen</button>
            </div>
            <div class="fb-hero-sentence">${esc(puz.correct.join(' '))}</div>
            <div class="rule-box"><strong>Rule:</strong> ${esc(puz.rule)}</div>
          </aside>
        `
            : ''
        }
      </div>
    `;

    root.querySelectorAll('[data-add-word]').forEach((b) => {
      b.onclick = () => {
        const origIdx = Number(b.dataset.addWord);
        flipMove(root, '[data-flip-key]', () => {
          local.puzSelected.push(origIdx);
          local.puzResult = null;
          paintContent(false);
        });
      };
    });
    root.querySelectorAll('[data-rm-slot]').forEach((b) => {
      b.onclick = () => {
        const posIdx = Number(b.dataset.rmSlot);
        flipMove(root, '[data-flip-key]', () => {
          local.puzSelected.splice(posIdx, 1);
          local.puzResult = null;
          paintContent(false);
        });
      };
    });

    root.querySelector('#btnPuzClear').onclick = () => {
      flipMove(root, '[data-flip-key]', () => {
        local.puzSelected = [];
        local.puzResult = null;
        paintContent(false);
      });
    };
    root.querySelector('#btnPuzCheck').onclick = () => {
      const built = local.puzSelected.map((i) => puz.scrambled[i]).join(' ');
      const ok = built === puz.correct.join(' ');
      local.puzResult = ok;
      if (ok) {
        addScore(15, true);
        playSfx('correct');
        updateState((s) => {
          if (!s.v2.puzzlesSolved.includes(puz.id)) s.v2.puzzlesSolved.push(puz.id);
        });
        if (getState().v2.puzzlesSolved.length >= 5) unlockTrophy('architect');
        speakGerman(puz.correct.join(' '));
      } else {
        playSfx('wrong');
      }
      paintContent(false);
    };
    root.querySelector('#btnPuzNext').onclick = () => {
      local.puzIdx = (local.puzIdx + 1) % puzzleList.length;
      local.puzSelected = [];
      local.puzResult = null;
      paintContent(false);
    };
    root.querySelector('#btnPuzPrev').onclick = () => {
      local.puzIdx = (local.puzIdx - 1 + puzzleList.length) % puzzleList.length;
      local.puzSelected = [];
      local.puzResult = null;
      paintContent(false);
    };
    root.querySelector('#btnSayPuz')?.addEventListener('click', () => speakGerman(puz.correct.join(' ')));
  }

  function paintCaseExplorer(root, data) {
    const curCase = data.cases.find((c) => c.id === local.caseId) || data.cases[0];
    const curGen = data.genders.find((g) => g.id === local.caseGender) || data.genders[0];
    const row = data.matrix[curCase.id][curGen.id];
    const article = row[local.caseDet] || row.bestimmt;

    root.innerHTML = `
      <div class="stack-md">
        <div class="bento-3">
          <div class="card panel--compact stack-xs">
            <span class="eyebrow">1. Case (Kasus)</span>
            <div class="stack-xs">
              ${data.cases
                .map(
                  (c) => `
                <button type="button" class="chip-btn" style="justify-content:space-between" aria-pressed="${c.id === curCase.id}" data-case="${c.id}">
                  <span>${esc(c.name)}</span>
                  <span class="font-mono" style="font-size:11px;opacity:0.8">${esc(c.question)}</span>
                </button>`
                )
                .join('')}
            </div>
          </div>

          <div class="card panel--compact stack-xs">
            <span class="eyebrow">2. Gender (Genus)</span>
            <div class="row-wrap">
              ${data.genders
                .map(
                  (g) =>
                    `<button type="button" class="chip-btn" aria-pressed="${g.id === curGen.id}" data-gender="${g.id}">${esc(g.name)} (${esc(g.article)})</button>`
                )
                .join('')}
            </div>
          </div>

          <div class="card panel--compact stack-xs">
            <span class="eyebrow">3. Determiner (Artikel)</span>
            <div class="row-wrap">
              ${data.determiners
                .map(
                  (d) =>
                    `<button type="button" class="chip-btn" aria-pressed="${d.id === local.caseDet}" data-det="${d.id}">${esc(d.name)}</button>`
                )
                .join('')}
            </div>
          </div>
        </div>

        <div class="card panel stack-md">
          <!-- Animated Case-Shift Progression Strip -->
          <div class="case-morph-strip" role="group" aria-label="Case transformation progression">
            ${data.cases
              .map((c) => {
                const artVal = data.matrix[c.id][curGen.id][local.caseDet] || data.matrix[c.id][curGen.id].bestimmt;
                const active = c.id === curCase.id;
                return `
                  <button type="button" class="case-morph-step ${active ? 'is-active' : ''}" data-case="${c.id}">
                    <div class="stack-xs" style="gap:2px">
                      <span class="eyebrow" style="font-size:10px;color:${c.color}">${esc(c.name)}</span>
                      <strong class="font-display ${active ? 'case-pop' : ''}" style="font-size:19px">${esc(artVal)} ${esc(curGen.sampleNoun)}</strong>
                    </div>
                    <span class="pill-badge" style="font-size:10.5px">${esc(stripEmoji(data.matrix[c.id][curGen.id].ending))}</span>
                  </button>
                `;
              })
              .join('')}
          </div>

          <div class="row-between">
            <div>
              <span class="eyebrow">Morphed Noun Phrase</span>
              <div class="font-display" style="font-size:clamp(28px,3vw,38px);font-weight:600;margin-top:4px">
                <span class="case-pop" style="color:${curCase.color}">${esc(article)}</span> ${esc(curGen.sampleNoun)}
              </div>
              <div class="text-muted" style="font-size:13px">"${esc(article)} ${esc(curGen.sampleNounMeaning)}"</div>
            </div>
            <div class="row-wrap">
              <span class="pill-badge case-pop" style="background:${curCase.badgeBg};color:${curCase.badgeText}">Ending: ${esc(stripEmoji(row.ending))}</span>
              <button type="button" id="btnSayCase" class="btn btn--secondary btn--sm">${icon('volume', 14)} Listen</button>
            </div>
          </div>

          <div class="bento-2">
            <div class="rule-box">
              <strong>Role &amp; Signal:</strong> ${esc(curCase.role)} (${esc(curCase.question)})
            </div>
            <div class="rule-box">
              <strong>Declension Rule:</strong> ${esc(row.rule)}
            </div>
          </div>

          <div class="row-between" style="padding:14px;border-radius:var(--r-md);background:var(--surface)">
            <div>
              <span class="eyebrow">Example Sentence</span>
              <div class="font-display case-pop" style="font-size:18px;margin-top:2px">${esc(row.example)}</div>
            </div>
            <button type="button" id="btnSayCaseEx" class="btn btn--sm btn--ghost">${icon('volume', 15)}</button>
          </div>

          <div style="overflow-x:auto">
            <table style="width:100%;border-collapse:collapse;font-size:13.5px">
              <thead>
                <tr style="background:var(--surface);border-bottom:1px solid var(--line)">
                  <th style="padding:10px;text-align:left">Kasus</th>
                  <th style="padding:10px;text-align:left">Maskulin</th>
                  <th style="padding:10px;text-align:left">Neutrum</th>
                  <th style="padding:10px;text-align:left">Feminin</th>
                  <th style="padding:10px;text-align:left">Plural</th>
                </tr>
              </thead>
              <tbody>
                ${data.cases
                  .map((c) => {
                    const mr = data.matrix[c.id];
                    const activeRow = c.id === curCase.id;
                    const cellCls = (gId) => (activeRow && gId === curGen.id ? 'case-cell-active case-pop' : '');
                    return `
                    <tr style="border-bottom:1px solid var(--line);${activeRow ? 'background:var(--surface-subtle)' : ''}">
                      <td style="padding:10px;font-family:var(--font-mono);color:${c.color};font-weight:${activeRow ? '700' : '500'}">${esc(c.name)}</td>
                      <td style="padding:10px" class="${cellCls('maskulin')}">${esc(mr.maskulin[local.caseDet])}</td>
                      <td style="padding:10px" class="${cellCls('neutrum')}">${esc(mr.neutrum[local.caseDet])}</td>
                      <td style="padding:10px" class="${cellCls('feminin')}">${esc(mr.feminin[local.caseDet])}</td>
                      <td style="padding:10px" class="${cellCls('plural')}">${esc(mr.plural[local.caseDet])}</td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    root.querySelectorAll('[data-case]').forEach((b) => {
      b.onclick = () => { local.caseId = b.dataset.case; paintContent(false); };
    });
    root.querySelectorAll('[data-gender]').forEach((b) => {
      b.onclick = () => { local.caseGender = b.dataset.gender; paintContent(false); };
    });
    root.querySelectorAll('[data-det]').forEach((b) => {
      b.onclick = () => { local.caseDet = b.dataset.det; paintContent(false); };
    });
    root.querySelector('#btnSayCase').onclick = () => speakGerman(`${article} ${curGen.sampleNoun}`);
    root.querySelector('#btnSayCaseEx').onclick = () => speakGerman(row.example);
  }

  function paintErrorHunter(root, list) {
    const item = list[local.hunterIdx % list.length];
    const hasFb = local.hunterSolved;

    root.innerHTML = `
      <div class="exercise-stage ${hasFb ? 'has-feedback' : ''}">
        <div class="card panel stack-md">
          <div class="row-between">
            <span class="pill-badge pill-badge--warn">${esc(item.category)}</span>
            <span class="font-mono text-muted" style="font-size:12px">${local.hunterIdx + 1} / ${list.length}</span>
          </div>

          <div>
            <p class="text-secondary" style="font-size:14px">Click the single grammatically incorrect token in this sentence:</p>
            ${item.translation ? `<p class="text-muted" style="font-size:13px;font-style:italic;margin-top:4px">"${esc(item.translation)}"</p>` : ''}
          </div>

          <div class="row-wrap" style="padding:20px;border-radius:var(--r-md);background:var(--surface)">
            ${item.tokens
              .map((tok, i) => {
                let cls = 'hunter-token';
                let label = tok;
                if (local.hunterSolved && i === item.errorIndex) {
                  cls += ' is-fixed';
                  label = item.correction;
                } else if (local.hunterWrongIdx === i) {
                  cls += ' is-miss';
                }
                return `<button type="button" class="${cls}" data-tok="${i}" ${local.hunterSolved ? 'disabled' : ''}>${esc(label)}</button>`;
              })
              .join('')}
          </div>

          <div class="row-between" style="padding-top:8px;border-top:1px solid var(--line)">
            <button type="button" id="btnHuntPrev" class="btn btn--sm btn--ghost">${icon('chevronLeft', 14)} Prev</button>
            <button type="button" id="btnHuntNext" class="btn btn--sm btn--primary">Next Sentence ${icon('chevronRight', 14)}</button>
          </div>
        </div>

        ${
          hasFb
            ? `
          <aside class="card fb-card is-pass feedback-dock">
            <div class="row-between">
              <span class="pill-badge pill-badge--success">${icon('check', 13)} Trap Spotted · +15 XP</span>
              <button type="button" id="btnSayHunt" class="btn btn--sm btn--ghost">${icon('volume', 14)} Listen</button>
            </div>
            <div class="fb-hero-sentence">${esc(item.correctSentence)}</div>
            <div class="rule-box"><strong>Rule:</strong> ${esc(item.rule)}</div>
            ${item.tip ? `<div class="tip-box"><strong>Exam Tip:</strong> ${esc(item.tip)}</div>` : ''}
          </aside>
        `
            : ''
        }
      </div>
    `;

    root.querySelectorAll('[data-tok]').forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.tok);
        if (i === item.errorIndex) {
          local.hunterSolved = true;
          local.hunterWrongIdx = null;
          addScore(15, true);
          playSfx('correct');
          speakGerman(item.correctSentence);
        } else {
          local.hunterWrongIdx = i;
          playSfx('wrong');
          toast('That token is grammatically sound — inspect the verb or case marker.');
        }
        paintContent(false);
      };
    });
    root.querySelector('#btnHuntNext').onclick = () => {
      local.hunterIdx = (local.hunterIdx + 1) % list.length;
      local.hunterSolved = false;
      local.hunterWrongIdx = null;
      paintContent(false);
    };
    root.querySelector('#btnHuntPrev').onclick = () => {
      local.hunterIdx = (local.hunterIdx - 1 + list.length) % list.length;
      local.hunterSolved = false;
      local.hunterWrongIdx = null;
      paintContent(false);
    };
    root.querySelector('#btnSayHunt')?.addEventListener('click', () => speakGerman(item.correctSentence));
  }

  function paintMatrix(root) {
    const groups = [
      {
        id: 'akk',
        title: 'Accusative Prepositions (6)',
        badge: 'Always Akkusativ (der → den)',
        colorVar: '--case-akk',
        items: [
          ['durch', 'through', 'Wir gehen durch den Park.'],
          ['für', 'for', 'Das ist für meinen Vater.'],
          ['gegen', 'against / around', 'Kommen Sie gegen acht Uhr.'],
          ['ohne', 'without', 'Ich trinke Kaffee ohne Zucker.'],
          ['um', 'at (clock) / around', 'Der Kurs beginnt um 9 Uhr.'],
          ['bis', 'until / to', 'Der Zug fährt bis München.'],
        ],
      },
      {
        id: 'dat',
        title: 'Dative Prepositions (7)',
        badge: 'Always Dativ (dem / der)',
        colorVar: '--case-dat',
        items: [
          ['aus', 'from (origin) / out of', 'Ich komme aus der Türkei.'],
          ['bei', 'at / near / with', 'Ich wohne bei meinen Eltern.'],
          ['mit', 'with / by transport', 'Wir fahren mit dem Bus.'],
          ['nach', 'to (city/country) / after', 'Nach dem Essen gehen wir spazieren.'],
          ['seit', 'since / for (time)', 'Ich lerne seit einem Jahr Deutsch.'],
          ['von', 'from / of', 'Das ist der Schlüssel vom Auto.'],
          ['zu', 'to (person/place)', 'Ich gehe heute zum Arzt.'],
        ],
      },
      {
        id: 'two',
        title: 'Two-Way Wechselpräpositionen (9)',
        badge: 'Wo? → Dativ · Wohin? → Akkusativ',
        colorVar: '--case-nom',
        items: [
          ['an', 'at / on (vertical)', 'Das Bild hängt an der Wand.'],
          ['auf', 'on (horizontal)', 'Das Buch liegt auf dem Tisch.'],
          ['hinter', 'behind', 'Der Parkplatz ist hinter dem Haus.'],
          ['in', 'in / into', 'Wir sitzen im Café / gehen ins Café.'],
          ['neben', 'next to / beside', 'Die Bank ist neben der Post.'],
          ['über', 'over / above', 'Die Lampe hängt über dem Tisch.'],
          ['unter', 'under / below', 'Die Katze schläft unter dem Stuhl.'],
          ['vor', 'in front of / before', 'Wir treffen uns vor dem Kino.'],
          ['zwischen', 'between', 'Das Sofa steht zwischen dem Tisch und dem Regal.'],
        ],
      },
    ];

    const visible = local.matrixFilter === 'all' ? groups : groups.filter((g) => g.id === local.matrixFilter);
    const sp = SPATIAL_PREPS.find((p) => p.id === local.spatialPrep) || SPATIAL_PREPS[0];
    const isWohin = local.spatialMode === 'wohin';
    const [ox, oy] = sp.woPos;
    const activeSentence = isWohin ? sp.wohinSentence : sp.woSentence;
    const activeEn = isWohin ? sp.wohinEn : sp.woEn;
    const activeVerb = isWohin ? sp.wohinVerb : sp.woVerb;
    const activeHighlight = isWohin ? sp.wohinHighlight : sp.woHighlight;

    root.innerHTML = `
      <div class="stack-md">
        <!-- Interactive Animated Wo? vs. Wohin? Spatial Diagram -->
        <section class="card panel stack-md" aria-label="Interactive Wo versus Wohin spatial preposition diagram">
          <div class="row-between">
            <div>
              <span class="eyebrow">Interactive Two-Way Preposition Lab</span>
              <h2 class="font-display" style="font-size:20px;margin-top:2px">Wo? (Location → Dativ) vs. Wohin? (Direction → Akkusativ)</h2>
            </div>
            <div class="row-wrap" role="group" aria-label="Location or direction mode">
              <button type="button" class="chip-btn" aria-pressed="${!isWohin}" data-sp-mode="wo">Wo? · Dativ</button>
              <button type="button" class="chip-btn" aria-pressed="${isWohin}" data-sp-mode="wohin">Wohin? · Akkusativ</button>
            </div>
          </div>

          <div class="strip-scroll">
            ${SPATIAL_PREPS.map(
              (p) => `<button type="button" class="chip-btn" aria-pressed="${p.id === sp.id}" data-sp-prep="${p.id}">${esc(p.label)}</button>`
            ).join('')}
          </div>

          <div class="spatial-card">
            <div class="spatial-stage ${isWohin ? 'is-wohin' : 'is-wo'}" id="spatialDiagram">
              <svg viewBox="0 0 360 190" role="img" aria-label="${esc(`${activeSentence} (${isWohin ? 'Direction Akkusativ' : 'Location Dativ'})`)}">
                <defs>
                  <marker id="spArrowHead" markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                    <path d="M 1 1 L 7 4 L 1 7" fill="none" stroke="var(--case-akk)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path>
                  </marker>
                </defs>

                <!-- Floor line -->
                <line x1="20" y1="168" x2="340" y2="168" stroke="var(--line-strong)" stroke-width="1.5"></line>

                <!-- Architectural Table (der Tisch) -->
                <rect x="130" y="108" width="104" height="10" rx="3" fill="var(--surface-raised)" stroke="var(--ink)" stroke-width="1.5"></rect>
                <line x1="142" y1="118" x2="142" y2="168" stroke="var(--ink)" stroke-width="2"></line>
                <line x1="222" y1="118" x2="222" y2="168" stroke="var(--ink)" stroke-width="2"></line>
                <text x="182" y="136" text-anchor="middle" font-family="var(--font-mono)" font-size="10" fill="var(--muted)">Tisch</text>

                <!-- Bag / Container (die Tasche) -->
                <rect x="260" y="116" width="54" height="52" rx="8" fill="var(--surface-raised)" stroke="var(--ink)" stroke-width="1.5"></rect>
                <path d="M 275 116 C 275 104 299 104 299 116" fill="none" stroke="var(--ink)" stroke-width="1.5"></path>
                <text x="287" y="160" text-anchor="middle" font-family="var(--font-mono)" font-size="9.5" fill="var(--muted)">Tasche</text>

                <!-- Start ghost in Wohin mode -->
                ${
                  isWohin
                    ? `<circle cx="${sp.wohinStart[0]}" cy="${sp.wohinStart[1]}" r="12" fill="none" stroke="var(--case-akk)" stroke-width="1.4" stroke-dasharray="3 3" opacity="0.6"></circle>`
                    : ''
                }

                <!-- Animated Trajectory Arrow (Wohin -> Akkusativ) -->
                <path class="spatial-arrow" d="${sp.arrowPath}" marker-end="url(#spArrowHead)"></path>

                <!-- Static Location Pulse Halo (Wo -> Dativ) -->
                <circle class="spatial-halo" cx="${ox}" cy="${oy}" r="18"></circle>

                <!-- Animated German Subject Token -->
                <g class="spatial-obj" style="--sx:${sp.wohinStart[0]}px;--sy:${sp.wohinStart[1]}px;--tx:${ox}px;--ty:${oy}px;transform:translate(${ox}px, ${oy}px)">
                  <rect x="-24" y="-13" width="48" height="26" rx="13" fill="${isWohin ? 'var(--case-akk)' : 'var(--case-dat)'}"></rect>
                  <text x="0" y="4" text-anchor="middle" font-family="var(--font-mono)" font-size="10.5" font-weight="600" fill="var(--spatial-pill-ink)">${esc(sp.objLabel)}</text>
                </g>
              </svg>
            </div>

            <div class="stack-sm">
              <div class="row-between">
                <span class="pill-badge" style="color:${isWohin ? 'var(--case-akk)' : 'var(--case-dat)'};border-color:${isWohin ? 'var(--success-border)' : 'var(--warning-border)'};background:${isWohin ? 'var(--case-akk-soft)' : 'var(--case-dat-soft)'}">
                  ${isWohin ? 'Wohin? · Direction → Akkusativ' : 'Wo? · Static Location → Dativ'}
                </span>
                <button type="button" id="btnSaySpatial" class="btn btn--sm btn--secondary">${icon('volume', 14)} Speak</button>
              </div>
              <div class="font-display case-pop" style="font-size:21px;font-weight:600;line-height:1.3">${esc(activeSentence)}</div>
              <p class="text-muted" style="font-size:13px">${esc(activeEn)}</p>
              <div class="chip-pairs">
                <span class="semantic-chip"><strong>Verb:</strong><span>${esc(activeVerb)}</span></span>
                <span class="semantic-chip"><strong>Phrase:</strong><span style="color:${isWohin ? 'var(--case-akk)' : 'var(--case-dat)'};font-weight:600">${esc(activeHighlight)}</span></span>
              </div>
            </div>
          </div>
        </section>

        <div class="strip-scroll">
          <button type="button" class="chip-btn" aria-pressed="${local.matrixFilter === 'all'}" data-mf="all">All 22 Prepositions</button>
          <button type="button" class="chip-btn" aria-pressed="${local.matrixFilter === 'akk'}" data-mf="akk">Akkusativ (6)</button>
          <button type="button" class="chip-btn" aria-pressed="${local.matrixFilter === 'dat'}" data-mf="dat">Dativ (7)</button>
          <button type="button" class="chip-btn" aria-pressed="${local.matrixFilter === 'two'}" data-mf="two">Two-Way Wo vs. Wohin (9)</button>
        </div>

        <div class="stack-md">
          ${visible
            .map(
              (g) => `
            <div class="card panel stack-md">
              <div class="row-between">
                <h3 class="font-display" style="font-size:19px;color:var(${g.colorVar})">${esc(g.title)}</h3>
                <span class="pill-badge">${esc(g.badge)}</span>
              </div>
              <div class="bento-3">
                ${g.items
                  .map(
                    ([prep, en, ex]) => `
                  <div class="card panel--compact stack-xs" style="background:var(--surface)">
                    <div class="row-between">
                      <strong class="font-display" style="font-size:18px;color:var(${g.colorVar})">${esc(prep)}</strong>
                      <button type="button" class="btn btn--sm btn--ghost" data-say-prep="${esc(ex)}">${icon('volume', 14)}</button>
                    </div>
                    <div class="text-muted" style="font-size:12.5px">${esc(en)}</div>
                    <div style="font-size:13.5px">${esc(ex)}</div>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;

    root.querySelectorAll('[data-sp-mode]').forEach((b) => {
      b.onclick = () => {
        local.spatialMode = b.dataset.spMode;
        playSfx('tick');
        paintContent(false);
      };
    });
    root.querySelectorAll('[data-sp-prep]').forEach((b) => {
      b.onclick = () => {
        local.spatialPrep = b.dataset.spPrep;
        playSfx('tick');
        paintContent(false);
      };
    });
    root.querySelector('#btnSaySpatial')?.addEventListener('click', () => speakGerman(activeSentence));

    root.querySelectorAll('[data-mf]').forEach((b) => {
      b.onclick = () => { local.matrixFilter = b.dataset.mf; paintContent(false); };
    });
    root.querySelectorAll('[data-say-prep]').forEach((b) => {
      b.onclick = () => speakGerman(b.dataset.sayPrep);
    });
  }

  const onKey = (e) => {
    if (keyHandler) keyHandler(e);
  };
  document.addEventListener('keydown', onKey);
  paintContent(false);

  return {
    updateSub(nextSub) {
      activeSub = nextSub;
      local.answered = null;
      local.glossWord = null;
      stageEl.querySelectorAll('[data-gram-tab]').forEach((btn) => {
        btn.setAttribute('aria-selected', String(btn.dataset.gramTab === activeSub));
      });
      if (activeSub === 'v2') {
        local.heroPresetIdx = 1;
        renderHeroSyntaxFlow(true);
      } else if (activeSub === 'lab') {
        local.heroPresetIdx = 0;
        renderHeroSyntaxFlow(true);
      }
      paintContent(true);
    },
    unmount() {
      if (heroCycleTimer) { clearInterval(heroCycleTimer); heroCycleTimer = null; }
      shaderHandle?.destroy();
      if (cleanupTabInd) cleanupTabInd();
      document.removeEventListener('keydown', onKey);
    },
  };
}
