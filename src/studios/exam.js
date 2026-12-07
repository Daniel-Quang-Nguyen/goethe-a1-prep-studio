/* ==========================================================================
   Goethe A1 Studio v4 — Official 4-Skill Exam Hub
   Lobby-scale grain-gradient WebGL Hero + Live 4-Skill Animated Telemetry Rings,
   Hören (15 Qs + Live Audio Waveform Cards), Lesen (15 Qs),
   Schreiben (Form + Email + Target Word Meter),
   Sprechen (Teil 1–3, Buchstabieren/Zahlen Reflex Race, 16 Oral Sims).
   ========================================================================== */

import { loadData } from '../core/data.js';
import {
  getState,
  updateState,
  addScore,
  bumpDailyMetric,
  computeExamBreakdown,
  recordMistake,
  unlockTrophy,
} from '../core/state.js';
import { navigate } from '../core/router.js';
import { mountHeroShader, bindShaderPauseButton, isShaderPaused } from '../core/shader.js';
import { initTabIndicator, animateHeroEntrance, animatePaneIn, animateSvgArc } from '../core/motion.js';
import { speakGerman, onTTSState, stopSpeaking } from '../core/tts.js';
import { playSfx } from '../core/soundscape.js';
import { toast } from '../core/toast.js';
import { icon, esc, stripEmoji } from '../core/icons.js';

const SUBTABS = [
  { id: 'hoeren', label: 'Hören (15)' },
  { id: 'lesen', label: 'Lesen (15)' },
  { id: 'schreiben', label: 'Schreiben' },
  { id: 'sprechen', label: 'Sprechen' },
];

const HOEREN_BARS = [
  24, 38, 56, 44, 72, 86, 60, 34, 68, 92, 76, 48, 82, 96, 64, 42,
  78, 88, 54, 36, 70, 94, 62, 46, 84, 74, 40, 66, 90, 58, 34, 76,
  96, 68, 44, 80, 86, 52, 38, 72, 92, 64, 48, 82, 70, 42, 68, 88,
  56, 36, 74, 84, 58, 44, 62, 38,
];

let mockActive = false;
let mockSeconds = 65 * 60;
let mockInterval = null;

let local = {
  transcriptOpen: {},
  showEmailModel: false,
  emailRubricChecks: [false, false, false, false],
  simIdx: 0,
  simShowSol: false,
  raceMode: 'letter',
  raceTarget: 'M',
  raceFeedback: '',
  openTeil2: {},
  openTeil3: {},
};

function stopMockTimer() {
  if (mockInterval) {
    clearInterval(mockInterval);
    mockInterval = null;
  }
  mockActive = false;
}

