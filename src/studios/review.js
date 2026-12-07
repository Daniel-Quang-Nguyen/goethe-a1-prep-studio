/* ==========================================================================
   Goethe A1 Studio v4 — Review, Reference & Control Center Studio
   Lobby-scale silk-folds WebGL Hero + Live 6-Box Leitner Memory Flow,
   4 Views: Mistake Bank, Pulsing 6-Box Leitner SRS Pipeline,
   Reference Library, Control Center.
   ========================================================================== */

import { loadData, loadHtml } from '../core/data.js';
import {
  getState,
  subscribe,
  updateState,
  addScore,
  bumpDailyMetric,
  getDueSrsItems,
  resolveMistake,
  recordMistake,
  updateSrs,
  setTheme,
  toggleZenMode,
  exportProgressJson,
  importProgressJson,
  resetAllProgress,
  SRS_INTERVALS_DAYS,
} from '../core/state.js';
import { navigate } from '../core/router.js';
import { mountHeroShader, bindShaderPauseButton, isShaderPaused } from '../core/shader.js';
import { initTabIndicator, animateHeroEntrance, animatePaneIn } from '../core/motion.js';
import { SOUNDSCAPES, setSoundscape, setSoundVolume, playSfx } from '../core/soundscape.js';
import { speakGerman } from '../core/tts.js';
import { openModal, toast } from '../core/toast.js';
import { icon, mArrow, esc } from '../core/icons.js';

const SUBTABS = [
  { id: 'mistakes', label: 'Mistake Bank' },
  { id: 'srs', label: 'Leitner SRS' },
  { id: 'reference', label: 'Reference Library' },
  { id: 'settings', label: 'Control Center' },
];

const AMBIENT_BARS = [
  24, 38, 56, 44, 74, 86, 58, 36, 68, 92, 70, 48,
  80, 94, 62, 42, 76, 88, 54, 38, 70, 90, 64, 46,
  82, 74, 42, 66, 86, 56, 36, 72, 84, 52, 40, 28,
];

let refSearchQuery = '';
let selectedSrsBox = null;

export function openShortcutsModal() {
  openModal({
    title: 'Keyboard Shortcuts',
    subtitle: 'Navigate studios and drill cards without lifting your hands',
    maxWidth: '520px',
    bodyHtml: `
      <div class="stack-sm">
        ${[
          ['⌘K / Ctrl+K / /', 'Open Command Palette & global A1 search'],
          ['1 – 4', 'Select quiz option (in drills) or studio (on Home)'],
          ['Alt + 1..4 / Alt + H', 'Jump directly to Grammar, Vocab, Exam, Review, or Home'],
          ['Space', 'Flip flashcard or advance to next prompt'],
          ['← / →', 'Previous / next flashcard in 250 Sayings'],
          ['Z', 'Toggle Zen Focus Mode'],
          ['?', 'Open this shortcuts sheet'],
        ]
          .map(
            ([k, d]) => `
          <div class="row-between" style="padding:10px 12px;border-radius:8px;background:var(--surface)">
            <span style="font-size:13.5px">${esc(d)}</span>
            <span class="kbd-chip">${esc(k)}</span>
          </div>
        `
          )
          .join('')}
      </div>
    `,
  });
}

