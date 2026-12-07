/* ==========================================================================
   Goethe A1 Studio v4 — Toasts, Accessible Modal Manager & ARIA Live
   ========================================================================== */

import { icon, esc } from './icons.js';

let activeCleanup = null;
let lastFocusEl = null;

export function announce(msg) {
  const live = document.getElementById('ariaLive');
  if (live) live.textContent = msg;
}

export function toast(message, { actionLabel = null, onAction = null, duration = 3400 } = {}) {
  const root = document.getElementById('toastRoot');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast-item';
  el.innerHTML = `<span>${esc(message)}</span>`;

  if (actionLabel && typeof onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn--sm btn--accent';
    btn.textContent = actionLabel;
    btn.onclick = () => {
      onAction();
      el.remove();
    };
    el.appendChild(btn);
  }

  root.appendChild(el);
  announce(message);

  setTimeout(() => {
    if (el.parentNode) el.remove();
  }, duration);
}

export function closeModal() {
  const root = document.getElementById('modalRoot');
  if (root) root.innerHTML = '';
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  if (lastFocusEl && typeof lastFocusEl.focus === 'function') {
    try { lastFocusEl.focus(); } catch (e) {}
    lastFocusEl = null;
  }
}

export function openModal({ title, subtitle = '', bodyHtml = '', maxWidth = '720px', onMount = null }) {
  closeModal();
  lastFocusEl = document.activeElement;
  const root = document.getElementById('modalRoot');
  if (!root) return null;

  root.innerHTML = `
    <div class="overlay-backdrop" data-modal-backdrop>
      <div class="modal-panel" role="dialog" aria-modal="true" aria-labelledby="modalTitle" style="max-width:${maxWidth}">
        <div class="row-between" style="padding-bottom:14px;border-bottom:1px solid var(--line);margin-bottom:16px">
          <div>
            <h2 id="modalTitle" class="font-display" style="font-size:20px;font-weight:600">${esc(title)}</h2>
            ${subtitle ? `<p class="text-muted" style="font-size:13px;margin-top:2px">${esc(subtitle)}</p>` : ''}
          </div>
          <button type="button" class="btn btn--sm btn--ghost" data-modal-close aria-label="Close dialog">
            ${icon('x', 16)}
          </button>
        </div>
        <div id="modalBody">${bodyHtml}</div>
      </div>
    </div>
  `;

  const backdrop = root.querySelector('[data-modal-backdrop]');
  const closeBtn = root.querySelector('[data-modal-close]');
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    }
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  closeBtn.addEventListener('click', closeModal);
  document.addEventListener('keydown', onKey);
  activeCleanup = () => document.removeEventListener('keydown', onKey);

  const body = root.querySelector('#modalBody');
  if (typeof onMount === 'function') onMount(body, closeModal);
  closeBtn.focus();
  return body;
}
