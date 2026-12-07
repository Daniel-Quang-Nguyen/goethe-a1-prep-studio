/* ==========================================================================
   Goethe A1 Studio v4 — Home Launchpad
   Tasteskill gradient-mesh WebGL hero, animated SVG Readiness Ring,
   Daily Target & Cultural Rank, Mystery Drop, and 4 Studio Cards.
   ========================================================================== */

import { loadData, loadMany } from '../core/data.js';
import {
  getState,
  getCurrentRank,
  computeReadiness,
  getDueSrsItems,
  DEFAULT_RANKS,
} from '../core/state.js';
import { navigate } from '../core/router.js';
import { mountHeroShader, bindShaderPauseButton, isShaderPaused } from '../core/shader.js';
import { animateHeroEntrance, animateNumber } from '../core/motion.js';
import { speakGerman } from '../core/tts.js';
import { icon, mArrow, esc } from '../core/icons.js';
import { startSmartSession } from './smart-session.js';

export async function renderHome(stageEl, { isStale } = {}) {
  const [{ exam, extras }] = await Promise.all([
    loadMany(['exam', 'extras']),
  ]);
  if (isStale?.()) return null;

  const s = getState();
  const ranks = extras?.ranks || DEFAULT_RANKS;
  const rankInfo = getCurrentRank(ranks);
  const readiness = computeReadiness(exam);
  const dueCount = getDueSrsItems().length;
  const drops = extras?.mysteryDrops || [];
  const daySeed = new Date().getDate();
  const todayDrop = drops.length ? drops[daySeed % drops.length] : null;
  const dropMetricVal = todayDrop ? (s.v2?.dailyMetrics?.[todayDrop.metric] || 0) : 0;

  const r = 32;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - readiness.overall / 100);

  const lastStudioName = (s.lastRoute || '#/grammar/lab').replace('#/', '').split('/')[0] || 'grammar';

  stageEl.innerHTML = `
    <div class="home-grid">
      <!-- Tasteskill WebGL Shader Hero -->
      <section class="home-hero" aria-labelledby="homeHeroTitle">
        <div id="homeShaderBg" class="home-hero__fx" aria-hidden="true"></div>

        <div class="home-hero__content">
          <span class="pill-badge pill-badge--accent" data-hero-stagger>
            ${icon('sparkles', 13)} Start Deutsch 1 · CEFR A1
          </span>
          <h1 id="homeHeroTitle" class="home-hero__title" data-hero-title>
            Build fluent German syntax, daily.
          </h1>
          <p class="home-hero__lead" data-hero-stagger>
            Master V2 word order, 250 everyday sayings, 160 noun genders, and official 4-skill Goethe A1 mock exams in one focused workbench.
          </p>
          <div class="home-hero__actions" data-hero-stagger>
            <button type="button" id="btnHomeSmart" class="btn btn--primary">
              ${icon('zap', 16)}
              <span>Start 10-Min Smart Session</span>
              ${mArrow()}
            </button>
            <button type="button" id="btnHomeResume" class="btn btn--secondary">
              <span>Resume ${esc(lastStudioName.charAt(0).toUpperCase() + lastStudioName.slice(1))}</span>
            </button>
          </div>
          <div class="home-hero__fact" data-hero-stagger>
            Pass threshold: 60 / 100 pts · ${dueCount} SRS items due · Press <span class="kbd-chip">⌘K</span> to search anywhere
          </div>
        </div>

        <div class="home-hero__gauge" data-hero-stagger>
          <div class="gauge-card">
            <div class="row-between">
              <span class="eyebrow">Exam Readiness</span>
              <span class="pill-badge ${readiness.overall >= 60 ? 'pill-badge--success' : ''}">
                ${readiness.overall >= 60 ? 'Exam Ready' : 'Building Base'}
              </span>
            </div>

            <div class="gauge-ring-wrap">
              <svg class="gauge-svg" viewBox="0 0 80 80" aria-hidden="true">
                <circle class="gauge-track" cx="40" cy="40" r="${r}"></circle>
                <circle id="homeGaugeArc" class="gauge-arc" cx="40" cy="40" r="${r}"
                  stroke-dasharray="${circ.toFixed(2)}"
                  stroke-dashoffset="${circ.toFixed(2)}"></circle>
              </svg>
              <div>
                <div id="homeGaugePct" class="gauge-pct">${readiness.overall}%</div>
                <div class="text-muted" style="font-size:12px;margin-top:4px">Composite A1 index</div>
              </div>
            </div>

            <div class="mini-bars">
              <div class="mini-bar-row">
                <div class="mini-bar-label"><span>Grammar</span><span>${readiness.grammarPct}%</span></div>
                <div class="progress-track"><div class="progress-fill" style="width:${readiness.grammarPct}%"></div></div>
              </div>
              <div class="mini-bar-row">
                <div class="mini-bar-label"><span>Vocab</span><span>${readiness.vocabPct}%</span></div>
                <div class="progress-track"><div class="progress-fill" style="width:${readiness.vocabPct}%"></div></div>
              </div>
              <div class="mini-bar-row">
                <div class="mini-bar-label"><span>4-Skill Exam</span><span>${readiness.examPct}%</span></div>
                <div class="progress-track"><div class="progress-fill" style="width:${readiness.examPct}%"></div></div>
              </div>
              <div class="mini-bar-row">
                <div class="mini-bar-label"><span>Leitner SRS</span><span>${readiness.srsPct}%</span></div>
                <div class="progress-track"><div class="progress-fill" style="width:${readiness.srsPct}%"></div></div>
              </div>
            </div>
          </div>
        </div>

        <button type="button" id="btnPauseHeroFx" class="fx-pause-btn" aria-label="${isShaderPaused() ? 'Play background shader' : 'Pause background shader'}" title="Pause or resume background mesh">
          ${icon(isShaderPaused() ? 'play' : 'pause', 13)}
        </button>
      </section>

      <!-- Bento Status Strip -->
      <section class="bento-3" aria-label="Today's study overview">
        <div class="card stat-card">
          <div class="row-between">
            <span class="eyebrow">Daily Target</span>
            <span class="pill-badge pill-badge--accent">${s.streak || 0}d streak</span>
          </div>
          <div class="row-between" style="align-items:baseline">
            <strong class="font-display" style="font-size:28px;line-height:1">${s.dailyCompleted || 0} <span class="text-muted" style="font-size:16px">/ ${s.dailyGoal || 20}</span></strong>
            <span class="font-mono text-muted" style="font-size:12px">${s.score || 0} pts</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${Math.min(100, Math.round(((s.dailyCompleted || 0) / Math.max(1, s.dailyGoal || 20)) * 100))}%"></div>
          </div>
        </div>

        <div class="card stat-card">
          <div class="row-between">
            <span class="eyebrow">Cultural Rank · Lvl ${rankInfo.current.level}</span>
            <span class="pill-badge">${esc(rankInfo.current.tier)}</span>
          </div>
          <div>
            <div class="font-display" style="font-size:22px;font-weight:600">${esc(rankInfo.current.title)}</div>
            <div class="text-muted" style="font-size:12.5px;margin-top:2px">${esc(rankInfo.current.desc)}</div>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${rankInfo.pct}%"></div>
          </div>
        </div>

        <div class="card stat-card">
          <div class="row-between">
            <span class="eyebrow">Daily Exam Trap</span>
            <button type="button" id="btnSpeakDrop" class="btn btn--sm btn--ghost" title="Listen to A1 phrase">
              ${icon('volume', 14)}
            </button>
          </div>
          <p class="text-secondary" style="font-size:13px;line-height:1.45">
            ${esc(todayDrop ? todayDrop.tip : 'Watch for "nicht..., sondern..." corrections in Goethe Hören Teil 1.')}
          </p>
          ${todayDrop ? `
            <div class="row-between" style="margin-top:auto;padding-top:4px">
              <span class="font-mono text-muted" style="font-size:11px">${esc(todayDrop.challenge)} (${Math.min(dropMetricVal, todayDrop.target)}/${todayDrop.target})</span>
              <button type="button" class="btn btn--sm btn--secondary" data-drop-route="${esc(todayDrop.route)}">Go ${mArrow()}</button>
            </div>
          ` : ''}
        </div>
      </section>

      <!-- 4 Core Studios -->
      <section class="stack-md" aria-label="Study studios">
        <div class="row-between">
          <h2 class="font-display" style="font-size:20px;font-weight:600">Study Studios</h2>
          <span class="text-muted" style="font-size:13px">Press keys 1–4 or use the left rail</span>
        </div>
        <div class="bento-4">
          <button type="button" class="card card--interactive studio-launch-card" data-jump="#/grammar/lab">
            <div class="studio-launch-card__top">
              <span class="studio-icon-box">${icon('grammar', 18)}</span>
              <span class="kbd-chip">1</span>
            </div>
            <div class="stack-xs">
              <strong class="font-display" style="font-size:18px">Grammar Studio</strong>
              <span class="text-muted" style="font-size:13px">8 rule labs, 235 drills, V2 Satzklammer, Case Explorer & Fehler finden.</span>
            </div>
            <span class="font-mono" style="font-size:12px;color:var(--accent-text)">Open lab ${mArrow()}</span>
          </button>

          <button type="button" class="card card--interactive studio-launch-card" data-jump="#/vocab/modules">
            <div class="studio-launch-card__top">
              <span class="studio-icon-box">${icon('vocab', 18)}</span>
              <span class="kbd-chip">2</span>
            </div>
            <div class="stack-xs">
              <strong class="font-display" style="font-size:18px">Vocab & Immersion</strong>
              <span class="text-muted" style="font-size:13px">9 modules, 250 sayings, 160 gender drills, 60s Blitz, Dictation & Living Germany.</span>
            </div>
            <span class="font-mono" style="font-size:12px;color:var(--accent-text)">Open vocab ${mArrow()}</span>
          </button>

          <button type="button" class="card card--interactive studio-launch-card" data-jump="#/exam/hoeren">
            <div class="studio-launch-card__top">
              <span class="studio-icon-box">${icon('exam', 18)}</span>
              <span class="kbd-chip">3</span>
            </div>
            <div class="stack-xs">
              <strong class="font-display" style="font-size:18px">4-Skill Exam Hub</strong>
              <span class="text-muted" style="font-size:13px">Official Start Deutsch 1 Hören, Lesen, Schreiben & Sprechen simulator.</span>
            </div>
            <span class="font-mono" style="font-size:12px;color:var(--accent-text)">Start mock ${mArrow()}</span>
          </button>

          <button type="button" class="card card--interactive studio-launch-card" data-jump="#/review/mistakes">
            <div class="studio-launch-card__top">
              <span class="studio-icon-box">${icon('review', 18)}</span>
              <span class="kbd-chip">4</span>
            </div>
            <div class="stack-xs">
              <strong class="font-display" style="font-size:18px">Review & Reference</strong>
              <span class="text-muted" style="font-size:13px">6-Box Leitner SRS, Mistake Bank, Reference Manual & Print Cheat Sheet.</span>
            </div>
            <span class="font-mono" style="font-size:12px;color:var(--accent-text)">${dueCount} due cards ${mArrow()}</span>
          </button>
        </div>
      </section>
    </div>
  `;

  // Mount WebGL hero shader & animate entrance
  const shaderHost = stageEl.querySelector('#homeShaderBg');
  const shaderHandle = mountHeroShader(shaderHost, s.theme, 'gradient-mesh');
  animateHeroEntrance(stageEl.querySelector('.home-hero'));

  requestAnimationFrame(() => {
    const arc = stageEl.querySelector('#homeGaugeArc');
    if (arc) arc.style.strokeDashoffset = String(dashOffset.toFixed(2));
    animateNumber(stageEl.querySelector('#homeGaugePct'), readiness.overall, '%');
  });

  bindShaderPauseButton(stageEl.querySelector('#btnPauseHeroFx'));

  stageEl.querySelector('#btnHomeSmart')?.addEventListener('click', () => startSmartSession());
  stageEl.querySelector('#btnHomeResume')?.addEventListener('click', () => navigate(s.lastRoute || '#/grammar/lab'));
  stageEl.querySelector('#btnSpeakDrop')?.addEventListener('click', () => {
    speakGerman('Guten Tag! Nicht am Montag, sondern am Dienstag um neun Uhr.');
  });
  stageEl.querySelector('[data-drop-route]')?.addEventListener('click', (e) => {
    const rRoute = e.currentTarget.dataset.dropRoute;
    if (rRoute === '#smart') startSmartSession();
    else navigate(rRoute);
  });

  stageEl.querySelectorAll('[data-jump]').forEach((btn) => {
    btn.onclick = () => navigate(btn.dataset.jump);
  });

  return () => {
    shaderHandle?.destroy();
  };
}