function formatTimer(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function classifyTrap(text) {
  const t = String(text || '').toLowerCase();
  if (/nicht[^.]*sondern|warte|doch nicht|leider|kein/.test(t)) return 'Self-Correction / Pivot Trap';
  if (/uhr|euro|preis|minute|nummer|gleis|\d/.test(t)) return 'Number / Price / Time Trap';
  if (/geschlossen|ruhetag|außer betrieb|verboten/.test(t)) return 'Signage / Negation Trap';
  return 'Detail & Paraphrase Trap';
}

export async function renderExam(stageEl, initialSub = 'hoeren', { isStale } = {}) {
  const exam = await loadData('exam');
  if (isStale?.()) return null;
  let activeSub = initialSub;
  const initState = getState();
  const initScores = computeExamBreakdown(exam);

  let cleanupTabInd = null;
  let activeAudioId = null;

  const r = 18;
  const circ = 2 * Math.PI * r;

  // 1. Mount persistent Lobby-scale Studio Hero + Subtab Shell ONCE
  stageEl.innerHTML = `
    <div class="stack-lg">
      <section class="studio-hero" aria-labelledby="examHeroTitle">
        <div id="examShaderBg" class="studio-hero__fx" aria-hidden="true"></div>

        <div class="studio-hero__content">
          <span class="pill-badge pill-badge--accent" data-hero-stagger>
            ${icon('exam', 13)} Studio 03 · Start Deutsch 1
          </span>
          <h1 id="examHeroTitle" class="studio-hero__title" data-hero-title>
            4-Skill Exam Hub.
          </h1>
          <p class="studio-hero__lead" data-hero-stagger>
            Official 100-point Goethe-Zertifikat A1 scoring simulator covering Hören, Lesen, Schreiben, and Sprechen. Reach 60 points to pass.
          </p>
          <div class="studio-hero__actions" data-hero-stagger>
            <button type="button" id="btnMockTimer" class="btn ${mockActive ? 'btn--accent' : 'btn--primary'}">
              ${icon('clock', 15)}
              <span id="mockTimerLabel">${mockActive ? `Mock Active · ${formatTimer(mockSeconds)}` : 'Start 65-Min Mock'}</span>
            </button>
            <button type="button" id="btnResetExam" class="btn btn--secondary">
              ${icon('refresh', 14)}
              <span>Reset Scores</span>
            </button>
          </div>
          <div id="examHeroFact" class="studio-hero__fact" data-hero-stagger>
            Pass threshold: 60 / 100 pts · Current score: ${initScores.total} / 100 (${initScores.passed ? 'Bestanden' : 'In Progress'})
          </div>
        </div>

        <div class="studio-hero__visual" data-hero-stagger>
          <div id="examHeroVisual" class="hero-visual-card" aria-label="4-Skill Exam Telemetry Rings">
            <div class="row-between">
              <span class="eyebrow">4-Skill Telemetry</span>
              <span id="examTotalBadge" class="pill-badge ${initScores.passed ? 'pill-badge--success' : 'pill-badge--warn'}">
                ${initScores.total} / 100 · ${initScores.passed ? 'Bestanden' : 'Target 60+'}
              </span>
            </div>

            <div class="stack-xs">
              <div class="exam-threshold-track" title="60-point Goethe A1 pass mark">
                <div id="examTotalFill" class="exam-threshold-fill" style="width:${Math.min(100, initScores.total)}%"></div>
                <span class="exam-threshold-mark" aria-hidden="true"></span>
              </div>
              <div class="row-between font-mono text-muted" style="font-size:10.5px">
                <span>0 pts</span>
                <span>60 pts Pass</span>
                <span>100 pts</span>
              </div>
            </div>

            <div class="exam-rings-grid">
              ${[
                ['hoeren', 'Hören'],
                ['lesen', 'Lesen'],
                ['schreiben', 'Schreiben'],
                ['sprechen', 'Sprechen'],
              ]
                .map(
                  ([id, lbl]) => `
                <button type="button" class="exam-ring-tile ${id === activeSub ? 'is-active' : ''}" data-ring-tab="${id}">
                  <svg class="exam-ring-svg" viewBox="0 0 46 46" aria-hidden="true">
                    <circle class="exam-ring-track" cx="23" cy="23" r="${r}"></circle>
                    <circle class="exam-ring-arc" data-ring-arc="${id}" cx="23" cy="23" r="${r}"
                      stroke-dasharray="${circ.toFixed(2)}"
                      stroke-dashoffset="${circ.toFixed(2)}"></circle>
                  </svg>
                  <div class="stack-xs" style="gap:1px;min-width:0">
                    <span class="eyebrow" style="font-size:10px">${lbl}</span>
                    <strong class="font-mono" style="font-size:13.5px" data-ring-val="${id}">${initScores[id]} / 25</strong>
                  </div>
                </button>
              `
                )
                .join('')}
            </div>
          </div>
        </div>

        <button type="button" id="btnPauseExamFx" class="fx-pause-btn" aria-label="${isShaderPaused() ? 'Play background shader' : 'Pause background shader'}" title="Pause or resume background shader">
          ${icon(isShaderPaused() ? 'play' : 'pause', 13)}
        </button>
      </section>

      <div class="studio-subbar">
        <div class="tabs" role="tablist" aria-label="Exam skills" id="examTabList">
          ${SUBTABS.map(
            (t) => `<button type="button" class="tab" role="tab" aria-selected="${t.id === activeSub}" data-ex-tab="${t.id}">${esc(t.label)}</button>`
          ).join('')}
        </div>
        <span class="studio-subbar__meta" id="examSubHint">Click any telemetry ring or tab to switch exam skill</span>
      </div>

      <div id="examContent"></div>
    </div>
  `;

  const shaderHandle = mountHeroShader(stageEl.querySelector('#examShaderBg'), initState.theme, 'grain-gradient');
  bindShaderPauseButton(stageEl.querySelector('#btnPauseExamFx'));
  animateHeroEntrance(stageEl.querySelector('.studio-hero'));

  cleanupTabInd = initTabIndicator(stageEl.querySelector('#examTabList'));

  stageEl.querySelectorAll('[data-ex-tab]').forEach((b) => {
    b.onclick = () => navigate(`#/exam/${b.dataset.exTab}`);
  });
  stageEl.querySelectorAll('[data-ring-tab]').forEach((b) => {
    b.onclick = () => navigate(`#/exam/${b.dataset.ringTab}`);
  });

  function updateHeroTelemetry() {
    const scores = computeExamBreakdown(exam);
    const factEl = stageEl.querySelector('#examHeroFact');
    if (factEl) {
      factEl.textContent = `Pass threshold: 60 / 100 pts · Current score: ${scores.total} / 100 (${scores.passed ? 'Bestanden' : 'In Progress'})`;
    }
    const badge = stageEl.querySelector('#examTotalBadge');
    if (badge) {
      badge.className = `pill-badge ${scores.passed ? 'pill-badge--success' : 'pill-badge--warn'}`;
      badge.textContent = `${scores.total} / 100 · ${scores.passed ? 'Bestanden' : 'Target 60+'}`;
    }
    const fill = stageEl.querySelector('#examTotalFill');
    if (fill) fill.style.width = `${Math.min(100, scores.total)}%`;

    ['hoeren', 'lesen', 'schreiben', 'sprechen'].forEach((id) => {
      const valEl = stageEl.querySelector(`[data-ring-val="${id}"]`);
      if (valEl) valEl.textContent = `${scores[id]} / 25`;
      const arcEl = stageEl.querySelector(`[data-ring-arc="${id}"]`);
      if (arcEl) animateSvgArc(arcEl, r, Math.round((scores[id] / 25) * 100));
      const tile = stageEl.querySelector(`[data-ring-tab="${id}"]`);
      if (tile) tile.classList.toggle('is-active', id === activeSub);
    });
  }

  function syncHoerenWaveDecks() {
    stageEl.querySelectorAll('[data-hoeren-wave]').forEach((deck) => {
      const id = deck.dataset.hoerenWave;
      const isMe = id === activeAudioId;
      deck.classList.toggle('is-playing', isMe);
      const btn = deck.querySelector('[data-hoeren-play]');
      if (btn) {
        btn.className = `btn btn--sm ${isMe ? 'btn--accent' : 'btn--secondary'}`;
        btn.innerHTML = `${icon(isMe ? 'stop' : 'volume', 14)} ${isMe ? 'Stop Audio' : 'Play Audio'}`;
      }
    });
  }

  const unsubTTS = onTTSState(({ speaking, source }) => {
    activeAudioId =
      speaking && typeof source === 'string' && source.startsWith('exam-hoeren:')
        ? source.slice('exam-hoeren:'.length)
        : null;
    syncHoerenWaveDecks();
  });

  const syncMockBtn = () => {
    const btn = stageEl.querySelector('#btnMockTimer');
    const lbl = stageEl.querySelector('#mockTimerLabel');
    if (btn) btn.className = `btn ${mockActive ? 'btn--accent' : 'btn--primary'}`;
    if (lbl) lbl.textContent = mockActive ? `Mock Active · ${formatTimer(mockSeconds)}` : 'Start 65-Min Mock';
  };

  stageEl.querySelector('#btnMockTimer').onclick = () => {
    if (mockActive) {
      stopMockTimer();
      syncMockBtn();
      return;
    }
    mockActive = true;
    mockSeconds = 65 * 60;
    mockInterval = setInterval(() => {
      mockSeconds--;
      const lbl = stageEl.querySelector('#mockTimerLabel');
      if (lbl) lbl.textContent = `Mock Active · ${formatTimer(mockSeconds)}`;
      if (mockSeconds <= 0) {
        stopMockTimer();
        toast('65-minute Mock Exam timer complete!');
        syncMockBtn();
      }
    }, 1000);
    syncMockBtn();
  };

  stageEl.querySelector('#btnResetExam').onclick = () => {
    stopMockTimer();
    syncMockBtn();
    updateState((s) => {
      s.examHub = {
        hoerenAnswers: {},
        lesenAnswers: {},
        schreibenFormAnswers: {},
        schreibenEmailText: '',
        schreibenFormScore: 0,
        schreibenEmailScore: 0,
        sprechenTeil1Score: 0,
        sprechenTeil2Score: 0,
        sprechenTeil3Score: 0,
      };
    });
    local.transcriptOpen = {};
    local.emailRubricChecks = [false, false, false, false];
    toast('Exam Hub scores cleared.');
    updateHeroTelemetry();
    paintContent(false);
  };

  const paintContent = (withPaneAnim = false) => {
    const content = stageEl.querySelector('#examContent');
    if (!content) return;
    const eh = getState().examHub;
    updateHeroTelemetry();

    const subHint = stageEl.querySelector('#examSubHint');
    if (subHint) {
      const hints = {
        hoeren: 'Play audio waveforms and watch for self-correction traps',
        lesen: 'Scan passages for exact times, prices & negation cues',
        schreiben: 'Fill all 5 form slots & write a 20–30 word formal email',
        sprechen: 'Practice Teil 1–3 cards, Reflex Race & 16 oral simulations',
      };
      subHint.textContent = hints[activeSub] || '';
    }

    if (activeSub === 'hoeren') paintHoeren(content, exam.hoeren, eh);
    else if (activeSub === 'lesen') paintLesen(content, exam.lesen, eh);
    else if (activeSub === 'schreiben') paintSchreiben(content, exam.schreiben, eh);
    else if (activeSub === 'sprechen') paintSprechen(content, exam.sprechen, exam.sim, eh);

    if (withPaneAnim) animatePaneIn(content);
  };

  function paintHoeren(root, list, eh) {
    root.innerHTML = `
      <div class="stack-md">
        ${list
          .map((q, idx) => {
            const picked = eh.hoerenAnswers?.[q.id];
            const answered = typeof picked === 'number';
            const ok = answered && picked === q.answer;
            const trOpen = Boolean(local.transcriptOpen[q.id]);
            const playingThis = activeAudioId === q.id;
            return `
            <article class="card panel stack-md">
              <div class="row-between">
                <div class="row-wrap">
                  <span class="pill-badge pill-badge--accent">Teil ${q.teil} · Q${idx + 1}</span>
                  <span class="text-muted" style="font-size:13px">${esc(q.context)}</span>
                </div>
                <button type="button" class="btn btn--sm btn--ghost" data-tr-toggle="${q.id}">${trOpen ? 'Hide Script' : 'Transcript'}</button>
              </div>

              <!-- Live Audio Waveform Card -->
              <div class="wave-deck wave-deck--compact ${playingThis ? 'is-playing' : ''}" data-hoeren-wave="${q.id}">
                <div class="row-between">
                  <button type="button" class="btn btn--sm ${playingThis ? 'btn--accent' : 'btn--secondary'}" data-hoeren-play="${q.id}" data-say="${esc(/\s[—–]\s/.test(q.audioScript) && q.transcript ? q.transcript : q.audioScript)}" data-say-mode="${/\s[—–]\s/.test(q.audioScript) ? 'conversation' : 'read'}">
                    ${icon(playingThis ? 'stop' : 'volume', 14)} ${playingThis ? 'Stop Audio' : 'Play Audio'}
                  </button>
                  <span class="font-mono text-muted" style="font-size:11px">Hören Teil ${q.teil} · ${/\s[—–]\s/.test(q.audioScript) ? 'Multi-Voice Dialogue' : 'Verbatim Read'}</span>
                </div>
                <div class="wave-deck__bars" aria-hidden="true">
                  ${HOEREN_BARS.map(
                    (bh, bIdx) => `<span class="wave-deck__bar" style="--bh:${bh}%;--bd:${bIdx * 44}ms"></span>`
                  ).join('')}
                </div>
              </div>

              ${trOpen ? `<div class="rule-box" style="white-space:pre-line">${esc(q.transcript)}</div>` : ''}

              <div class="font-display" style="font-size:19px">${esc(q.question)}</div>

              <div class="option-grid">
                ${q.options
                  .map((opt, oIdx) => {
                    let cls = 'option-btn';
                    if (answered) {
                      if (oIdx === q.answer) cls += ' is-correct';
                      else if (oIdx === picked) cls += ' is-wrong';
                    }
                    return `<button type="button" class="${cls}" data-h-id="${q.id}" data-h-opt="${oIdx}"><span class="option-key">${oIdx + 1}</span><span>${esc(opt)}</span></button>`;
                  })
                  .join('')}
              </div>

              ${
                answered
                  ? `
                <div class="${ok ? 'rule-box' : 'tip-box'} stack-xs">
                  <div><strong>${ok ? 'Correct' : 'Mistake Autopsy'}:</strong> ${esc(q.explanation)}</div>
                  <div class="font-mono" style="font-size:11.5px">Trap Pattern: ${esc(classifyTrap(q.audioScript))} · ${esc(q.examTip)}</div>
                </div>
              `
                  : ''
              }
            </article>
          `;
          })
          .join('')}
      </div>
    `;

    root.querySelectorAll('[data-hoeren-play]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.hoerenPlay;
        if (activeAudioId === id) {
          stopSpeaking();
          return;
        }
        speakGerman(b.dataset.say, null, `exam-hoeren:${id}`, { mode: b.dataset.sayMode || 'auto' });
      };
    });
    root.querySelectorAll('[data-tr-toggle]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.trToggle;
        local.transcriptOpen[id] = !local.transcriptOpen[id];
        paintContent(false);
      };
    });
    root.querySelectorAll('[data-h-opt]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.hId;
        const opt = Number(b.dataset.hOpt);
        const q = list.find((x) => x.id === id);
        updateState((s) => { s.examHub.hoerenAnswers[id] = opt; });
        if (q && opt === q.answer) {
          addScore(10, true);
          playSfx('correct');
        } else if (q) {
          playSfx('wrong');
          recordMistake({ id, type: 'exam', domain: 'hoeren', topic: `Hören Teil ${q.teil}`, prompt: q.question, correct: q.options[q.answer], wrong: q.options[opt], rule: q.explanation });
        }
        const t1All = list.filter((x) => x.teil === 1);
        if (t1All.every((x) => getState().examHub.hoerenAnswers?.[x.id] === x.answer && !Object.values(local.transcriptOpen).some(Boolean))) {
          unlockTrophy('adlerohr');
        }
        paintContent(false);
      };
    });
  }

  function paintLesen(root, list, eh) {
    root.innerHTML = `
      <div class="stack-md">
        ${list
          .map((q, idx) => {
            const picked = eh.lesenAnswers?.[q.id];
            const answered = typeof picked === 'number';
            const ok = answered && picked === q.answer;
            return `
            <article class="card panel stack-md">
              <div class="row-between">
                <span class="pill-badge pill-badge--accent">Teil ${q.teil} · Reading ${idx + 1}</span>
                <button type="button" class="btn btn--sm btn--ghost" data-say="${esc(q.passage)}">${icon('volume', 14)} Read Aloud</button>
              </div>
              <div class="card panel--compact" style="background:var(--surface);white-space:pre-line;font-size:14.5px;line-height:1.6">${esc(q.passage)}</div>
              <div class="font-display" style="font-size:18.5px">${esc(q.question)}</div>
              <div class="option-grid">
                ${q.options
                  .map((opt, oIdx) => {
                    let cls = 'option-btn';
                    if (answered) {
                      if (oIdx === q.answer) cls += ' is-correct';
                      else if (oIdx === picked) cls += ' is-wrong';
                    }
                    return `<button type="button" class="${cls}" data-l-id="${q.id}" data-l-opt="${oIdx}"><span class="option-key">${oIdx + 1}</span><span>${esc(opt)}</span></button>`;
                  })
                  .join('')}
              </div>
              ${
                answered
                  ? `
                <div class="${ok ? 'rule-box' : 'tip-box'} stack-xs">
                  <div><strong>${ok ? 'Correct' : 'Autopsy'}:</strong> ${esc(q.explanation)}</div>
                  <div class="font-mono" style="font-size:11.5px">${esc(classifyTrap(q.passage))} · ${esc(q.examTip)}</div>
                </div>
              `
                  : ''
              }
            </article>
          `;
          })
          .join('')}
      </div>
    `;

    root.querySelectorAll('[data-say]').forEach((b) => (b.onclick = () => speakGerman(b.dataset.say)));
    root.querySelectorAll('[data-l-opt]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.lId;
        const opt = Number(b.dataset.lOpt);
        const q = list.find((x) => x.id === id);
        updateState((s) => { s.examHub.lesenAnswers[id] = opt; });
        if (q && opt === q.answer) {
          addScore(10, true);
          playSfx('correct');
        } else if (q) {
          playSfx('wrong');
          recordMistake({ id, type: 'exam', domain: 'lesen', topic: `Lesen Teil ${q.teil}`, prompt: q.question, correct: q.options[q.answer], wrong: q.options[opt], rule: q.explanation });
        }
        paintContent(false);
      };
    });
  }

  function paintSchreiben(root, sch, eh) {
    const emailTxt = eh.schreibenEmailText || '';
    const wc = emailTxt.trim() ? emailTxt.trim().split(/\s+/).length : 0;
    const wordPct = Math.min(100, Math.round((wc / 30) * 100));

    root.innerHTML = `
      <div class="bento-2" style="align-items:start">
        <section class="card panel stack-md">
          <div class="row-between">
            <span class="pill-badge pill-badge--accent">Teil 1 · Formular (10 pts)</span>
            <span class="font-mono" style="font-size:12px">Score: ${eh.schreibenFormScore || 0} / 10</span>
          </div>
          <p class="text-secondary" style="font-size:13.5px;line-height:1.55">${esc(sch.teil1.context)}</p>
          <div class="stack-sm">
            ${sch.teil1.formFields
              .map(
                (f) => `
              <label class="stack-xs">
                <span style="font-size:13px;font-weight:600">${esc(f.label)}</span>
                <input type="text" data-german-input class="field-input" data-sch-fld="${f.id}"
                  placeholder="${esc(f.placeholder)}" value="${esc(eh.schreibenFormAnswers?.[f.id] || '')}">
              </label>
            `
              )
              .join('')}
          </div>
          <div class="row-between">
            <button type="button" id="btnCheckForm" class="btn btn--primary">Grade Form</button>
            <span class="text-muted font-mono" style="font-size:12px" id="formHintMsg"></span>
          </div>
        </section>

        <section class="card panel stack-md">
          <div class="row-between">
            <span class="pill-badge pill-badge--accent">Teil 2 · E-Mail (15 pts)</span>
            <span class="font-mono" style="font-size:12px" id="emailWordCounter">${wc} words (target 20–30)</span>
          </div>
          <div class="progress-track" aria-label="Target email length meter">
            <div id="emailWordBar" class="progress-fill" style="width:${wordPct}%"></div>
          </div>
          <p class="text-secondary" style="font-size:13.5px">${esc(sch.teil2.prompt)}</p>
          <ul class="stack-xs" style="padding:12px;border-radius:var(--r-md);background:var(--surface);font-size:13px">
            ${sch.teil2.points.map((p) => `<li>${esc(p)}</li>`).join('')}
          </ul>
          <textarea id="emailComposer" data-german-input class="field-textarea" placeholder="Sehr geehrte Damen und Herren, ...">${esc(emailTxt)}</textarea>

          <div class="stack-xs">
            <span class="eyebrow">Self-Check Rubric</span>
            ${sch.teil2.rubric
              .map(
                (rb, idx) => `
              <label class="row-wrap" style="font-size:13px;cursor:pointer">
                <input type="checkbox" data-rubric="${idx}" ${local.emailRubricChecks[idx] ? 'checked' : ''}>
                <span>${esc(rb)}</span>
              </label>
            `
              )
              .join('')}
          </div>

          <div class="row-between">
            <button type="button" id="btnToggleEmailModel" class="btn btn--sm btn--secondary">${local.showEmailModel ? 'Hide Model' : 'Model Answer'}</button>
            <button type="button" id="btnScoreEmail" class="btn btn--sm btn--primary">Save Email Score</button>
          </div>
          ${local.showEmailModel ? `<div class="rule-box" style="white-space:pre-line">${esc(sch.teil2.modelSolution)}</div>` : ''}
        </section>
      </div>
    `;

    root.querySelector('#btnCheckForm').onclick = () => {
      let okCount = 0;
      const answers = {};
      sch.teil1.formFields.forEach((f) => {
        const inp = root.querySelector(`[data-sch-fld="${f.id}"]`);
        const val = (inp?.value || '').trim();
        answers[f.id] = val;
        const match = (f.accepted || [f.answer]).some((a) => a.toLowerCase() === val.toLowerCase());
        if (match) okCount++;
      });
      const pts = okCount * 2;
      updateState((s) => {
        s.examHub.schreibenFormAnswers = answers;
        s.examHub.schreibenFormScore = pts;
      });
      if (pts >= 8) playSfx('correct');
      else playSfx('wrong');
      toast(`Form graded: ${okCount}/5 fields correct (${pts}/10 pts).`);
      paintContent(false);
    };

    const composer = root.querySelector('#emailComposer');
    composer.oninput = (e) => {
      const val = e.target.value;
      const count = val.trim() ? val.trim().split(/\s+/).length : 0;
      updateState((s) => { s.examHub.schreibenEmailText = val; });
      const ctr = root.querySelector('#emailWordCounter');
      if (ctr) ctr.textContent = `${count} words (target 20–30)`;
      const bar = root.querySelector('#emailWordBar');
      if (bar) bar.style.width = `${Math.min(100, Math.round((count / 30) * 100))}%`;
    };
    root.querySelectorAll('[data-rubric]').forEach((cb) => {
      cb.onchange = () => { local.emailRubricChecks[Number(cb.dataset.rubric)] = cb.checked; };
    });
    root.querySelector('#btnToggleEmailModel').onclick = () => { local.showEmailModel = !local.showEmailModel; paintContent(false); };
    root.querySelector('#btnScoreEmail').onclick = () => {
      const words = (getState().examHub.schreibenEmailText || '').trim().split(/\s+/).filter(Boolean).length;
      const checked = local.emailRubricChecks.filter(Boolean).length;
      const pts = Math.min(15, Math.round((checked / 4) * 15));
      updateState((s) => { s.examHub.schreibenEmailScore = pts; });
      if (words >= 20 && words <= 35) unlockTrophy('scribe');
      addScore(10, true);
      playSfx('mastered');
      toast(`Email scored: ${pts}/15 pts.`);
      paintContent(false);
    };
  }

  function paintSprechen(root, sp, sims) {
    const sim = sims[local.simIdx % sims.length];
    root.innerHTML = `
      <div class="stack-md">
        <div class="bento-2" style="align-items:start">
          <div class="card panel stack-md">
            <div class="row-between">
              <span class="pill-badge pill-badge--accent">Teil 1 · Self-Introduction (5 pts)</span>
              <button type="button" id="btnScoreSp1" class="btn btn--sm btn--primary">Mark 5/5 Pts</button>
            </div>
            <p class="text-muted" style="font-size:13px">${esc(sp.teil1.instructions)}</p>
            <div class="stack-xs">
              ${sp.teil1.prompts
                .map(
                  (p) => `
                <div class="row-between" style="padding:8px 10px;border-radius:8px;background:var(--surface)">
                  <div><strong style="font-size:13px">${esc(p.key)}:</strong> <span style="font-size:13px">${esc(p.prompt)}</span></div>
                  <button type="button" class="btn btn--sm btn--ghost" data-say="${esc(p.prompt)}">${icon('volume', 13)}</button>
                </div>`
                )
                .join('')}
            </div>
          </div>

          <div class="card panel stack-md">
            <div class="row-between">
              <span class="eyebrow">Buchstabieren &amp; Zahlen Reflex Race</span>
              <div class="row-wrap">
                <button type="button" class="chip-btn" aria-pressed="${local.raceMode === 'letter'}" data-rm="letter">Letters</button>
                <button type="button" class="chip-btn" aria-pressed="${local.raceMode === 'number'}" data-rm="number">Numbers</button>
              </div>
            </div>
            <p class="text-muted" style="font-size:13px">Listen to the spoken German prompt and type the exact character or number.</p>
            <div class="row-wrap">
              <button type="button" id="btnPlayRace" class="btn btn--secondary">${icon('volume', 15)} Hear Prompt</button>
              <button type="button" id="btnNextRace" class="btn btn--ghost">New Target</button>
            </div>
            <div class="row-wrap">
              <input id="raceInp" class="field-input" style="flex:1" type="text" placeholder="Type letter (e.g. M) or digits...">
              <button type="button" id="btnCheckRace" class="btn btn--primary">Check</button>
            </div>
            ${local.raceFeedback ? `<div class="rule-box">${esc(local.raceFeedback)}</div>` : ''}
          </div>
        </div>

        <div class="bento-2" style="align-items:start">
          <div class="card panel stack-md">
            <div class="row-between">
              <span class="pill-badge pill-badge--accent">Teil 2 · Thema-Karten (${(sp.teil2 || []).length})</span>
              <button type="button" id="btnScoreSp2" class="btn btn--sm btn--primary">Mark 10/10 Pts</button>
            </div>
            <p class="text-muted" style="font-size:13px">Click any topic card to reveal a model question &amp; answer.</p>
            <div class="bento-2" style="gap:8px">
              ${(sp.teil2 || [])
                .map((c) => {
                  const open = Boolean(local.openTeil2[c.id]);
                  return `
                  <div class="card panel--compact stack-xs" style="background:var(--surface)">
                    <button type="button" class="row-between" style="width:100%;text-align:left" data-t2-id="${esc(c.id)}">
                      <div>
                        <div class="eyebrow" style="font-size:10px">${esc(c.theme)}</div>
                        <strong class="font-display" style="font-size:15px">${esc(c.card)}</strong>
                      </div>
                      <span class="kbd-chip">${open ? '−' : '+'}</span>
                    </button>
                    ${
                      open
                        ? `<div class="stack-xs" style="padding-top:6px;border-top:1px solid var(--line);font-size:12.5px">
                            <div><strong>Q:</strong> ${esc(c.question)}</div>
                            <div><strong>A:</strong> ${esc(c.answer)}</div>
                            <button type="button" class="btn btn--sm btn--ghost" style="align-self:flex-start" data-say="${esc(`${c.question} ${c.answer}`)}">${icon('volume', 13)} Listen</button>
                          </div>`
                        : ''
                    }
                  </div>`;
                })
                .join('')}
            </div>
          </div>

          <div class="card panel stack-md">
            <div class="row-between">
              <span class="pill-badge pill-badge--accent">Teil 3 · Bitten &amp; Reaktionen (${(sp.teil3 || []).length})</span>
              <button type="button" id="btnScoreSp3" class="btn btn--sm btn--primary">Mark 10/10 Pts</button>
            </div>
            <p class="text-muted" style="font-size:13px">Click any request card to inspect polite phrasing &amp; reaction.</p>
            <div class="bento-2" style="gap:8px">
              ${(sp.teil3 || [])
                .map((c) => {
                  const open = Boolean(local.openTeil3[c.id]);
                  return `
                  <div class="card panel--compact stack-xs" style="background:var(--surface)">
                    <button type="button" class="row-between" style="width:100%;text-align:left" data-t3-id="${esc(c.id)}">
                      <strong class="font-display" style="font-size:14.5px">${esc(stripEmoji(c.object))}</strong>
                      <span class="kbd-chip">${open ? '−' : '+'}</span>
                    </button>
                    ${
                      open
                        ? `<div class="stack-xs" style="padding-top:6px;border-top:1px solid var(--line);font-size:12.5px">
                            <div><strong>Bitte:</strong> ${esc(c.request)}</div>
                            <div><strong>Reaktion:</strong> ${esc(c.reaction)}</div>
                            <button type="button" class="btn btn--sm btn--ghost" style="align-self:flex-start" data-say="${esc(`${c.request} ${c.reaction}`)}">${icon('volume', 13)} Listen</button>
                          </div>`
                        : ''
                    }
                  </div>`;
                })
                .join('')}
            </div>
          </div>
        </div>

        <div class="card panel stack-md">
          <div class="row-between">
            <div>
              <span class="pill-badge">${esc(sim.type)} · Scenario ${local.simIdx + 1}/${sims.length}</span>
              <h3 class="font-display" style="font-size:20px;margin-top:6px">${esc(sim.title)}</h3>
            </div>
          </div>
          <p class="text-secondary" style="font-size:14px">${esc(sim.desc)}</p>
          <div class="row-wrap">
            <button type="button" id="btnSimToggle" class="btn btn--primary">${local.simShowSol ? 'Hide Sample Response' : 'Reveal Sample Response'}</button>
            <button type="button" class="btn btn--secondary" data-say="${esc(sim.solution)}">${icon('volume', 14)} Hear Sample</button>
            <button type="button" id="btnSimPrev" class="btn btn--ghost">${icon('chevronLeft', 14)} Prev</button>
            <button type="button" id="btnSimNext" class="btn btn--ghost">Next ${icon('chevronRight', 14)}</button>
          </div>
          ${
            local.simShowSol
              ? `
            <div class="rule-box stack-xs">
              <div><strong>Candidate:</strong> ${esc(sim.solution)}</div>
              <div><strong>Examiner:</strong> <em>${esc(sim.reaction)}</em></div>
            </div>
          `
              : ''
          }
        </div>
      </div>
    `;

    root.querySelectorAll('[data-say]').forEach((b) => (b.onclick = () => speakGerman(b.dataset.say)));
    root.querySelectorAll('[data-t2-id]').forEach((b) => {
      b.onclick = () => { local.openTeil2[b.dataset.t2Id] = !local.openTeil2[b.dataset.t2Id]; paintContent(false); };
    });
    root.querySelectorAll('[data-t3-id]').forEach((b) => {
      b.onclick = () => { local.openTeil3[b.dataset.t3Id] = !local.openTeil3[b.dataset.t3Id]; paintContent(false); };
    });
    root.querySelector('#btnScoreSp1').onclick = () => {
      updateState((s) => { s.examHub.sprechenTeil1Score = 5; });
      playSfx('mastered');
      paintContent(false);
    };
    root.querySelector('#btnScoreSp2').onclick = () => {
      updateState((s) => { s.examHub.sprechenTeil2Score = 10; });
      playSfx('mastered');
      paintContent(false);
    };
    root.querySelector('#btnScoreSp3').onclick = () => {
      updateState((s) => { s.examHub.sprechenTeil3Score = 10; });
      playSfx('mastered');
      paintContent(false);
    };

    const pickNewRace = () => {
      if (local.raceMode === 'letter') {
        const entry = sp.teil1.alphabet[Math.floor(Math.random() * sp.teil1.alphabet.length)];
        local.raceTarget = entry.letter;
        speakGerman(`${entry.spoken} wie ${entry.word}`);
      } else {
        const num = String(Math.floor(10 + Math.random() * 89));
        local.raceTarget = num;
        speakGerman(num);
      }
      local.raceFeedback = '';
    };

    root.querySelectorAll('[data-rm]').forEach((b) => {
      b.onclick = () => {
        local.raceMode = b.dataset.rm;
        pickNewRace();
        paintContent(false);
      };
    });
    root.querySelector('#btnPlayRace').onclick = () => {
      if (local.raceMode === 'letter') {
        const entry = sp.teil1.alphabet.find((a) => a.letter === local.raceTarget) || sp.teil1.alphabet[0];
        speakGerman(`${entry.spoken} wie ${entry.word}`);
      } else {
        speakGerman(local.raceTarget);
      }
    };
    root.querySelector('#btnNextRace').onclick = () => { pickNewRace(); paintContent(false); };
    root.querySelector('#btnCheckRace').onclick = () => {
      const val = (root.querySelector('#raceInp')?.value || '').trim().toUpperCase();
      if (val === local.raceTarget.toUpperCase()) {
        local.raceFeedback = `Correct! Target was "${local.raceTarget}" (+10 XP)`;
        addScore(10, true);
        bumpDailyMetric('raceCorrect', 1);
        playSfx('correct');
      } else {
        local.raceFeedback = `Expected "${local.raceTarget}" (you typed "${val || '—'}").`;
        playSfx('wrong');
      }
      paintContent(false);
    };

    root.querySelector('#btnSimToggle').onclick = () => { local.simShowSol = !local.simShowSol; paintContent(false); };
    root.querySelector('#btnSimPrev').onclick = () => { local.simIdx = (local.simIdx - 1 + sims.length) % sims.length; local.simShowSol = false; paintContent(false); };
    root.querySelector('#btnSimNext').onclick = () => { local.simIdx = (local.simIdx + 1) % sims.length; local.simShowSol = false; paintContent(false); };
  }

  paintContent(false);

  return {
    updateSub(nextSub) {
      activeSub = nextSub;
      stageEl.querySelectorAll('[data-ex-tab]').forEach((btn) => {
        btn.setAttribute('aria-selected', String(btn.dataset.exTab === activeSub));
      });
      paintContent(true);
    },
    unmount() {
      stopMockTimer();
      unsubTTS();
      shaderHandle?.destroy();
      if (cleanupTabInd) cleanupTabInd();
    },
  };
}