function startInteractiveDrill(items, modeLabel = 'Review Drill', onDone = null) {
  if (!items.length) {
    toast('No items due right now!');
    return;
  }
  let idx = 0;
  let revealed = false;

  openModal({
    title: modeLabel,
    subtitle: `${items.length} targeted items queued`,
    maxWidth: '600px',
    onMount(body, close) {
      const renderItem = () => {
        if (idx >= items.length) {
          playSfx('mastered');
          body.innerHTML = `
            <div class="stack-md" style="text-align:center;padding:12px 0">
              <h3 class="font-display" style="font-size:22px">Queue Cleared</h3>
              <p class="text-secondary">You reviewed all ${items.length} scheduled items.</p>
              <div><button type="button" id="drillClose" class="btn btn--primary">Done</button></div>
            </div>
          `;
          body.querySelector('#drillClose').onclick = () => {
            close();
            if (typeof onDone === 'function') onDone();
          };
          return;
        }
        const cur = items[idx];
        const prompt = cur.prompt || cur.sentence || cur.metadata?.label || cur.id;
        const answer = cur.correct || cur.metadata?.answer || 'Mastered';
        const rule = cur.rule || cur.metadata?.rule || '';

        body.innerHTML = `
          <div class="stack-md">
            <div class="row-between">
              <span class="eyebrow">Item ${idx + 1} / ${items.length}</span>
              <button type="button" id="drillSay" class="btn btn--sm btn--ghost">${icon('volume', 14)} Listen</button>
            </div>
            <div class="card panel" style="background:var(--surface)">
              <div class="font-display" style="font-size:22px">${esc(prompt)}</div>
              ${
                revealed
                  ? `<div class="stack-xs" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line)">
                      <strong style="color:var(--success);font-size:17px">${esc(answer)}</strong>
                      ${rule ? `<div class="text-secondary" style="font-size:13px">${esc(rule)}</div>` : ''}
                    </div>`
                  : ''
              }
            </div>
            <div class="row-between">
              <button type="button" id="drillReveal" class="btn btn--secondary">${revealed ? 'Hide' : 'Reveal Answer'}</button>
              <div class="row-wrap">
                <button type="button" id="drillAgain" class="btn btn--ghost">Needs Practice</button>
                <button type="button" id="drillResolve" class="btn btn--primary">${icon('check', 14)} Mastered (+10 XP)</button>
              </div>
            </div>
          </div>
        `;

        body.querySelector('#drillSay').onclick = () => speakGerman(answer || prompt);
        body.querySelector('#drillReveal').onclick = () => { revealed = !revealed; renderItem(); };
        body.querySelector('#drillAgain').onclick = () => {
          updateSrs(cur.id, false);
          bumpDailyMetric('reviewActs', 1);
          idx++;
          revealed = false;
          renderItem();
        };
        body.querySelector('#drillResolve').onclick = () => {
          resolveMistake(cur.id);
          addScore(10, true);
          bumpDailyMetric('reviewActs', 1);
          playSfx('correct');
          idx++;
          revealed = false;
          renderItem();
        };
      };
      renderItem();
    },
  });
}

function getBoxCounts(srsList) {
  const counts = [0, 0, 0, 0, 0, 0];
  (srsList || []).forEach((x) => {
    const b = Math.max(0, Math.min(5, x.box || 0));
    counts[b]++;
  });
  return counts;
}

