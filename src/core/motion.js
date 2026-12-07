/* ==========================================================================
   Goethe A1 Studio v4 — Choreographed Motion Helpers
   FLIP sliding tab pill, kinetic V2 word-tile FLIP transitions, hero entrance.
   ========================================================================== */

const prefersReduced = () =>
  typeof window !== 'undefined' &&
  window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Attaches tasteskill's transform-only sliding indicator (.m-tab-ind)
 * to any [role="tablist"].tabs element.
 */
export function initTabIndicator(tablistEl) {
  if (!tablistEl || !tablistEl.querySelector('[role="tab"]')) return;
  let ind = tablistEl.querySelector(':scope > .m-tab-ind');
  if (!ind) {
    ind = document.createElement('span');
    ind.className = 'm-tab-ind';
    ind.setAttribute('aria-hidden', 'true');
    tablistEl.prepend(ind);
    tablistEl.classList.add('m-has-ind');
  }

  let at = null;
  let instant = true;

  const applyPos = (b, sx = 1, sy = 1) => {
    ind.style.setProperty('--x', `${b.x}px`);
    ind.style.setProperty('--y', `${b.y}px`);
    ind.style.setProperty('--w', `${b.w}px`);
    ind.style.setProperty('--h', `${b.h}px`);
    ind.style.setProperty('--sx', String(sx));
    ind.style.setProperty('--sy', String(sy));
  };

  const place = (forceInstant = false) => {
    const sel = tablistEl.querySelector('[role="tab"][aria-selected="true"]');
    if (!sel) {
      ind.style.opacity = '0';
      return;
    }
    ind.style.opacity = '';
    const to = { x: sel.offsetLeft, y: sel.offsetTop, w: sel.offsetWidth, h: sel.offsetHeight };
    if (instant || forceInstant || prefersReduced() || !at || !to.w || !to.h) {
      ind.classList.add('is-jump');
      applyPos(to, 1, 1);
      ind.getBoundingClientRect();
      ind.classList.remove('is-jump');
    } else {
      ind.classList.add('is-jump');
      applyPos({ ...to, x: at.x, y: at.y }, at.w / to.w, at.h / to.h);
      ind.getBoundingClientRect();
      ind.classList.remove('is-jump');
      applyPos(to, 1, 1);
    }
    at = to;
    instant = false;
  };

  place(true);
  const mo = new MutationObserver(() => place(false));
  mo.observe(tablistEl, { subtree: true, attributes: true, attributeFilter: ['aria-selected'] });
  const ro = new ResizeObserver(() => place(true));
  ro.observe(tablistEl);

  return () => {
    mo.disconnect();
    ro.disconnect();
  };
}

/**
 * FLIP animator for keyed items across two containers (used in V2 Satzklammer).
 */
export function flipMove(rootEl, selector, mutateDom) {
  if (!rootEl || prefersReduced()) {
    mutateDom();
    return;
  }
  const firstRects = new Map();
  rootEl.querySelectorAll(selector).forEach((el) => {
    const key = el.dataset.flipKey;
    if (key) firstRects.set(key, el.getBoundingClientRect());
  });

  mutateDom();

  rootEl.querySelectorAll(selector).forEach((el) => {
    const key = el.dataset.flipKey;
    const prev = key && firstRects.get(key);
    if (!prev) return;
    const next = el.getBoundingClientRect();
    const dx = prev.left - next.left;
    const dy = prev.top - next.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
    el.animate(
      [
        { transform: `translate(${dx}px, ${dy}px)` },
        { transform: 'translate(0, 0)' },
      ],
      { duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)' }
    );
  });
}

/**
 * Word-mask hero entrance matching tasteskill motion.md (~0.9s once per mount).
 */
export function animateHeroEntrance(heroEl) {
  if (!heroEl || prefersReduced()) return;
  const title = heroEl.querySelector('[data-hero-title]');
  const rest = heroEl.querySelectorAll('[data-hero-stagger]');
  if (title) {
    title.animate(
      [
        { opacity: 0.08, transform: 'translateY(12px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 380, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'backwards' }
    );
  }
  rest.forEach((el, idx) => {
    el.animate(
      [
        { opacity: 0.08, transform: 'translateY(9px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      {
        duration: 300,
        delay: 45 + idx * 40,
        easing: 'cubic-bezier(.22, 1, .36, 1)',
        fill: 'backwards',
      }
    );
  });
}

export function animateNumber(el, target, suffix = '') {
  if (!el) return;
  if (prefersReduced()) {
    el.textContent = `${target}${suffix}`;
    return;
  }
  const start = performance.now();
  const dur = 820;
  const tick = (now) => {
    const p = Math.min(1, (now - start) / dur);
    const e = 1 - Math.pow(1 - p, 3);
    el.textContent = `${Math.round(target * e)}${suffix}`;
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/**
 * Crisp subtab content pane transition (opacity + subtle 8px rise).
 */
export function animatePaneIn(paneEl) {
  if (!paneEl || prefersReduced()) return;
  paneEl.animate(
    [
      { opacity: 0, transform: 'translateY(8px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ],
    { duration: 240, easing: 'cubic-bezier(.22, 1, .36, 1)', fill: 'both' }
  );
}

/**
 * Animates a circular SVG progress arc smoothly to pct (0..100).
 */
export function animateSvgArc(circleEl, radius, pct) {
  if (!circleEl) return;
  const circ = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const targetOffset = circ * (1 - clamped / 100);
  circleEl.setAttribute('stroke-dasharray', circ.toFixed(2));
  if (prefersReduced()) {
    circleEl.style.strokeDashoffset = targetOffset.toFixed(2);
    return;
  }
  requestAnimationFrame(() => {
    circleEl.style.strokeDashoffset = targetOffset.toFixed(2);
  });
}

/**
 * Restarts a transient CSS animation class cleanly via forced reflow.
 */
export function pulseElement(el, cls = 'is-pulsing') {
  if (!el || prefersReduced()) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}
