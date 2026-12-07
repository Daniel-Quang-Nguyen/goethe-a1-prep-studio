/* ==========================================================================
   Goethe A1 Studio v4 — Studio 05: Live Chatting
   Real-time bidirectional voice & text German A1 conversation powered by
   Gemini 4 Live / Gemini 3.8 Live Extended Thinking over a single WebSocket.
   Supports Roleplay Scenarios + Free Talk Tutor, Hands-Free VAD + Push-to-Talk,
   Coach Mode toggle, Hide/Show Transcript, Starter Chips, Session Feedback,
   Transcript Export, and XP / Daily Goal telemetry.
   ========================================================================== */

import { getState, addScore } from '../core/state.js';
import { navigate } from '../core/router.js';
import { mountHeroShader, bindShaderPauseButton, isShaderPaused } from '../core/shader.js';
import { initTabIndicator, animateHeroEntrance, animatePaneIn } from '../core/motion.js';
import {
  GeminiLiveChatSession,
  CHAT_MODELS,
  LIVE_SCENARIOS,
  CEFR_LEVELS,
  getCefrLevel,
  translateGermanToEnglish,
  askGermanCoach,
} from '../core/gemini-live-chat.js';
import { LIVE_VOICES, getLiveConfig } from '../core/gemini-live-tts.js';
import { speakGerman, stopSpeaking } from '../core/tts.js';
import { playSfx } from '../core/soundscape.js';
import { toast } from '../core/toast.js';
import { icon, esc } from '../core/icons.js';

const SUBTABS = [
  { id: 'roleplay', label: 'Roleplay Scenarios (4)' },
  { id: 'free', label: 'Free Talk Tutor' },
];

const EQ_BARS = [
  22, 40, 62, 48, 78, 92, 66, 36, 72, 96, 80, 52, 86, 68, 44, 76,
  90, 58, 38, 74, 94, 64, 46, 82, 70, 42, 68, 88, 54, 34, 62, 40,
];

let local = {
  scenarioId: 'cafe',
  level: 'A1',
  model: null,
  voice: null,
  micMode: 'handsfree', // 'handsfree' | 'ptt'
  micMuted: false,
  hideTranscript: false,
  messages: [], // { role: 'user' | 'ai' | 'system', text, time }
  askMessages: [], // { role: 'user' | 'coach', text, time }
  askBusy: false,
  userInterim: '',
  aiInterim: '',
  turnsCompleted: 0,
  xpEarned: 0,
  status: 'idle',
  statusDetail: '',
};

function nowTime() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function getScenarioById(id) {
  return LIVE_SCENARIOS.find((s) => s.id === id) || LIVE_SCENARIOS[0];
}

/**
 * XSS-safe lightweight Markdown renderer for Coach responses:
 * supports **bold**, *italic*, `code`, bullet lists (* / -), numbered lists, and paragraphs.
 */
function renderSafeMarkdown(raw) {
  const inlineFmt = (str) =>
    esc(str)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

  const lines = String(raw || '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let listType = null; // 'ul' | 'ol' | null
  let para = [];

  const flushPara = () => {
    if (!para.length) return;
    out.push(`<p>${para.map(inlineFmt).join('<br>')}</p>`);
    para = [];
  };
  const closeList = () => {
    if (!listType) return;
    out.push(`</${listType}>`);
    listType = null;
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushPara();
      closeList();
      continue;
    }
    const ulMatch = trimmed.match(/^[-*•]\s+(.+)$/);
    if (ulMatch) {
      flushPara();
      if (listType !== 'ul') {
        closeList();
        out.push('<ul>');
        listType = 'ul';
      }
      out.push(`<li>${inlineFmt(ulMatch[1])}</li>`);
      continue;
    }
    const olMatch = trimmed.match(/^\d+[.)]\s+(.+)$/);
    if (olMatch) {
      flushPara();
      if (listType !== 'ol') {
        closeList();
        out.push('<ol>');
        listType = 'ol';
      }
      out.push(`<li>${inlineFmt(olMatch[1])}</li>`);
      continue;
    }
    closeList();
    para.push(trimmed);
  }
  flushPara();
  closeList();
  return out.join('');
}

