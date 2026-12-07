/* ==========================================================================
   Goethe A1 Studio v4 — Hash Router with Native View Transitions
   Routes: #/home, #/grammar/:sub, #/vocab/:sub, #/exam/:sub, #/review/:sub
   ========================================================================== */

const STUDIO_DEFAULTS = {
  home: 'overview',
  grammar: 'lab',
  vocab: 'modules',
  exam: 'hoeren',
  review: 'mistakes',
  live: 'roleplay',
};

const VALID_SUBS = {
  home: ['overview'],
  grammar: ['lab', 'v2', 'transformer', 'hunter', 'matrix'],
  vocab: ['modules', 'flashcards', 'articles', 'blitz', 'dictation', 'living'],
  exam: ['hoeren', 'lesen', 'schreiben', 'sprechen'],
  review: ['mistakes', 'srs', 'reference', 'settings'],
  live: ['roleplay', 'free', 'ask'],
};

let routeHandler = null;
let currentRoute = { studio: 'home', sub: 'overview', raw: '#/home' };
let activeVT = null;
let dispatchSeq = 0;

export function parseHash(rawHash = window.location.hash) {
  const cleaned = String(rawHash || '').replace(/^#\/?/, '').trim().toLowerCase();
  if (!cleaned) return { studio: 'home', sub: 'overview', raw: '#/home' };

  const [rawStudio, rawSub] = cleaned.split('/');
  const studio = STUDIO_DEFAULTS[rawStudio] ? rawStudio : 'home';
  const subList = VALID_SUBS[studio];
  const sub = rawSub && subList.includes(rawSub) ? rawSub : STUDIO_DEFAULTS[studio];
  const canonical = studio === 'home' ? '#/home' : `#/${studio}/${sub}`;
  return { studio, sub, raw: canonical };
}

export function getRoute() {
  return currentRoute;
}

export function navigate(hash, { replace = false } = {}) {
  const parsed = parseHash(hash);
  if (parsed.raw === currentRoute.raw && parsed.studio === currentRoute.studio && parsed.sub === currentRoute.sub) {
    return;
  }
  if (replace) {
    history.replaceState(null, '', parsed.raw);
    dispatchRoute(parsed);
  } else {
    window.location.hash = parsed.raw;
  }
}

async function dispatchRoute(parsed) {
  const prevStudio = currentRoute.studio;
  currentRoute = parsed;
  if (!routeHandler) return;

  const myDispatch = ++dispatchSeq;

  // Release any in-flight View Transition immediately so the compositor never freezes newer routes
  if (activeVT) {
    try { activeVT.skipTransition(); } catch (e) {}
    activeVT = null;
  }

  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canVT = typeof document.startViewTransition === 'function' && !reduced && prevStudio !== parsed.studio;

  if (canVT) {
    let callbackRan = false;
    try {
      const vt = document.startViewTransition(() => {
        callbackRan = true;
        return routeHandler(parsed, prevStudio);
      });
      activeVT = vt;
      if (vt.ready) vt.ready.catch(() => {});
      if (vt.updateCallbackDone) vt.updateCallbackDone.catch(() => {});
      if (vt.finished) await vt.finished.catch(() => {});
      if (activeVT === vt) activeVT = null;
    } catch (e) {
      if (myDispatch === dispatchSeq && !callbackRan) {
        await routeHandler(parsed, prevStudio);
      }
    }
  } else {
    await routeHandler(parsed, prevStudio);
  }
}

export function initRouter(onRoute) {
  routeHandler = onRoute;
  const onHash = () => dispatchRoute(parseHash(window.location.hash));
  window.addEventListener('hashchange', onHash);
  const initial = parseHash(window.location.hash);
  if (!window.location.hash) {
    history.replaceState(null, '', '#/home');
  }
  currentRoute = initial;
  return dispatchRoute(initial);
}