export async function renderReview(stageEl, initialSub = 'mistakes', { isStale } = {}) {
  const extras = await loadData('extras');
  if (isStale?.()) return null;
  let activeSub = initialSub;
  const initState = getState();
  let cleanupTabInd = null;
  let paintSeq = 0;
  let unmounted = false;
  let lastKnownSound = initState.v2?.soundscape || 'off';

  // 1. Mount persistent Lobby-scale Studio Hero + Subtab Shell ONCE
  stageEl.innerHTML = `
    <div class="stack-lg">
      <section class="studio-hero" aria-labelledby="reviewHeroTitle">
        <div id="reviewShaderBg" class="studio-hero__fx" aria-hidden="true"></div>

        <div class="studio-hero__content">
          <span class="pill-badge pill-badge--accent" data-hero-stagger>
            ${icon('review', 13)} Studio 04 · Mastery &amp; Reference
          </span>
          <h1 id="reviewHeroTitle" class="studio-hero__title" data-hero-title>
            Review &amp; Control Center.
          </h1>
          <p class="studio-hero__lead" data-hero-stagger>
            Convert mistakes into permanent A1 recall across 6 Leitner memory intervals, search the complete manual, and tailor your studio workspace.
          </p>
          <div class="studio-hero__actions" data-hero-stagger>
            <button type="button" id="btnRevHeroDue" class="btn btn--primary">
              ${icon('layers', 16)}
              <span id="btnRevHeroDueLabel">Open Leitner SRS</span>
              ${mArrow()}
            </button>
            <button type="button" id="btnRevHeroRef" class="btn btn--secondary">
              ${icon('book', 15)}
              <span>Reference Manual</span>
            </button>
          </div>
          <div id="reviewHeroFact" class="studio-hero__fact" data-hero-stagger></div>
        </div>

        <div class="studio-hero__visual" data-hero-stagger>
          <div id="reviewHeroVisual" class="hero-visual-card" aria-label="Live 6-Box Leitner Memory Flow"></div>
        </div>

        <button type="button" id="btnPauseReviewFx" class="fx-pause-btn" aria-label="${isShaderPaused() ? 'Play background shader' : 'Pause background shader'}" title="Pause or resume background shader">
          ${icon(isShaderPaused() ? 'play' : 'pause', 13)}
        </button>
      </section>

      <div class="studio-subbar">
        <div class="tabs" role="tablist" aria-label="Review Studio views" id="reviewTabList">
          ${SUBTABS.map(
            (t) => `<button type="button" class="tab" role="tab" aria-selected="${t.id === activeSub}" data-rev-tab="${t.id}">${esc(t.label)}</button>`
          ).join('')}
        </div>
        <span class="studio-subbar__meta" id="reviewSubHint">Click any Leitner column to inspect its interval</span>
      </div>

      <div id="reviewContent"></div>
    </div>
  `;

  const shaderHandle = mountHeroShader(stageEl.querySelector('#reviewShaderBg'), initState.theme, 'silk-folds');
  bindShaderPauseButton(stageEl.querySelector('#btnPauseReviewFx'));
  animateHeroEntrance(stageEl.querySelector('.studio-hero'));

  cleanupTabInd = initTabIndicator(stageEl.querySelector('#reviewTabList'));

  stageEl.querySelectorAll('[data-rev-tab]').forEach((b) => {
    b.onclick = () => navigate(`#/review/${b.dataset.revTab}`);
  });
  stageEl.querySelector('#btnRevHeroRef').onclick = () => navigate('#/review/reference');
  stageEl.querySelector('#btnRevHeroDue').onclick = () => {
    const due = getDueSrsItems();
    if (due.length) {
      startInteractiveDrill(due, 'Leitner SRS Review', () => {
        renderHeroLeitnerFlow();
        paintContent(false);
      });
    } else {
      navigate('#/review/srs');
    }
  };

  function renderHeroLeitnerFlow() {
    const state = getState();
    const srs = state.srs || [];
    const due = getDueSrsItems();
    const counts = getBoxCounts(srs);
    const maxCount = Math.max(1, ...counts);
    const retained = srs.filter((x) => (x.box || 0) >= 3).length;
    const trophies = extras?.trophies || [];
    const unlocked = state.v2?.trophies?.length || 0;

    const factEl = stageEl.querySelector('#reviewHeroFact');
    if (factEl) {
      factEl.textContent = `${due.length} SRS due · ${(state.mistakes || []).length} logged mistakes · ${unlocked}/${trophies.length} trophies unlocked`;
    }
    const dueLbl = stageEl.querySelector('#btnRevHeroDueLabel');
    if (dueLbl) {
      dueLbl.textContent = due.length ? `Start Due Review (${due.length})` : 'Open Leitner SRS';
    }

    const host = stageEl.querySelector('#reviewHeroVisual');
    if (!host) return;
    const baselinePct = [24, 34, 46, 60, 76, 92];

    host.innerHTML = `
      <div class="row-between">
        <span class="eyebrow">6-Box Leitner Memory Flow</span>
        <span class="pill-badge ${due.length ? 'pill-badge--warn' : 'pill-badge--accent'}">
          ${srs.length ? `${retained}/${srs.length} retained` : '6 Intervals'}
        </span>
      </div>

      <div class="leitner-bars" role="group" aria-label="Leitner SRS box distribution">
        ${SRS_INTERVALS_DAYS.map((days, box) => {
          const pct = srs.length
            ? Math.max(14, Math.round((counts[box] / maxCount) * 100))
            : baselinePct[box];
          const isSel = selectedSrsBox === box;
          return `
            <button type="button" class="leitner-col ${isSel ? 'is-active' : ''}" data-hero-box="${box}" title="Inspect Box ${box} (${days === 0 ? 'Immediate' : `${days}d`})">
              <span class="leitner-col__count">${counts[box]}</span>
              <div class="leitner-col__bar-wrap">
                <span class="leitner-col__bar" style="height:${pct}%"></span>
              </div>
              <span class="leitner-col__lbl">${days === 0 ? 'Now' : `${days}d`}</span>
            </button>
          `;
        }).join('')}
      </div>

      <svg class="leitner-flow-svg" viewBox="0 0 320 20" preserveAspectRatio="none" aria-hidden="true">
        <path class="leitner-flow-track" d="M 14 10 L 306 10"></path>
        <path class="leitner-flow-beam" d="M 14 10 L 306 10"></path>
        <circle cx="14" cy="10" r="3" fill="var(--warning)"></circle>
        <circle cx="160" cy="10" r="3" fill="var(--accent-text)"></circle>
        <circle cx="306" cy="10" r="3.5" fill="var(--success)"></circle>
      </svg>

      <div class="row-between font-mono text-muted" style="font-size:11px">
        <span>Miss → Box 0</span>
        <span style="color:var(--accent-text)">Correct promotes right →</span>
      </div>
    `;

    host.querySelectorAll('[data-hero-box]').forEach((b) => {
      b.onclick = () => {
        const bx = Number(b.dataset.heroBox);
        selectedSrsBox = selectedSrsBox === bx ? null : bx;
        if (activeSub !== 'srs') navigate('#/review/srs');
        else {
          renderHeroLeitnerFlow();
          paintContent(false);
        }
      };
    });
  }

  renderHeroLeitnerFlow();

  const paintContent = async (withPaneAnim = false) => {
    const content = stageEl.querySelector('#reviewContent');
    if (!content || unmounted) return;
    const myPaint = ++paintSeq;
    const state = getState();
    renderHeroLeitnerFlow();

    const subHint = stageEl.querySelector('#reviewSubHint');
    if (subHint) {
      const hints = {
        mistakes: 'Resolve mistakes to promote them into your Leitner schedule',
        srs: 'Click any box in the pipeline to filter cards by interval',
        reference: 'Search prepositions, ADUSO, cases & jump by chapter',
        settings: 'Switch theme, ambient soundscapes & export JSON backups',
      };
      subHint.textContent = hints[activeSub] || '';
    }

    if (activeSub === 'mistakes') paintMistakes(content, state, extras);
    else if (activeSub === 'srs') paintSrs(content, state);
    else if (activeSub === 'reference') {
      const rendered = await paintReference(content, () => unmounted || myPaint !== paintSeq || activeSub !== 'reference');
      if (!rendered) return;
    } else if (activeSub === 'settings') paintSettings(content, state, extras);

    if (withPaneAnim && !unmounted && myPaint === paintSeq) animatePaneIn(content);
  };

  function paintMistakes(root, state, ex) {
    const mistakes = state.mistakes || [];
    const starters = ex?.starterTraps || [];

    root.innerHTML = `
      <div class="stack-md">
        <div class="card panel--compact row-between">
          <div>
            <strong class="font-display" style="font-size:18px">${mistakes.length} Logged Mistake${mistakes.length === 1 ? '' : 's'}</strong>
            <span class="text-muted" style="font-size:13px;margin-left:8px">Every missed drill syncs here automatically</span>
          </div>
          <div class="row-wrap">
            ${
              mistakes.length
                ? `<button type="button" id="btnDrillMistakes" class="btn btn--sm btn--primary">${icon('zap', 14)} Drill All Mistakes</button>`
                : `<button type="button" id="btnSeedTraps" class="btn btn--sm btn--secondary">Load 5 High-Yield Goethe Traps</button>`
            }
          </div>
        </div>

        ${
          !mistakes.length
            ? `
          <div class="card panel stack-md">
            <h3 class="font-display" style="font-size:19px">No logged mistakes yet</h3>
            <p class="text-secondary" style="font-size:14px">Whenever you miss a question in Grammar, Gender Drill, Dictation, or the Exam Hub, it enters your active remediation queue here—or you can load 5 common Goethe A1 exam traps to practice right away.</p>
            <div>
              <button type="button" id="btnSeedTrapsEmpty" class="btn btn--primary">Load 5 High-Yield Traps</button>
            </div>
          </div>
        `
            : `
          <div class="stack-sm">
            ${mistakes
              .map(
                (m) => `
              <article class="card panel--compact stack-xs">
                <div class="row-between">
                  <span class="pill-badge pill-badge--warn">${esc(m.topic)} · ${m.count || 1}x</span>
                  <div class="row-wrap">
                    <button type="button" class="btn btn--sm btn--ghost" data-say="${esc(m.sentence || m.correct)}">${icon('volume', 14)}</button>
                    <button type="button" class="btn btn--sm btn--secondary" data-res-m="${esc(m.id)}">${icon('check', 14)} Resolve</button>
                  </div>
                </div>
                <div style="font-weight:600;font-size:15px">${esc(m.prompt || m.sentence)}</div>
                <div class="row-wrap" style="font-size:13.5px">
                  <span style="color:var(--success)">Target: <strong>${esc(m.correct)}</strong></span>
                  ${m.wrong ? `<span class="text-muted">· Logged: ${esc(m.wrong)}</span>` : ''}
                </div>
                ${m.rule ? `<div class="text-muted" style="font-size:13px">${esc(m.rule)}</div>` : ''}
              </article>
            `
              )
              .join('')}
          </div>
        `
        }
      </div>
    `;

    const seed = () => {
      starters.forEach((t) => recordMistake(t));
      toast('Loaded 5 high-yield Goethe A1 exam traps.');
      paintContent(false);
    };
    root.querySelector('#btnSeedTraps')?.addEventListener('click', seed);
    root.querySelector('#btnSeedTrapsEmpty')?.addEventListener('click', seed);
    root.querySelector('#btnDrillMistakes')?.addEventListener('click', () => {
      startInteractiveDrill(mistakes, 'Mistake Remediation Drill', () => paintContent(false));
    });
    root.querySelectorAll('[data-say]').forEach((b) => (b.onclick = () => speakGerman(b.dataset.say)));
    root.querySelectorAll('[data-res-m]').forEach((b) => {
      b.onclick = () => {
        resolveMistake(b.dataset.resM);
        addScore(5, true);
        playSfx('correct');
        paintContent(false);
      };
    });
  }

  function paintSrs(root, state) {
    const srs = state.srs || [];
    const due = getDueSrsItems();
    const counts = getBoxCounts(srs);
    const dueCounts = getBoxCounts(due);
    const total = Math.max(1, srs.length);

    const displayedItems =
      selectedSrsBox !== null
        ? srs.filter((x) => Math.max(0, Math.min(5, x.box || 0)) === selectedSrsBox)
        : due;

    root.innerHTML = `
      <div class="stack-md">
        <div class="card panel--compact row-between">
          <div>
            <strong class="font-display" style="font-size:18px">${due.length} Cards Due Now</strong>
            <span class="text-muted" style="font-size:13px;margin-left:8px">${srs.length} total cards tracked across 6 Leitner intervals</span>
          </div>
          <div class="row-wrap">
            ${
              selectedSrsBox !== null
                ? `<button type="button" id="btnClearBoxFilter" class="btn btn--sm btn--ghost">Show All Due</button>`
                : ''
            }
            <button type="button" id="btnStartSrsDrill" class="btn btn--primary" ${due.length ? '' : 'disabled'}>
              ${icon('layers', 15)} Start Due Review (${due.length})
            </button>
          </div>
        </div>

        <!-- Pulsing 6-Box Leitner Flow Pipeline -->
        <div class="srs-pipeline" role="group" aria-label="Leitner flow pipeline boxes">
          ${SRS_INTERVALS_DAYS.map((days, box) => {
            const fillPct = srs.length ? Math.round((counts[box] / total) * 100) : 0;
            const isSel = selectedSrsBox === box;
            const isDueBox = dueCounts[box] > 0;
            return `
            <button type="button" class="srs-node ${isSel ? 'is-selected' : ''} ${isDueBox ? 'is-due' : ''}" data-srs-box="${box}">
              <div class="row-between" style="width:100%">
                <span class="eyebrow">Box ${box}</span>
                ${isDueBox ? '<span class="v2-live-dot" aria-hidden="true"></span>' : ''}
              </div>
              <strong class="font-display" style="font-size:28px;line-height:1">${counts[box]}</strong>
              <span class="font-mono text-muted" style="font-size:11.5px">${days === 0 ? 'Immediate' : `${days}d interval`}</span>
              <div class="progress-track" style="width:100%">
                <div class="progress-fill" style="width:${fillPct}%"></div>
              </div>
              ${box < 5 ? `<span class="srs-node__arrow" style="--cd:${box * 320}ms" aria-hidden="true">→</span>` : ''}
            </button>
          `;
          }).join('')}
        </div>

        ${
          displayedItems.length
            ? `
          <div class="card panel stack-sm">
            <div class="row-between">
              <strong class="font-display" style="font-size:17px">
                ${selectedSrsBox !== null ? `Box ${selectedSrsBox} Cards (${displayedItems.length})` : `Next Due Queue (${due.length})`}
              </strong>
              <span class="font-mono text-muted" style="font-size:11.5px">Click a box above to filter</span>
            </div>
            ${displayedItems
              .slice(0, 12)
              .map(
                (item) => `
              <div class="row-between" style="padding:10px 12px;border-radius:8px;background:var(--surface)">
                <div>
                  <strong>${esc(item.metadata?.label || item.id)}</strong>
                  <div class="text-muted" style="font-size:12.5px">${esc(item.metadata?.answer || '')}</div>
                </div>
                <span class="pill-badge">Box ${item.box || 0}</span>
              </div>
            `
              )
              .join('')}
          </div>
        `
            : `<div class="card panel text-muted">${
                selectedSrsBox !== null
                  ? `No cards currently sit in Box ${selectedSrsBox}.`
                  : 'All scheduled SRS cards are up to date. Mark phrases or grammar items as "Needs Practice" or "Save to SRS" to queue more.'
              }</div>`
        }
      </div>
    `;

    root.querySelectorAll('[data-srs-box]').forEach((b) => {
      b.onclick = () => {
        const bx = Number(b.dataset.srsBox);
        selectedSrsBox = selectedSrsBox === bx ? null : bx;
        paintContent(false);
      };
    });
    root.querySelector('#btnClearBoxFilter')?.addEventListener('click', () => {
      selectedSrsBox = null;
      paintContent(false);
    });
    root.querySelector('#btnStartSrsDrill')?.addEventListener('click', () => {
      startInteractiveDrill(due, 'Leitner SRS Review', () => paintContent(false));
    });
  }

  async function paintReference(root, isCancelled) {
    const rawHtml = await loadHtml('data/reference.html');
    if (isCancelled?.()) return false;
    root.innerHTML = `
      <div class="stack-md">
        <div class="card panel--compact row-between">
          <div class="row-wrap" style="flex:1">
            <input id="refSearchInp" data-german-input type="text" class="field-input" style="flex:1;min-width:240px;max-width:480px;min-height:38px;font-size:13.5px"
              placeholder="Search prepositions, verbs, ADUSO, cases…" value="${esc(refSearchQuery)}">
            ${refSearchQuery ? `<button type="button" id="btnRefClear" class="btn btn--sm btn--ghost">Clear</button>` : ''}
          </div>
          <span class="font-mono text-muted" style="font-size:12px">CEFR A1 Master Manual</span>
        </div>

        <div class="ref-layout">
          <nav class="ref-toc" aria-label="Reference chapters" id="refToc"></nav>
          <div class="card panel" id="refHost">${rawHtml}</div>
        </div>
      </div>
    `;

    const host = root.querySelector('#refHost');
    const toc = root.querySelector('#refToc');
    const headings = [...host.querySelectorAll('h2, h3')];
    headings.forEach((h, idx) => {
      if (!h.id) h.id = `ref-h-${idx}`;
    });

    toc.innerHTML = `
      <span class="eyebrow" style="margin-bottom:4px">Chapters</span>
      ${headings
        .map(
          (h) => `
        <button type="button" class="ref-toc-link" data-ref-jump="${h.id}" style="${h.tagName === 'H2' ? 'font-weight:600;color:var(--ink)' : 'padding-left:14px'}">
          ${esc(h.textContent.trim())}
        </button>`
        )
        .join('')}
    `;

    toc.querySelectorAll('[data-ref-jump]').forEach((btn) => {
      btn.onclick = () => {
        host.querySelector(`#${btn.dataset.refJump}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    });

    const applyRefFilter = (q) => {
      const term = q.trim().toLowerCase();
      host.querySelectorAll('div.rounded-2xl, div.rounded-xl').forEach((card) => {
        if (!term) card.style.display = '';
        else card.style.display = card.textContent.toLowerCase().includes(term) ? '' : 'none';
      });
    };
    if (refSearchQuery) applyRefFilter(refSearchQuery);

    root.querySelector('#refSearchInp').oninput = (e) => {
      refSearchQuery = e.target.value;
      applyRefFilter(refSearchQuery);
    };
    root.querySelector('#btnRefClear')?.addEventListener('click', () => {
      refSearchQuery = '';
      paintContent(false);
    });
    return true;
  }

  function paintSettings(root, state, ex) {
    const trophies = ex?.trophies || [];
    const unlocked = state.v2?.trophies || [];
    const activeSound = state.v2?.soundscape || 'off';

    root.innerHTML = `
      <div class="stack-md">
        <section class="card panel stack-md">
          <div class="row-between">
            <div>
              <span class="eyebrow">Milestones</span>
              <h2 class="font-display" style="font-size:20px;margin-top:2px">Trophy Cabinet (${unlocked.length}/${trophies.length})</h2>
            </div>
            <span class="pill-badge pill-badge--accent">${state.v2?.xp || 0} Total XP</span>
          </div>
          <div class="bento-3">
            ${trophies
              .map((t) => {
                const got = unlocked.includes(t.id);
                return `
                <div class="card panel--compact stack-xs" style="${got ? 'border-color:var(--accent-border);background:var(--accent-soft)' : 'opacity:0.75'}">
                  <div class="row-between">
                    <span class="studio-icon-box">${icon('trophy', 16)}</span>
                    <span class="pill-badge">${esc(t.tier)}</span>
                  </div>
                  <strong>${esc(t.name)}</strong>
                  <span class="text-muted" style="font-size:12.5px">${esc(t.desc)}</span>
                </div>`;
              })
              .join('')}
          </div>
        </section>

        <div class="bento-2">
          <section class="card panel stack-md">
            <h3 class="font-display" style="font-size:18px">Appearance &amp; Focus</h3>
            <div class="row-between">
              <span>Studio Theme</span>
              <div class="row-wrap">
                <button type="button" class="chip-btn" aria-pressed="${state.theme === 'light'}" data-set-theme="light">${icon('sun', 14)} Light</button>
                <button type="button" class="chip-btn" aria-pressed="${state.theme === 'dark'}" data-set-theme="dark">${icon('moon', 14)} Dark</button>
              </div>
            </div>
            <div class="row-between">
              <span>Daily Study Goal</span>
              <div class="row-wrap">
                ${[10, 20, 30, 50]
                  .map((n) => `<button type="button" class="chip-btn" aria-pressed="${state.dailyGoal === n}" data-goal="${n}">${n}</button>`)
                  .join('')}
              </div>
            </div>
            <div class="row-between">
              <span>Distraction-Free Workspace</span>
              <button type="button" id="btnCtrlZen" class="btn btn--sm btn--secondary">${icon('zen', 14)} Toggle Zen Mode (Z)</button>
            </div>
            <div class="row-between">
              <span>Keyboard Reference</span>
              <button type="button" id="btnCtrlKeys" class="btn btn--sm btn--secondary">${icon('keyboard', 14)} Shortcuts (?)</button>
            </div>
          </section>

          <section class="card panel stack-md">
            <div class="row-between">
              <h3 class="font-display" style="font-size:18px">Ambient Soundscape</h3>
              <span id="ambientSoundStatus" class="font-mono text-muted" style="font-size:11.5px">${activeSound === 'off' ? 'Muted' : 'Playing'}</span>
            </div>
            <div id="ambientWaveDeck" class="wave-deck wave-deck--compact ${activeSound !== 'off' ? 'is-playing' : ''}" aria-hidden="true">
              <div class="wave-deck__bars">
                ${AMBIENT_BARS.map(
                  (bh, idx) => `<span class="wave-deck__bar" style="--bh:${bh}%;--bd:${idx * 55}ms"></span>`
                ).join('')}
              </div>
            </div>
            <div class="row-wrap">
              ${SOUNDSCAPES.map(
                (sc) => `<button type="button" class="chip-btn" aria-pressed="${activeSound === sc.id}" data-sound="${sc.id}">${esc(sc.label)}</button>`
              ).join('')}
            </div>
            <label class="stack-xs">
              <span class="text-muted" style="font-size:13px">Ambient Volume (${Math.round((state.v2?.soundVolume ?? 0.32) * 100)}%)</span>
              <input id="soundVolRange" type="range" min="0" max="1" step="0.02" value="${state.v2?.soundVolume ?? 0.32}" style="width:100%">
            </label>
          </section>
        </div>

        <section class="card panel row-between">
          <div>
            <h3 class="font-display" style="font-size:18px">Data &amp; Emergency Pocket Cheat Sheet</h3>
            <p class="text-muted" style="font-size:13px;margin-top:2px">Print the 2-page A1 summary sheet or back up your study progress as JSON.</p>
          </div>
          <div class="row-wrap">
            <button type="button" id="btnPrintSheet" class="btn btn--secondary btn--sm">${icon('print', 14)} Print 2-Page Cheat Sheet</button>
            <button type="button" id="btnExportJson" class="btn btn--secondary btn--sm">${icon('download', 14)} Export JSON</button>
            <label class="btn btn--secondary btn--sm" style="cursor:pointer">
              ${icon('upload', 14)} Import JSON
              <input id="inpImportJson" type="file" accept="application/json" style="display:none">
            </label>
            <button type="button" id="btnResetAll" class="btn btn--danger btn--sm">${icon('trash', 14)} Reset</button>
          </div>
        </section>
      </div>
    `;

    root.querySelectorAll('[data-set-theme]').forEach((b) => (b.onclick = () => { setTheme(b.dataset.setTheme); paintContent(false); }));
    root.querySelectorAll('[data-goal]').forEach((b) => {
      b.onclick = () => { updateState((s) => { s.dailyGoal = Number(b.dataset.goal); }); paintContent(false); };
    });
    root.querySelector('#btnCtrlZen').onclick = () => toggleZenMode();
    root.querySelector('#btnCtrlKeys').onclick = () => openShortcutsModal();
    root.querySelectorAll('[data-sound]').forEach((b) => {
      b.onclick = () => { setSoundscape(b.dataset.sound); paintContent(false); };
    });
    root.querySelector('#soundVolRange').oninput = (e) => setSoundVolume(e.target.value);

    root.querySelector('#btnPrintSheet').onclick = async () => {
      const printHtml = await loadHtml('data/print-sheet.html');
      const pRoot = document.getElementById('printRoot');
      if (pRoot) pRoot.innerHTML = printHtml;
      window.print();
    };

    root.querySelector('#btnExportJson').onclick = () => {
      const blob = new Blob([exportProgressJson()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `goethe-a1-studio-v4-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast('Progress JSON exported.');
    };

    root.querySelector('#inpImportJson').onchange = (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          importProgressJson(String(reader.result));
          toast('Progress imported cleanly.');
          paintContent(false);
        } catch (err) {
          toast('Invalid JSON backup file.');
        }
      };
      reader.readAsText(file);
    };

    root.querySelector('#btnResetAll').onclick = () => {
      resetAllProgress();
      toast('All v4 studio progress reset.');
      paintContent(false);
    };
  }

  const unsubState = subscribe((nextState) => {
    const nextSound = nextState.v2?.soundscape || 'off';
    if (nextSound !== lastKnownSound) {
      lastKnownSound = nextSound;
      if (activeSub === 'settings') {
        const deck = stageEl.querySelector('#ambientWaveDeck');
        const status = stageEl.querySelector('#ambientSoundStatus');
        if (deck) deck.classList.toggle('is-playing', nextSound !== 'off');
        if (status) status.textContent = nextSound === 'off' ? 'Muted' : 'Playing';
        stageEl.querySelectorAll('[data-sound]').forEach((b) => {
          b.setAttribute('aria-pressed', String(b.dataset.sound === nextSound));
        });
      }
    }
  });

  await paintContent(false);

  return {
    async updateSub(nextSub) {
      activeSub = nextSub;
      stageEl.querySelectorAll('[data-rev-tab]').forEach((btn) => {
        btn.setAttribute('aria-selected', String(btn.dataset.revTab === activeSub));
      });
      await paintContent(true);
    },
    unmount() {
      unmounted = true;
      paintSeq++;
      unsubState();
      shaderHandle?.destroy();
      if (cleanupTabInd) cleanupTabInd();
    },
  };
}
