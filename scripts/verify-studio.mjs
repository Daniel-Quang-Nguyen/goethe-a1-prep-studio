#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';

const root = process.cwd();
const shotsDir = path.join(root, 'shots');
const profileDir = path.join(root, '.taste-skill', 'chrome-verify');
fs.mkdirSync(shotsDir, { recursive: true });
fs.mkdirSync(profileDir, { recursive: true });

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  const local = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe') : null;
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    local,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ];
  const found = candidates.find((p) => p && fs.existsSync(p));
  if (!found) throw new Error('Chrome/Edge binary not found');
  return found;
}

const server = http.createServer((req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    let file = path.resolve(path.join(root, pathname.replace(/^\/+/, '')));
    if (file !== root && !file.startsWith(root + path.sep)) {
      res.writeHead(403);
      return res.end();
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      file = path.join(file, 'studio.html');
    }
    if (!fs.existsSync(file)) {
      res.writeHead(404);
      return res.end('Not found');
    }
    res.writeHead(200, {
      'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'cache-control': 'no-store',
    });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    res.writeHead(500);
    res.end(String(e));
  }
});

const port = await new Promise((resolve) => {
  server.listen(0, '127.0.0.1', () => resolve(server.address().port));
});
const baseUrl = `http://127.0.0.1:${port}/studio.html`;

const portFile = path.join(profileDir, 'DevToolsActivePort');
try { fs.rmSync(portFile); } catch {}