export async function renderLive(stageEl, initialSub = 'roleplay', { isStale } = {}) {
  if (isStale?.()) return null;

  let activeSub = initialSub === 'free' ? 'free' : 'roleplay';
  if (activeSub === 'free') {
    local.scenarioId = 'free_tutor';
  } else if (local.scenarioId === 'free_tutor') {
    local.scenarioId = 'cafe';
  }

  const cfg = getLiveConfig();
  if (!local.model) local.model = CHAT_MODELS[0].id;
  if (!local.voice) local.voice = getScenarioById(local.scenarioId).voice || cfg.voice || 'Aoede';

  const initState = getState();
  let cleanupTabInd = null;
  let session = null;

  stageEl.innerHTML = `
    <div class="stack-lg">
      <section class="studio-hero" aria-labelledby="liveHeroTitle">
        <div id="liveShaderBg" class="studio-hero__fx" aria-hidden="true"></div>

        <div class="studio-hero__content">
          <span class="pill-badge pill-badge--accent" data-hero-stagger>
            ${icon('mic', 13)} Studio 05 · Real-Time Voice
          </span>
          <h1 id="liveHeroTitle" class="studio-hero__title" data-hero-title>
            Live Chatting.
          </h1>
          <p class="studio-hero__lead" data-hero-stagger>
            Speak German in real time with Gemini 4 Live or 3.8 Extended Thinking — roleplay cafés, train stations, doctor visits, and Goethe A1 Sprechen Teil 1–3 on one low-latency WebSocket.
          </p>
          <div class="studio-hero__actions" data-hero-stagger>
            <button type="button" id="btnHeroLiveToggle" class="btn btn--primary">
              ${icon('mic', 15)}
              <span id="heroLiveBtnLabel">Start Live Session</span>
            </button>
          </div>
          <div id="liveHeroFact" class="studio-hero__fact" data-hero-stagger>
            Single WebSocket · 16kHz mic in · 24kHz German voice out · Live dual transcript
          </div>
        </div>

        <div class="studio-hero__visual" data-hero-stagger>
          <div class="hero-visual-card stack-sm" aria-label="Live Voice Telemetry">
            <div class="row-between">
              <span class="eyebrow">Live Session Status</span>
              <span id="liveStatusPill" class="pill-badge">Idle · Ready</span>
            </div>

            <div id="liveHeroWave" class="wave-deck wave-deck--compact">
              <div class="row-between">
                <span id="liveActivePartner" class="font-mono" style="font-size:11.5px">${esc(getScenarioById(local.scenarioId).partner)} · ${esc(local.voice)}</span>
                <span id="liveModelShort" class="font-mono text-muted" style="font-size:11px">${local.model.includes('extended-thinking') ? '3.8 Thinking' : local.model.includes('4-live') ? 'Gemini 4 Live' : '3.8 Live'}</span>
              </div>
              <div class="wave-deck__bars" aria-hidden="true">
                ${EQ_BARS.map((bh, idx) => `<span class="wave-deck__bar" style="--bh:${bh}%;--bd:${idx * 38}ms"></span>`).join('')}
              </div>
            </div>

            <div class="row-between font-mono text-muted" style="font-size:11.5px">
              <span>Mic Level</span>
              <span id="liveTurnsMeta">Turns: ${local.turnsCompleted} · +${local.xpEarned} XP</span>
            </div>
            <div style="height:6px;border-radius:999px;background:var(--surface-2, rgba(127,127,127,0.18));overflow:hidden">
              <div id="liveMicMeterFill" style="height:100%;width:0%;background:var(--accent);transition:width 60ms linear"></div>
            </div>
          </div>
        </div>

        <button type="button" id="btnPauseLiveFx" class="fx-pause-btn" aria-label="${isShaderPaused() ? 'Play background shader' : 'Pause background shader'}" title="Pause or resume background shader">
          ${icon(isShaderPaused() ? 'play' : 'pause', 13)}
        </button>
      </section>

      <div class="studio-subbar">
        <div class="tabs" role="tablist" aria-label="Live Chatting modes" id="liveTabList">
          ${SUBTABS.map(
            (t) => `<button type="button" class="tab" role="tab" aria-selected="${t.id === activeSub}" data-live-tab="${t.id}">${esc(t.label)}</button>`
          ).join('')}
        </div>
        <span class="studio-subbar__meta" id="liveSubHint">Pick a scenario, connect your mic, or type German anytime</span>
      </div>

      <div id="liveContent"></div>
    </div>
  `;

  const shaderHandle = mountHeroShader(stageEl.querySelector('#liveShaderBg'), initState.theme, 'gradient-mesh');
  bindShaderPauseButton(stageEl.querySelector('#btnPauseLiveFx'));
  animateHeroEntrance(stageEl.querySelector('.studio-hero'));
  cleanupTabInd = initTabIndicator(stageEl.querySelector('#liveTabList'));

  stageEl.querySelectorAll('[data-live-tab]').forEach((b) => {
    b.onclick = () => navigate(`#/live/${b.dataset.liveTab}`);
  });

  function syncHeroTelemetry() {
    const pill = stageEl.querySelector('#liveStatusPill');
    const wave = stageEl.querySelector('#liveHeroWave');
    const heroBtn = stageEl.querySelector('#btnHeroLiveToggle');
    const heroLbl = stageEl.querySelector('#heroLiveBtnLabel');
    const partnerEl = stageEl.querySelector('#liveActivePartner');
    const modelEl = stageEl.querySelector('#liveModelShort');
    const turnsEl = stageEl.querySelector('#liveTurnsMeta');

    const isConn = Boolean(session?.connected);
    const sc = getScenarioById(local.scenarioId);

    if (partnerEl) partnerEl.textContent = `${sc.partner} · ${local.level} · ${local.voice}`;
    if (modelEl) {
      modelEl.textContent = local.model.includes('extended-thinking')
        ? '3.8 Thinking'
        : local.model.includes('4-live')
        ? 'Gemini 4 Live'
        : '3.8 Live';
    }
    if (turnsEl) turnsEl.textContent = `Turns: ${local.turnsCompleted} · +${local.xpEarned} XP`;

    if (heroBtn) heroBtn.className = `btn ${isConn ? 'btn--accent' : 'btn--primary'}`;
    if (heroLbl) heroLbl.textContent = isConn ? 'End Live Session' : local.status === 'connecting' ? 'Connecting…' : 'Start Live Session';

    if (pill) {
      const map = {
        idle: ['Idle · Ready', 'pill-badge'],
        connecting: ['Connecting…', 'pill-badge pill-badge--warn'],
        ready: ['Live · Listening', 'pill-badge pill-badge--success'],
        thinking: ['Thinking…', 'pill-badge pill-badge--accent'],
        speaking: ['AI Speaking', 'pill-badge pill-badge--accent'],
        error: [`Error`, 'pill-badge pill-badge--warn'],
      };
      const [txt, cls] = map[local.status] || map.idle;
      pill.textContent = txt;
      pill.className = cls;
    }

    if (wave) {
      wave.classList.toggle('is-playing', local.status === 'speaking' || (isConn && !local.micMuted && local.micMode === 'handsfree'));
    }

    // Sync workbench console status & buttons if rendered
    const dot = stageEl.querySelector('#liveConsoleDot');
    if (dot) {
      dot.className = `live-status-dot ${
        local.status === 'ready' || local.status === 'speaking'
          ? 'is-live'
          : local.status === 'thinking' || local.status === 'connecting'
          ? 'is-thinking'
          : ''
      }`;
    }
    const consoleSub = stageEl.querySelector('#liveConsoleSub');
    if (consoleSub) {
      const stateWord =
        local.status === 'speaking'
          ? 'AI Speaking · Mic auto-muted'
          : local.status === 'thinking'
          ? 'Thinking…'
          : local.status === 'connecting'
          ? 'Connecting…'
          : isConn
          ? local.micMode === 'ptt'
            ? 'Connected · Hold Space to talk'
            : local.micMuted
            ? 'Connected · Mic muted'
            : 'Connected · Listening'
          : 'Ready to connect';
      consoleSub.textContent = `${sc.partner} · ${local.level} · ${local.voice} · ${stateWord}`;
    }

    const btnMain = stageEl.querySelector('#lvChatConnectBtn');
    if (btnMain) {
      btnMain.className = `btn btn--sm ${isConn ? 'btn--accent' : 'btn--primary'}`;
      btnMain.innerHTML = `${icon(isConn ? 'stop' : 'mic', 14)} ${isConn ? 'End' : local.status === 'connecting' ? 'Connecting…' : 'Start Live'}`;
    }
    const btnFeedback = stageEl.querySelector('#lvChatFeedbackBtn');
    if (btnFeedback) btnFeedback.disabled = !isConn;
    const btnMute = stageEl.querySelector('#lvChatMuteBtn');
    if (btnMute) {
      btnMute.disabled = !isConn;
      btnMute.innerHTML = `${icon(local.micMuted ? 'micOff' : 'mic', 14)} ${local.micMuted ? 'Unmute' : 'Mute'}`;
    }
    const btnPtt = stageEl.querySelector('#lvChatPttBtn');
    if (btnPtt) btnPtt.disabled = !isConn;
  }

  function renderTranscriptList() {
    const feed = stageEl.querySelector('#lvChatFeed');
    if (!feed) return;

    if (local.hideTranscript) {
      feed.innerHTML = `
        <div class="live-empty">
          <div class="live-empty__icon">${icon('headphones', 20)}</div>
          <div class="live-empty__title">Listening Challenge Active</div>
          <div class="live-empty__desc">Transcript is hidden so you can train pure ear comprehension. Toggle <strong>Show</strong> in the console bar to inspect ${local.messages.length} recorded turn(s).</div>
        </div>
      `;
      return;
    }

    const sc = getScenarioById(local.scenarioId);
    const items = [];

    if (!local.messages.length && !local.userInterim && !local.aiInterim) {
      items.push(`
        <div class="live-empty">
          <div class="live-empty__icon">${icon('mic', 20)}</div>
          <div class="live-empty__title">${esc(sc.title)}</div>
          <div class="live-empty__desc">${esc(sc.setting)}</div>
          <button type="button" id="lvEmptyStartBtn" class="btn btn--sm btn--primary" style="margin-top:4px">${icon('mic', 14)} Start Live with ${esc(sc.partner)}</button>
        </div>
      `);
    }

    for (let i = 0; i < local.messages.length; i++) {
      const m = local.messages[i];
      const isUser = m.role === 'user';
      const trOpen = Boolean(m.trOpen);
      const trLoading = Boolean(m.trLoading);
      const trText = m.translation || '';
      items.push(`
        <div class="live-msg ${isUser ? 'live-msg--user' : 'live-msg--ai'}">
          <div class="live-msg__meta">
            <span>${isUser ? 'You' : esc(sc.partner)} · ${esc(m.time)}</span>
          </div>
          <div class="live-bubble ${isUser ? 'live-bubble--user' : 'live-bubble--ai'}">
            <div>${esc(m.text)}</div>
            <div class="live-tr">
              <button type="button" class="live-tr__toggle" data-live-tr-toggle="${i}" aria-expanded="${trOpen}">
                ${icon('chevronRight', 11)}
                <span>${trOpen ? 'Hide English' : 'English translation'}</span>
              </button>
              ${
                trOpen
                  ? `<div class="live-tr__body">
                      <span class="live-tr__badge">EN</span>
                      <span>${trLoading ? 'Translating…' : esc(trText || 'Translation unavailable.')}</span>
                    </div>`
                  : ''
              }
            </div>
          </div>
          <div class="live-msg__actions">
            ${!isUser ? `<button type="button" class="live-tool-btn" data-live-replay="${i}">${icon('volume', 12)} Replay</button>` : ''}
            <button type="button" class="live-tool-btn" data-live-ask-msg="${i}">${icon('sparkles', 12)} Ask Coach</button>
          </div>
        </div>
      `);
    }

    if (local.userInterim) {
      items.push(`
        <div class="live-msg live-msg--user">
          <div class="live-msg__meta">You (speaking…)</div>
          <div class="live-bubble live-bubble--user live-bubble--interim">${esc(local.userInterim)}</div>
        </div>
      `);
    }

    if (local.aiInterim) {
      items.push(`
        <div class="live-msg live-msg--ai">
          <div class="live-msg__meta">${esc(sc.partner)} (speaking…)</div>
          <div class="live-bubble live-bubble--ai live-bubble--interim">${esc(local.aiInterim)}</div>
        </div>
      `);
    }

    feed.innerHTML = items.join('');
    feed.scrollTop = feed.scrollHeight;

    const emptyStart = feed.querySelector('#lvEmptyStartBtn');
    if (emptyStart) emptyStart.onclick = () => startLiveSession();

    feed.querySelectorAll('[data-live-replay]').forEach((btn) => {
      btn.onclick = () => {
        const msg = local.messages[Number(btn.dataset.liveReplay)];
        if (msg?.text) speakGerman(msg.text, null, 'live-replay', { mode: 'read', voice: local.voice });
      };
    });

    feed.querySelectorAll('[data-live-ask-msg]').forEach((btn) => {
      btn.onclick = () => {
        const msg = local.messages[Number(btn.dataset.liveAskMsg)];
        if (!msg) return;
        const prompt =
          msg.role === 'user'
            ? `Check my German sentence and explain any improvements: "${msg.text}"`
            : `Explain the meaning, grammar, and key words in this line: "${msg.text}"`;
        submitCoachQuestion(prompt);
      };
    });

    const askCtxEl = stageEl.querySelector('#lvAskCtxSub');
    if (askCtxEl) {
      askCtxEl.textContent = `Synced with German chat · ${local.messages.length} turn(s) · CEFR ${local.level}`;
    }

    feed.querySelectorAll('[data-live-tr-toggle]').forEach((btn) => {
      btn.onclick = async () => {
        const idx = Number(btn.dataset.liveTrToggle);
        const msg = local.messages[idx];
        if (!msg) return;
        msg.trOpen = !msg.trOpen;
        if (msg.trOpen && !msg.translation && !msg.trLoading) {
          msg.trLoading = true;
          renderTranscriptList();
          try {
            msg.translation = await translateGermanToEnglish(msg.text);
          } catch (err) {
            msg.translation = `Could not translate (${err?.message || 'network error'}).`;
          } finally {
            msg.trLoading = false;
            renderTranscriptList();
          }
          return;
        }
        renderTranscriptList();
      };
    });
  }

  async function startLiveSession() {
    if (session?.connected) {
      session.disconnect();
      session = null;
      local.status = 'idle';
      local.userInterim = '';
      local.aiInterim = '';
      syncHeroTelemetry();
      renderTranscriptList();
      toast('Live session ended.');
      return;
    }

    stopSpeaking();
    const sc = getScenarioById(local.scenarioId);

    session = new GeminiLiveChatSession({
      onStatus: (st, detail) => {
        local.status = st;
        local.statusDetail = detail || '';
        syncHeroTelemetry();
      },
      onMicLevel: (lvl) => {
        const fill = stageEl.querySelector('#liveMicMeterFill');
        if (fill) fill.style.width = `${Math.round(lvl * 100)}%`;
      },
      onUserInterim: (txt) => {
        local.userInterim = txt;
        renderTranscriptList();
      },
      onAiInterim: (txt) => {
        local.aiInterim = txt;
        renderTranscriptList();
      },
      onUserMessage: (txt) => {
        local.userInterim = '';
        local.messages.push({ role: 'user', text: txt, time: nowTime() });
        local.turnsCompleted++;
        local.xpEarned += 5;
        addScore(5, true);
        syncHeroTelemetry();
        renderTranscriptList();
      },
      onAiMessage: (txt) => {
        local.aiInterim = '';
        const msg = { role: 'ai', text: txt, time: nowTime(), translation: '', trOpen: false, trLoading: false };
        local.messages.push(msg);
        renderTranscriptList();
        // Silently prefetch English translation in the background so expanding is instant (0ms)
        translateGermanToEnglish(txt)
          .then((en) => {
            msg.translation = en;
            if (msg.trOpen) renderTranscriptList();
          })
          .catch(() => {});
      },
      onClose: () => {
        local.status = 'idle';
        local.userInterim = '';
        local.aiInterim = '';
        syncHeroTelemetry();
        renderTranscriptList();
      },
    });

    try {
      await session.connect({
        scenario: sc,
        model: local.model,
        voice: local.voice,
        coachMode: false,
        level: local.level,
        micMode: local.micMode,
        autoGreet: true,
      });
      session.setMuted(local.micMuted);

      try {
        await session.startMic();
        toast(
          local.micMode === 'ptt'
            ? `Connected to ${sc.partner}! Hold Space or Push-to-Talk to speak.`
            : `Connected to ${sc.partner}! Mic is live — speak German anytime.`
        );
      } catch (micErr) {
        toast('Connected in text-only mode (microphone permission unavailable).');
      }
      playSfx('tick');
    } catch (err) {
      session = null;
      local.status = 'error';
      syncHeroTelemetry();
      toast(`Could not start Live session: ${err?.message || err}`);
    }
  }

  function formatTranscriptText() {
    const sc = getScenarioById(local.scenarioId);
    const header = `Goethe Studio — Live Chatting Transcript\nScenario: ${sc.title} (${sc.partner})\nLevel: CEFR ${local.level}\nModel: ${local.model}\n\n`;
    const body = local.messages
      .map((m) => `[${m.time}] ${m.role === 'user' ? 'You' : sc.partner}: ${m.text}`)
      .join('\n');
    return header + body;
  }

  function renderAskFeed() {
    const feed = stageEl.querySelector('#lvAskFeed');
    const inp = stageEl.querySelector('#lvAskInput');
    const sendBtn = stageEl.querySelector('#lvAskSendBtn');
    const ctxSub = stageEl.querySelector('#lvAskCtxSub');

    if (ctxSub) {
      ctxSub.textContent = `Synced with German chat · ${local.messages.length} turn(s) · CEFR ${local.level}`;
    }
    if (inp) inp.disabled = local.askBusy;
    if (sendBtn) {
      sendBtn.disabled = local.askBusy;
      sendBtn.innerHTML = `${icon('send', 14)} ${local.askBusy ? 'Thinking…' : 'Ask'}`;
    }
    if (!feed) return;

    if (!local.askMessages.length && !local.askBusy) {
      feed.innerHTML = `
        <div class="live-empty">
          <div class="live-empty__icon">${icon('sparkles', 20)}</div>
          <div class="live-empty__title">Ask Coach Side-by-Side</div>
          <div class="live-empty__desc">Keep talking in German on the left — ask here in English about any word, grammar case, or click <strong>Ask Coach</strong> under any German bubble.</div>
        </div>
      `;
      return;
    }

    const html = local.askMessages.map((m) => {
      const isUser = m.role === 'user';
      return `
        <div class="live-msg ${isUser ? 'live-msg--user' : 'live-msg--ai'}">
          <div class="live-msg__meta"><span>${isUser ? 'You' : 'German Coach'} · ${esc(m.time)}</span></div>
          <div class="live-bubble ${isUser ? 'live-bubble--user' : 'live-bubble--ai live-md'}">${isUser ? esc(m.text) : renderSafeMarkdown(m.text)}</div>
        </div>
      `;
    });

    if (local.askBusy) {
      html.push(`
        <div class="live-msg live-msg--ai">
          <div class="live-msg__meta">German Coach · thinking…</div>
          <div class="live-bubble live-bubble--ai live-bubble--interim">Reading your German chat and preparing a clear explanation…</div>
        </div>
      `);
    }

    feed.innerHTML = html.join('');
    feed.scrollTop = feed.scrollHeight;
  }

  async function submitCoachQuestion(qText) {
    const q = String(qText || '').trim();
    if (!q || local.askBusy) return;
    const activeScenario = getScenarioById(local.scenarioId);
    local.askMessages.push({ role: 'user', text: q, time: nowTime() });
    local.askBusy = true;
    renderAskFeed();

    try {
      const reply = await askGermanCoach({
        question: q,
        askHistory: local.askMessages.slice(0, -1),
        germanChatMessages: local.messages,
        level: local.level,
        scenario: activeScenario,
      });
      local.askMessages.push({ role: 'coach', text: reply, time: nowTime() });
    } catch (err) {
      local.askMessages.push({
        role: 'coach',
        text: `Could not reach German Coach (${err?.message || 'network error'}).`,
        time: nowTime(),
      });
    } finally {
      local.askBusy = false;
      renderAskFeed();
    }
  }

  function paintContent(withAnim = false) {
    const content = stageEl.querySelector('#liveContent');
    if (!content) return;

    const visibleScenarios =
      activeSub === 'free'
        ? LIVE_SCENARIOS.filter((s) => s.group === 'free')
        : LIVE_SCENARIOS.filter((s) => s.group === 'roleplay');

    const activeScenario = getScenarioById(local.scenarioId);
    const activeLevel = getCefrLevel(local.level);
    const levelIdx = Math.max(0, CEFR_LEVELS.findIndex((l) => l.id === activeLevel.id));
    const levelPct = Math.round((levelIdx / (CEFR_LEVELS.length - 1)) * 100);
    const isConn = Boolean(session?.connected);

    const quickQuestions = [
      'Explain the last reply',
      'Check my last sentence',
      'Key vocab from chat',
      'Grammar rule used',
    ];

    content.innerHTML = `
      <div class="live-studio-stack">
        <!-- Compact Scenario Strip -->
        ${
          visibleScenarios.length > 1
            ? `
          <div class="live-scenario-strip">
            ${visibleScenarios
              .map(
                (sc) => `
              <button type="button" class="live-scenario-card ${sc.id === local.scenarioId ? 'is-active' : ''}" data-pick-scenario="${sc.id}">
                <div class="row-between">
                  <span class="pill-badge ${sc.id === local.scenarioId ? 'pill-badge--accent' : ''}" style="font-size:10px">${esc(sc.badge)}</span>
                  <span class="font-mono text-muted" style="font-size:10px">${esc(sc.voice)}</span>
                </div>
                <div class="live-scenario-card__title">${esc(sc.title)}</div>
                <div class="live-scenario-card__desc">${esc(sc.setting)}</div>
              </button>
            `
              )
              .join('')}
          </div>
        `
            : ''
        }

        <!-- Compact Audio & CEFR Level Rig Bar -->
        <div class="live-rig-bar">
          <div class="live-level-box">
            <div class="live-setting-head">
              <label for="lvChatLevel" class="live-setting-label">${icon('sliders', 13)} Level</label>
              <span class="pill-badge pill-badge--accent" style="font-size:10px">${esc(activeLevel.id)} · ${esc(activeLevel.name)}</span>
            </div>
            <input
              id="lvChatLevel"
              type="range"
              min="0"
              max="${CEFR_LEVELS.length - 1}"
              step="1"
              value="${levelIdx}"
              class="live-level-slider"
              style="--pct:${levelPct}%"
              aria-label="German CEFR difficulty level from A1 to C2"
            />
            <div class="live-level-ticks" role="group" aria-label="Select CEFR level">
              ${CEFR_LEVELS.map(
                (lvl) => `<button type="button" class="live-level-tick ${lvl.id === activeLevel.id ? 'is-active' : ''}" data-live-level="${lvl.id}">${lvl.id}</button>`
              ).join('')}
            </div>
          </div>

          <div class="live-setting-cell">
            <div class="live-setting-head">
              <label for="lvChatModel" class="live-setting-label">${icon('zap', 13)} Model</label>
            </div>
            <select id="lvChatModel" class="field-select">
              ${CHAT_MODELS.map(
                (m) => `<option value="${esc(m.id)}" ${local.model === m.id ? 'selected' : ''}>${esc(m.label)}</option>`
              ).join('')}
            </select>
          </div>

          <div class="live-setting-cell">
            <div class="live-setting-head">
              <label for="lvChatVoice" class="live-setting-label">${icon('volume', 13)} Voice</label>
            </div>
            <select id="lvChatVoice" class="field-select">
              ${LIVE_VOICES.map(
                (v) => `<option value="${esc(v.id)}" ${local.voice === v.id ? 'selected' : ''}>${esc(v.label)}</option>`
              ).join('')}
            </select>
          </div>

          <div class="live-setting-cell">
            <div class="live-setting-head">
              <span class="live-setting-label">${icon('mic', 13)} Mic</span>
            </div>
            <div class="live-seg" role="group" aria-label="Microphone control mode">
              <button type="button" class="live-seg__btn ${local.micMode === 'handsfree' ? 'is-active' : ''}" data-live-mic-mode="handsfree" aria-pressed="${local.micMode === 'handsfree'}">Auto</button>
              <button type="button" class="live-seg__btn ${local.micMode === 'ptt' ? 'is-active' : ''}" data-live-mic-mode="ptt" aria-pressed="${local.micMode === 'ptt'}">PTT</button>
            </div>
          </div>
        </div>

        <!-- Side-by-Side Split Consoles: German Live Chat (Left) + Ask Coach (Right) -->
        <div class="live-split">
          <!-- LEFT: German Live Chat Console -->
          <section class="live-console" aria-label="German live conversation console">
            <header class="live-console__bar">
              <div class="live-console__identity">
                <span id="liveConsoleDot" class="live-status-dot ${isConn ? 'is-live' : ''}" aria-hidden="true"></span>
                <div style="min-width:0">
                  <div class="live-console__title">${esc(activeScenario.title)}</div>
                  <div id="liveConsoleSub" class="live-console__sub">${esc(activeScenario.partner)} · ${esc(local.level)} · ${esc(local.voice)} · ${isConn ? 'Connected' : 'Ready'}</div>
                </div>
              </div>

              <div class="live-console__tools">
                <button type="button" id="lvChatFeedbackBtn" class="live-tool-btn" ${isConn ? '' : 'disabled'} title="Ask the active Live session for a ${esc(activeLevel.id)} speaking review">${icon('sparkles', 12)} Review</button>
                <button type="button" id="lvChatHideTrBtn" class="live-tool-btn ${local.hideTranscript ? 'is-active' : ''}" title="Hide or show transcript">${local.hideTranscript ? 'Show' : 'Hide'}</button>
                <button type="button" id="lvChatCopyBtn" class="live-tool-btn" title="Copy transcript">Copy</button>
                <button type="button" id="lvChatExportBtn" class="live-tool-btn" title="Save .txt">${icon('download', 12)}</button>
                <button type="button" id="lvChatClearBtn" class="live-tool-btn" aria-label="Clear German transcript" title="Clear">${icon('trash', 12)}</button>
              </div>
            </header>

            <div id="lvChatFeed" class="live-chat-feed"></div>

            <div class="live-starters">
              <span class="eyebrow" style="font-size:10px">German Starters</span>
              <div class="strip-scroll">
                ${activeScenario.starters
                  .map(
                    (st) => `<button type="button" class="chip-btn" data-live-starter="${esc(st)}" style="min-height:30px;font-size:12px">${esc(st)}</button>`
                  )
                  .join('')}
              </div>
            </div>

            <form id="lvChatForm" class="live-composer">
              <button type="button" id="lvChatConnectBtn" class="btn btn--sm ${isConn ? 'btn--accent' : 'btn--primary'}">
                ${icon(isConn ? 'stop' : 'mic', 14)} ${isConn ? 'End' : 'Start'}
              </button>
              ${
                local.micMode === 'ptt'
                  ? `<button type="button" id="lvChatPttBtn" class="btn btn--sm btn--secondary" ${isConn ? '' : 'disabled'}>${icon('mic', 14)} Hold</button>`
                  : `<button type="button" id="lvChatMuteBtn" class="btn btn--sm btn--secondary" ${isConn ? '' : 'disabled'}>${icon(local.micMuted ? 'micOff' : 'mic', 14)} ${local.micMuted ? 'Unmute' : 'Mute'}</button>`
              }
              <input id="lvChatInput" type="text" class="field-input live-composer__input" placeholder="Speak or type German…" autocomplete="off" />
              <button type="submit" class="btn btn--sm btn--primary" aria-label="Send German message">${icon('send', 14)}</button>
            </form>
          </section>

          <!-- RIGHT: Ask Coach About German Chat Console -->
          <section class="live-console" aria-label="Ask Coach about your German chat">
            <header class="live-console__bar">
              <div class="live-console__identity">
                <span class="live-status-dot is-live" aria-hidden="true"></span>
                <div style="min-width:0">
                  <div class="live-console__title">Ask Coach</div>
                  <div id="lvAskCtxSub" class="live-console__sub">Synced with German chat · ${local.messages.length} turn(s) · CEFR ${esc(activeLevel.id)}</div>
                </div>
              </div>

              <div class="live-console__tools">
                <button type="button" id="lvAskClearBtn" class="live-tool-btn" aria-label="Clear Coach Q&A" title="Clear Coach Q&A">${icon('trash', 12)} Clear</button>
              </div>
            </header>

            <div id="lvAskFeed" class="live-chat-feed"></div>

            <div class="live-starters">
              <span class="eyebrow" style="font-size:10px">Quick Coach Questions</span>
              <div class="strip-scroll">
                ${quickQuestions
                  .map(
                    (q) => `<button type="button" class="chip-btn" data-ask-quick="${esc(q)}" style="min-height:30px;font-size:12px">${esc(q)}</button>`
                  )
                  .join('')}
              </div>
            </div>

            <form id="lvAskForm" class="live-composer">
              <input id="lvAskInput" type="text" class="field-input live-composer__input" placeholder="Ask in English about any phrase or grammar…" autocomplete="off" ${local.askBusy ? 'disabled' : ''} />
              <button type="submit" id="lvAskSendBtn" class="btn btn--sm btn--primary" ${local.askBusy ? 'disabled' : ''}>${icon('send', 14)} Ask</button>
            </form>
          </section>
        </div>
      </div>
    `;

    // Bind scenario cards
    content.querySelectorAll('[data-pick-scenario]').forEach((btn) => {
      btn.onclick = () => {
        const nextId = btn.dataset.pickScenario;
        if (nextId === local.scenarioId) return;
        const wasConn = Boolean(session?.connected);
        if (wasConn) {
          session.disconnect();
          session = null;
        }
        local.scenarioId = nextId;
        local.voice = getScenarioById(nextId).voice;
        local.messages = [];
        local.userInterim = '';
        local.aiInterim = '';
        syncHeroTelemetry();
        paintContent(false);
        if (wasConn) toast('Switched scenario — click Start Live Session to begin.');
      };
    });

    // Session controls
    content.querySelector('#lvChatConnectBtn').onclick = () => startLiveSession();

    const muteBtn = content.querySelector('#lvChatMuteBtn');
    if (muteBtn) {
      muteBtn.onclick = () => {
        local.micMuted = !local.micMuted;
        session?.setMuted(local.micMuted);
        syncHeroTelemetry();
      };
    }

    const pttBtn = content.querySelector('#lvChatPttBtn');
    if (pttBtn) {
      const down = (e) => {
        e.preventDefault();
        if (!session?.connected) return;
        pttBtn.className = 'btn btn--sm btn--accent';
        pttBtn.innerHTML = `${icon('mic', 14)} Speaking… (Release to Send)`;
        session.beginPushToTalk();
      };
      const up = () => {
        if (!session?.connected) return;
        pttBtn.className = 'btn btn--sm btn--secondary';
        pttBtn.innerHTML = `${icon('mic', 14)} Hold to Speak (Space)`;
        session.endPushToTalk();
      };
      pttBtn.onpointerdown = down;
      pttBtn.onpointerup = up;
      pttBtn.onpointerleave = up;
      pttBtn.onpointercancel = up;
    }

    content.querySelector('#lvChatFeedbackBtn').onclick = () => {
      if (!session?.connected) return;
      session.requestSessionFeedback(local.level);
      toast(`Asking your Live partner for a quick CEFR ${local.level} review…`);
    };

    content.querySelector('#lvChatHideTrBtn').onclick = () => {
      local.hideTranscript = !local.hideTranscript;
      paintContent(false);
    };

    content.querySelector('#lvChatCopyBtn').onclick = async () => {
      if (!local.messages.length) return toast('No transcript to copy yet.');
      try {
        await navigator.clipboard.writeText(formatTranscriptText());
        toast('Transcript copied to clipboard.');
      } catch (e) {
        toast('Could not access clipboard.');
      }
    };

    content.querySelector('#lvChatExportBtn').onclick = () => {
      if (!local.messages.length) return toast('No transcript to save yet.');
      const blob = new Blob([formatTranscriptText()], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `goethe-a1-live-${local.scenarioId}-${Date.now()}.txt`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('Transcript saved.');
    };

    content.querySelector('#lvChatClearBtn').onclick = () => {
      local.messages = [];
      local.userInterim = '';
      local.aiInterim = '';
      renderTranscriptList();
      toast('Transcript cleared.');
    };

    // CEFR Level slider & clickable ticks (A1 -> C2)
    const setLevel = (nextId) => {
      if (nextId === local.level) return;
      local.level = nextId;
      syncHeroTelemetry();
      paintContent(false);
      if (session?.connected) {
        toast(`Level set to ${nextId} — reconnect session to apply new difficulty.`);
      }
    };
    const levelSlider = content.querySelector('#lvChatLevel');
    if (levelSlider) {
      levelSlider.oninput = (e) => {
        const picked = CEFR_LEVELS[Number(e.target.value)];
        if (picked) setLevel(picked.id);
      };
    }
    content.querySelectorAll('[data-live-level]').forEach((btn) => {
      btn.onclick = () => setLevel(btn.dataset.liveLevel);
    });

    // Dropdowns & segmented controls
    content.querySelector('#lvChatModel').onchange = (e) => {
      local.model = e.target.value;
      syncHeroTelemetry();
      paintContent(false);
      if (session?.connected) toast('Model updated — reconnect session to apply.');
    };
    content.querySelector('#lvChatVoice').onchange = (e) => {
      local.voice = e.target.value;
      syncHeroTelemetry();
      if (session?.connected) toast('Voice updated — reconnect session to apply.');
    };
    content.querySelectorAll('[data-live-mic-mode]').forEach((btn) => {
      btn.onclick = () => {
        const nextMode = btn.dataset.liveMicMode;
        if (nextMode === local.micMode) return;
        local.micMode = nextMode;
        session?.setMicMode(local.micMode);
        paintContent(false);
      };
    });

    // Starter phrase chips
    content.querySelectorAll('[data-live-starter]').forEach((btn) => {
      btn.onclick = () => {
        const phrase = btn.dataset.liveStarter;
        if (session?.connected) {
          session.sendTextPrompt(phrase);
        } else {
          const inp = content.querySelector('#lvChatInput');
          if (inp) {
            inp.value = phrase;
            inp.focus();
          }
          speakGerman(phrase, null, 'live-starter', { mode: 'read' });
        }
      };
    });

    // Text input submit
    content.querySelector('#lvChatForm').onsubmit = (e) => {
      e.preventDefault();
      const inp = content.querySelector('#lvChatInput');
      const txt = (inp?.value || '').trim();
      if (!txt) return;
      if (!session?.connected) {
        toast('Start a Live Session first to send your message.');
        return;
      }
      session.sendTextPrompt(txt);
      inp.value = '';
    };

    // Ask Coach panel bindings (right side-by-side console)
    content.querySelector('#lvAskClearBtn').onclick = () => {
      local.askMessages = [];
      renderAskFeed();
      toast('Coach Q&A cleared.');
    };
    content.querySelectorAll('[data-ask-quick]').forEach((btn) => {
      btn.onclick = () => submitCoachQuestion(btn.dataset.askQuick);
    });
    content.querySelector('#lvAskForm').onsubmit = (e) => {
      e.preventDefault();
      const inp = content.querySelector('#lvAskInput');
      const val = (inp?.value || '').trim();
      if (!val) return;
      inp.value = '';
      submitCoachQuestion(val);
    };

    renderTranscriptList();
    renderAskFeed();
    syncHeroTelemetry();
    if (withAnim) animatePaneIn(content);
  }

  // Hero action bindings
  stageEl.querySelector('#btnHeroLiveToggle').onclick = () => startLiveSession();

  // Spacebar Push-to-Talk shortcut when not typing in an input
  const onKeyDown = (e) => {
    if (e.code !== 'Space' || e.repeat) return;
    if (local.micMode !== 'ptt' || !session?.connected) return;
    const inField = e.target && e.target.matches && e.target.matches('input,textarea,select,[contenteditable="true"]');
    if (inField) return;
    e.preventDefault();
    session.beginPushToTalk();
    const pttBtn = stageEl.querySelector('#lvChatPttBtn');
    if (pttBtn) {
      pttBtn.className = 'btn btn--sm btn--accent';
      pttBtn.innerHTML = `${icon('mic', 14)} Speaking… (Release to Send)`;
    }
  };
  const onKeyUp = (e) => {
    if (e.code !== 'Space') return;
    if (local.micMode !== 'ptt' || !session?.connected) return;
    const inField = e.target && e.target.matches && e.target.matches('input,textarea,select,[contenteditable="true"]');
    if (inField) return;
    e.preventDefault();
    session.endPushToTalk();
    const pttBtn = stageEl.querySelector('#lvChatPttBtn');
    if (pttBtn) {
      pttBtn.className = 'btn btn--sm btn--secondary';
      pttBtn.innerHTML = `${icon('mic', 14)} Hold to Speak (Space)`;
    }
  };
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  paintContent(false);

  return {
    updateSub(nextSub) {
      activeSub = nextSub === 'free' ? 'free' : 'roleplay';
      if (activeSub === 'free') {
        local.scenarioId = 'free_tutor';
        local.voice = getScenarioById(local.scenarioId).voice;
      } else if (local.scenarioId === 'free_tutor') {
        local.scenarioId = 'cafe';
        local.voice = getScenarioById(local.scenarioId).voice;
      }

      stageEl.querySelectorAll('[data-live-tab]').forEach((b) => {
        b.setAttribute('aria-selected', String(b.dataset.liveTab === activeSub));
      });
      cleanupTabInd?.();
      cleanupTabInd = initTabIndicator(stageEl.querySelector('#liveTabList'));
      paintContent(true);
    },
    unmount() {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      if (session) {
        session.disconnect();
        session = null;
      }
      local.status = 'idle';
      cleanupTabInd?.();
      shaderHandle?.destroy?.();
    },
  };
}
