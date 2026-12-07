/* ==========================================================================
   Goethe A1 Studio v4 — Contextual Auto-Revealing German Umlaut Dock
   Reveals only when a [data-german-input] field receives focus.
   Inserts at selection caret without stealing focus.
   ========================================================================== */

const CHARS = ['ä', 'ö', 'ü', 'ß', 'Ä', 'Ö', 'Ü'];
let activeField = null;
let hideTimer = null;

function insertChar(ch) {
  if (!activeField || !document.body.contains(activeField)) return;
  const start = activeField.selectionStart ?? activeField.value.length;
  const end = activeField.selectionEnd ?? activeField.value.length;
  const val = activeField.value || '';
  activeField.value = val.slice(0, start) + ch + val.slice(end);
  const nextPos = start + ch.length;
  try {
    activeField.setSelectionRange(nextPos, nextPos);
  } catch (e) {}
  activeField.focus();
  activeField.dispatchEvent(new Event('input', { bubbles: true }));
}

export function initUmlautDock() {
  const dock = document.getElementById('umlautDock');
  if (!dock) return;

  dock.innerHTML = `
    <span class="umlaut-dock__label">DE</span>
    ${CHARS.map(
      (ch) => `<button type="button" class="umlaut-key" data-umlaut="${ch}" aria-label="Insert ${ch}">${ch}</button>`
    ).join('')}
  `;

  dock.addEventListener('mousedown', (e) => {
    const btn = e.target.closest('[data-umlaut]');
    if (!btn) return;
    e.preventDefault(); // Keep focus in German input field
    insertChar(btn.dataset.umlaut);
  });

  dock.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-umlaut]');
    if (!btn) return;
    if (document.activeElement !== activeField && activeField) {
      insertChar(btn.dataset.umlaut);
    }
  });

  document.addEventListener('focusin', (e) => {
    const target = e.target;
    if (target && target.matches && target.matches('[data-german-input]')) {
      clearTimeout(hideTimer);
      activeField = target;
      dock.classList.add('is-visible');
    }
  });

  document.addEventListener('focusout', (e) => {
    const target = e.target;
    if (target === activeField) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        if (!document.activeElement || !document.activeElement.matches?.('[data-german-input]')) {
          dock.classList.remove('is-visible');
          activeField = null;
        }
      }, 150);
    }
  });
}