const chrome = spawn(
  findChrome(),
  [
    '--headless=new',
    `--user-data-dir=${profileDir}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars',
    '--mute-audio',
    '--disable-gpu',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--window-size=1440,900',
    'about:blank',
  ],
  { stdio: 'ignore', windowsHide: true }
);

const killChrome = () => {
  try {
    execFileSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    try { chrome.kill(); } catch {}
  }
  server.close();
};

const guard = setTimeout(() => {
  console.error('verify-studio: timed out');
  killChrome();
  process.exit(2);
}, 150000);

try {
  let cdpPort = null;
  for (let i = 0; i < 120 && !cdpPort; i++) {
    await sleep(100);
    try { cdpPort = parseInt(fs.readFileSync(portFile, 'utf8'), 10) || null; } catch {}
  }
  if (!cdpPort) throw new Error('Chrome DevTools port did not appear');

  const ver = await (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).json();
  const ws = new WebSocket(ver.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', rej, { once: true });
  });

  let seq = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    } else {
      events.forEach((fn) => fn(msg));
    }
  });

  const send = (method, params = {}, sessionId) =>
    new Promise((res) => {
      const id = ++seq;
      pending.set(id, res);
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });

  const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
  const cdp = async (m, p = {}) => {
    const r = await send(m, p, sessionId);
    if (r.error) throw new Error(`${m}: ${r.error.message}`);
    return r.result;
  };
  const ev = async (expr) => {
    const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    }
    return r.result?.value;
  };
  const shot = async (filename) => {
    const { data } = await cdp('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shotsDir, filename), Buffer.from(data, 'base64'));
  };

  const consoleErrors = [];
  const pageErrors = [];
  const badResponses = [];

  events.push((m) => {
    if (m.method === 'Runtime.exceptionThrown') {
      pageErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      consoleErrors.push(m.params.args.map((a) => a.value || a.description || '').join(' '));
    } else if (m.method === 'Network.responseReceived') {
      const { status, url } = m.params.response;
      if (status >= 400 && !url.includes('fonts.')) {
        badResponses.push(`${status} ${url}`);
      }
    }
  });

  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  await cdp('Page.navigate', { url: baseUrl });
  await sleep(1600);

  // 1. Verify Home hero & WebGL context budget
  const homeCheck = await ev(`(() => {
    const c = document.querySelector('#homeShaderBg canvas');
    const hero = document.querySelector('.home-hero');
    const r = c ? c.getBoundingClientRect() : null;
    const hr = hero ? hero.getBoundingClientRect() : null;
    const fxId = document.querySelector('#homeShaderBg')?.getAttribute('data-fx-active');
    return { hasCanvas: !!c, w: r?.width || 0, h: r?.height || 0, heroH: hr?.height || 0, fxId, glCount: window.__tpGl || 0 };
  })()`);
  console.log('Home hero:', homeCheck);
  if (!homeCheck.hasCanvas || homeCheck.w < 400 || homeCheck.fxId !== 'gradient-mesh' || homeCheck.glCount > 1) {
    throw new Error('Home shader check failed: ' + JSON.stringify(homeCheck));
  }
  await shot('studio-1440-light.png');

  // Pause toggle & resume
  await ev(`document.querySelector('#btnPauseHeroFx').click()`);
  const pauseLbl = await ev(`document.querySelector('#btnPauseHeroFx').getAttribute('aria-label')`);
  if (!/Play/i.test(pauseLbl)) throw new Error('Shader pause button did not toggle label');
  await ev(`document.querySelector('#btnPauseHeroFx').click()`);

  // Command palette check
  await ev(`document.querySelector('#btnRailCmd').click()`);
  await sleep(300);
  await ev(`(() => {
    const inp = document.querySelector('#cmdSearchInput');
    inp.value = 'Apfel';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await sleep(350);
  const cmdHits = await ev(`document.querySelectorAll('#cmdList .cmd-item').length`);
  if (cmdHits < 1) throw new Error('Command palette search failed');
  await ev(`document.querySelector('[data-cmd-backdrop]').click()`);

  // 2. Grammar Studio — fluted-glass hero, V2 syntax flow, seamless subtabs, spatial diagram, case morph
  await ev(`location.hash = '#/grammar/lab'`);
  await sleep(1100);
  const gramHero = await ev(`(() => {
    const host = document.querySelector('#gramShaderBg');
    const c = host?.querySelector('canvas');
    const hr = document.querySelector('.studio-hero')?.getBoundingClientRect();
    window.__gramCanvasRef = c;
    return { hasCanvas: !!c, fxId: host?.getAttribute('data-fx-active'), heroH: hr?.height || 0, glCount: window.__tpGl || 0 };
  })()`);
  console.log('Grammar hero:', gramHero);
  if (!gramHero.hasCanvas || gramHero.fxId !== 'fluted-glass' || gramHero.heroH < 340 || gramHero.glCount > 1) {
    throw new Error('Grammar hero check failed: ' + JSON.stringify(gramHero));
  }

  // Test interactive V2 Syntax Flow preset switching in Grammar Hero
  await ev(`document.querySelector('[data-v2-preset="1"]').click()`);
  await sleep(150);
  const v2HeroVerb = await ev(`document.querySelector('.v2-node--verb .v2-node__word')?.textContent?.trim()`);
  if (v2HeroVerb !== 'möchte') throw new Error(`Grammar hero V2 preset failed, got: ${v2HeroVerb}`);

  // Answer Grammar Lab Q1 & verify side-docked feedback
  await ev(`document.querySelector('[data-opt="0"]').click()`);
  await sleep(200);
  const hasDock = await ev(`!!document.querySelector('.exercise-stage.has-feedback .feedback-dock')`);
  if (!hasDock) throw new Error('Grammar Lab side-docked feedback missing');

  // Switch subtabs seamlessly without destroying the WebGL canvas
  await ev(`location.hash = '#/grammar/v2'`);
  await sleep(300);
  const sameCanvasV2 = await ev(`document.querySelector('#gramShaderBg canvas') === window.__gramCanvasRef`);
  if (!sameCanvasV2) throw new Error('Grammar WebGL canvas remounted unnecessarily on subtab switch!');
  await ev(`document.querySelector('[data-add-word]').click()`);
  await sleep(200);
  const slotTiles = await ev(`document.querySelectorAll('.v2-slot-zone .word-tile').length`);
  if (slotTiles !== 1) throw new Error('V2 Satzklammer tile failed to add');

  // Case Explorer morph check
  await ev(`location.hash = '#/grammar/transformer'`);
  await sleep(250);
  await ev(`document.querySelector('[data-case="dativ"]').click()`);
  await sleep(150);
  const caseCell = await ev(`document.querySelector('.case-cell-active')?.textContent?.trim()`);
  if (caseCell !== 'dem') throw new Error(`Case Explorer morph failed, expected dem, got: ${caseCell}`);

  // Preposition Matrix interactive Wo? vs Wohin? spatial diagram
  await ev(`location.hash = '#/grammar/matrix'`);
  await sleep(300);
  await ev(`document.querySelector('[data-sp-mode="wohin"]').click()`);
  await sleep(250);
  const wohinCheck = await ev(`({
    hasClass: document.querySelector('#spatialDiagram')?.classList.contains('is-wohin'),
    txt: document.querySelector('#gramContent')?.textContent || ''
  })`);
  if (!wohinCheck.hasClass || !wohinCheck.txt.includes('auf den Tisch')) {
    throw new Error('Wo/Wohin spatial diagram failed to switch to Wohin Akkusativ');
  }
  await shot('studio-grammar-1440.png');

  // Dark mode live theme update on Grammar Studio (in-place without remounting) + Spatial pill contrast
  await ev(`document.querySelector('#btnRailTheme').click()`);
  await sleep(500);
  const gramDarkCheck = await ev(`(() => {
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const sameCanvas = document.querySelector('#gramShaderBg canvas') === window.__gramCanvasRef;
    const rect = document.querySelector('#spatialDiagram .spatial-obj rect');
    const txt = document.querySelector('#spatialDiagram .spatial-obj text');
    const p = s => (String(s || '').match(/\\d+/g) || [0,0,0]).map(Number);
    const toLin = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const lum = ([r,g,b]) => 0.2126*toLin(r) + 0.7152*toLin(g) + 0.0722*toLin(b);
    let pillCr = 0;
    if (rect && txt) {
      const l1 = lum(p(getComputedStyle(rect).fill)), l2 = lum(p(getComputedStyle(txt).fill));
      pillCr = +((Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05)).toFixed(2);
    }
    return { isDark, sameCanvas, pillCr };
  })()`);
  if (!gramDarkCheck.isDark || !gramDarkCheck.sameCanvas || gramDarkCheck.pillCr < 4.5) {
    throw new Error('Grammar Dark theme check failed: ' + JSON.stringify(gramDarkCheck));
  }
  await shot('studio-grammar-dark-1440.png');
  await ev(`document.querySelector('#btnRailTheme').click()`);
  await sleep(400);

  // 3. Vocab Studio — painterly-landscape hero, Audio/Gender visualizer, 250 Sayings swipe+flip, 60s Blitz ring, Dictation wave
  await ev(`location.hash = '#/vocab/flashcards'`);
  await sleep(1100);
  const vocabHero = await ev(`(() => {
    const host = document.querySelector('#vocabShaderBg');
    const c = host?.querySelector('canvas');
    const hr = document.querySelector('.studio-hero')?.getBoundingClientRect();
    window.__vocabCanvasRef = c;
    return { hasCanvas: !!c, fxId: host?.getAttribute('data-fx-active'), heroH: hr?.height || 0, glCount: window.__tpGl || 0 };
  })()`);
  console.log('Vocab hero:', vocabHero);
  if (!vocabHero.hasCanvas || vocabHero.fxId !== 'painterly-landscape' || vocabHero.heroH < 340 || vocabHero.glCount > 1) {
    throw new Error('Vocab hero check failed: ' + JSON.stringify(vocabHero));
  }

  // Test Hero Audio & Gender Visualizer interaction
  await ev(`document.querySelector('[data-hero-gender="die"]').click()`);
  await sleep(150);
  const dieVisText = await ev(`document.querySelector('#vocabHeroVisual')?.textContent || ''`);
  if (!dieVisText.includes('Fahrkarte')) throw new Error('Vocab hero gender switcher did not update to die Fahrkarte');
  await ev(`document.querySelector('#btnVocabHeroSpeak').click()`);
  await sleep(120);
  const eqActive = await ev(`document.querySelector('#vocabHeroEq')?.classList.contains('is-active')`);
  if (!eqActive) throw new Error('Vocab hero equalizer did not activate on speak');

  // 250 Sayings flip + directional swipe next (preserving rotateY(180deg) while flipped)
  const beforePhrase = await ev(`document.querySelector('#fcMainCard .fc-phrase')?.textContent?.trim()`);
  await ev(`document.querySelector('#fcMainCard').click()`);
  await sleep(250);
  const flipped = await ev(`document.querySelector('#fcMainCard').classList.contains('is-flipped')`);
  if (!flipped) throw new Error('Flashcard flip failed');
  await shot('studio-vocab-fc-1440.png');
  const swipeAnimName = await ev(`(() => {
    const card = document.querySelector('#fcMainCard');
    document.querySelector('#btnFcNext').click();
    return getComputedStyle(card).animationName;
  })()`);
  if (swipeAnimName !== 'fcSwipeLeftFlipped') throw new Error(`Flipped swipe animation mismatch: ${swipeAnimName}`);
  await sleep(350);
  const afterPhrase = await ev(`document.querySelector('#fcMainCard .fc-phrase')?.textContent?.trim()`);
  if (!afterPhrase || afterPhrase === beforePhrase) throw new Error('Flashcard swipe-next did not advance card');

  // 60s Blitz Circular SVG Countdown Ring
  await ev(`location.hash = '#/vocab/blitz'`);
  await sleep(300);
  await ev(`document.querySelector('#btnStartBlitz').click()`);
  await sleep(1300);
  const blitzState = await ev(`(() => {
    const sec = document.querySelector('#blitzRingSec')?.textContent?.trim();
    const arc = document.querySelector('#blitzRingArc');
    const off = arc ? parseFloat(arc.style.strokeDashoffset || arc.getAttribute('stroke-dashoffset') || '0') : 0;
    return { sec, off, sameCanvas: document.querySelector('#vocabShaderBg canvas') === window.__vocabCanvasRef };
  })()`);
  console.log('Blitz ring:', blitzState);
  if (!blitzState.sameCanvas || !blitzState.sec || blitzState.sec === '60s' || blitzState.off <= 0) {
    throw new Error('60s Blitz circular SVG ring failed to tick: ' + JSON.stringify(blitzState));
  }
  await shot('studio-vocab-blitz-1440.png');
  await ev(`document.querySelector('#btnStopBlitz').click()`);

  // Dark mode check on Vocab painterly-landscape
  await ev(`document.querySelector('#btnRailTheme').click()`);
  await sleep(450);
  await shot('studio-vocab-dark-1440.png');
  await ev(`document.querySelector('#btnRailTheme').click()`);
  await sleep(350);

  // Dictation Live Audio Waveform + TTS source isolation + Umlaut dock
  await ev(`location.hash = '#/vocab/dictation'`);
  await sleep(300);
  await ev(`document.querySelector('[data-say-rate="1.0"]').click()`);
  await sleep(120);
  const dictWaveActive = await ev(`document.querySelector('#dictWaveDeck')?.classList.contains('is-playing')`);
  if (!dictWaveActive) throw new Error('Dictation waveform deck did not animate on Play');
  await ev(`document.querySelector('#btnVocabHeroSpeak').click()`);
  await sleep(100);
  const dictIsolated = await ev(`!document.querySelector('#dictWaveDeck')?.classList.contains('is-playing') && document.querySelector('#vocabHeroEq')?.classList.contains('is-active')`);
  if (!dictIsolated) throw new Error('Vocab Hero Speak falsely animated Dictation waveform deck');
  await ev(`document.querySelector('#audioPill [data-audio-stop]')?.click()`);
  await ev(`document.querySelector('#dictInput').focus()`);
  await sleep(200);
  const dockVis = await ev(`document.querySelector('#umlautDock').classList.contains('is-visible')`);
  if (!dockVis) throw new Error('Umlaut dock did not auto-reveal on German input focus');
  await ev(`document.querySelector('#umlautDock [data-umlaut="ä"]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))`);
  const dictVal = await ev(`document.querySelector('#dictInput').value`);
  if (!dictVal.includes('ä')) throw new Error('Umlaut dock failed to insert character');

  // 4. Exam Hub — grain-gradient hero, 4-skill animated telemetry rings, Hören waveform cards
  await ev(`location.hash = '#/exam/hoeren'`);
  await sleep(1100);
  const examHero = await ev(`(() => {
    const host = document.querySelector('#examShaderBg');
    const c = host?.querySelector('canvas');
    const hr = document.querySelector('.studio-hero')?.getBoundingClientRect();
    const rings = document.querySelectorAll('[data-ring-arc]').length;
    window.__examCanvasRef = c;
    return { hasCanvas: !!c, fxId: host?.getAttribute('data-fx-active'), heroH: hr?.height || 0, rings, glCount: window.__tpGl || 0 };
  })()`);
  console.log('Exam hero:', examHero);
  if (!examHero.hasCanvas || examHero.fxId !== 'grain-gradient' || examHero.heroH < 340 || examHero.rings !== 4 || examHero.glCount > 1) {
    throw new Error('Exam hero check failed: ' + JSON.stringify(examHero));
  }
  await ev(`(() => { window.__hBtn = document.querySelector('[data-hoeren-play]'); window.__hBtn.click(); })()`);
  await sleep(180);
  const hoerenCheck = await ev(`({
    waveOn: !!document.querySelector('[data-hoeren-wave].is-playing'),
    sameBtn: document.body.contains(window.__hBtn)
  })`);
  if (!hoerenCheck.waveOn || !hoerenCheck.sameBtn) throw new Error('Hören audio waveform check failed: ' + JSON.stringify(hoerenCheck));
  await shot('studio-exam-1440.png');
  await ev(`document.querySelector('#audioPill [data-audio-stop]')?.click()`);
  await sleep(100);
  const hoerenCleared = await ev(`document.querySelectorAll('[data-hoeren-wave].is-playing').length === 0`);
  if (!hoerenCleared) throw new Error('Hören waveform deck did not reset on #audioPill Stop');
  await ev(`document.querySelector('#btnRailTheme').click()`);
  await sleep(450);
  await shot('studio-exam-dark-1440.png');
  await ev(`document.querySelector('#btnRailTheme').click()`);
  await sleep(350);
  await ev(`document.querySelector('[data-ring-tab="schreiben"]').click()`);
  await sleep(300);
  const examSubCheck = await ev(`location.hash === '#/exam/schreiben' && document.querySelector('#examShaderBg canvas') === window.__examCanvasRef`);
  if (!examSubCheck) throw new Error('Exam telemetry ring click failed or remounted shader');

  // 5. Review Studio — silk-folds hero, live 6-box Leitner memory flow, SRS pulsing pipeline, Reference TOC
  await ev(`location.hash = '#/review/mistakes'`);
  await sleep(1100);
  const revHero = await ev(`(() => {
    const host = document.querySelector('#reviewShaderBg');
    const c = host?.querySelector('canvas');
    const hr = document.querySelector('.studio-hero')?.getBoundingClientRect();
    const cols = document.querySelectorAll('.leitner-col').length;
    window.__revCanvasRef = c;
    return { hasCanvas: !!c, fxId: host?.getAttribute('data-fx-active'), heroH: hr?.height || 0, cols, glCount: window.__tpGl || 0 };
  })()`);
  console.log('Review hero:', revHero);
  if (!revHero.hasCanvas || revHero.fxId !== 'silk-folds' || revHero.heroH < 340 || revHero.cols !== 6 || revHero.glCount > 1) {
    throw new Error('Review hero check failed: ' + JSON.stringify(revHero));
  }
  await ev(`document.querySelector('#btnSeedTraps')?.click()`);
  await sleep(250);
  await ev(`location.hash = '#/review/srs'`);
  await sleep(300);
  const srsCheck = await ev(`({
    nodes: document.querySelectorAll('.srs-pipeline .srs-node').length,
    sameCanvas: document.querySelector('#reviewShaderBg canvas') === window.__revCanvasRef,
    box0Text: document.querySelector('[data-srs-box="0"]')?.textContent || ''
  })`);
  console.log('SRS pipeline:', srsCheck);
  if (srsCheck.nodes !== 6 || !srsCheck.sameCanvas) {
    throw new Error('Review SRS pipeline check failed: ' + JSON.stringify(srsCheck));
  }
  await ev(`document.querySelector('[data-srs-box="0"]').click()`);
  await sleep(200);
  await shot('studio-review-srs-1440.png');

  // Dark mode screenshot on Review Studio (silk-folds dark mode check)
  await ev(`document.querySelector('#btnRailTheme').click()`);
  await sleep(500);
  await shot('studio-review-dark-1440.png');
  await ev(`document.querySelector('#btnRailTheme').click()`);
  await sleep(400);

  // Reference Library TOC check
  await ev(`location.hash = '#/review/reference'`);
  await sleep(450);
  const tocCount = await ev(`document.querySelectorAll('#refToc .ref-toc-link').length`);
  if (tocCount < 5) throw new Error('Reference TOC did not populate');
  await shot('studio-review-ref-1440.png');

  // 6. Sweep all 20 routes + WebGL context leak check + live DOM raw emoji check
  const routes = [
    '#/home',
    '#/grammar/lab', '#/grammar/v2', '#/grammar/transformer', '#/grammar/hunter', '#/grammar/matrix',
    '#/vocab/modules', '#/vocab/flashcards', '#/vocab/articles', '#/vocab/blitz', '#/vocab/dictation', '#/vocab/living',
    '#/exam/hoeren', '#/exam/lesen', '#/exam/schreiben', '#/exam/sprechen',
    '#/review/mistakes', '#/review/srs', '#/review/reference', '#/review/settings',
  ];
  for (const r of routes) {
    await ev(`location.hash = ${JSON.stringify(r)}`);
    await sleep(220);
    const check = await ev(`(() => {
      const txt = document.querySelector('#studioStage')?.innerText || '';
      const em = txt.match(/\\p{Extended_Pictographic}/gu) || [];
      return {
        len: txt.trim().length,
        gl: window.__tpGl || 0,
        canvases: document.querySelectorAll('canvas.fx-canvas').length,
        emojis: [...new Set(em)]
      };
    })()`);
    if (check.len < 30) throw new Error(`Route ${r} rendered empty content`);
    if (check.gl > 1 || check.canvases > 1) {
      throw new Error(`WebGL context leak on ${r}: gl=${check.gl}, canvases=${check.canvases}`);
    }
    if (check.emojis.length > 0) {
      throw new Error(`Raw pictographic emoji in live DOM on ${r}: ${check.emojis.join(' ')}`);
    }
  }

  // 7. Responsive overflow sweep across 1440, 1024, 768, 390, 320
  const viewports = [
    [1440, 900, false],
    [1024, 768, false],
    [768, 1024, false],
    [390, 844, true],
    [320, 568, true],
  ];
  const sampleRoutes = [
    '#/home',
    '#/grammar/matrix',
    '#/vocab/blitz',
    '#/vocab/flashcards',
    '#/exam/hoeren',
    '#/review/srs',
    '#/review/reference',
  ];
  const overflows = [];

  for (const [w, h, mobile] of viewports) {
    await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
    for (const r of sampleRoutes) {
      await ev(`location.hash = ${JSON.stringify(r)}`);
      await sleep(260);
      const ov = await ev(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
      if (ov.sw > ov.iw + 1) overflows.push(`${w}x${h} ${r}: scrollWidth=${ov.sw} > innerWidth=${ov.iw}`);
      if (w === 390 && r === '#/grammar/matrix') {
        await sleep(750);
        await shot('studio-grammar-390.png');
      }
    }
  }

  // 8. Reduced-motion fallback check
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await ev(`location.hash = '#/exam/hoeren'`);
  await sleep(450);
  const reducedCheck = await ev(`(() => {
    const fxHost = document.querySelector('#examShaderBg');
    const title = document.querySelector('#examHeroTitle');
    const opacity = title ? parseFloat(getComputedStyle(title).opacity) : 0;
    return { fallback: fxHost?.dataset?.fxFallback || '', opacity };
  })()`);
  console.log('Reduced motion check:', reducedCheck);
  if (reducedCheck.opacity < 0.9) throw new Error('Hero title stuck hidden under prefers-reduced-motion');

  console.log('Console errors:', consoleErrors.length, consoleErrors);
  console.log('Page errors:', pageErrors.length, pageErrors);
  console.log('Bad responses:', badResponses.length, badResponses);
  console.log('Overflows:', overflows.length, overflows);

  if (consoleErrors.length || pageErrors.length || badResponses.length || overflows.length) {
    throw new Error('Verification checks failed — see logs above.');
  }
  console.log('ALL STUDIO VERIFICATION CHECKS PASSED!');
} finally {
  clearTimeout(guard);
  killChrome();
}
