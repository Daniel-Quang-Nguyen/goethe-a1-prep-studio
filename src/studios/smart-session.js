/* ==========================================================================
   Goethe A1 Studio v4 — Smart 10-Min Mixed Study Session Modal
   2 Vocab items + 1 Due SRS card + 1 Satzbau puzzle + 1 Error Hunter + 1 Exam Q
   ========================================================================== */

import { loadMany } from '../core/data.js';
import { addScore, bumpDailyMetric, getDueSrsItems, recordMistake, updateSrs } from '../core/state.js';
import { speakGerman } from '../core/tts.js';
import { playSfx } from '../core/soundscape.js';
import { openModal, toast } from '../core/toast.js';
import { icon, esc } from '../core/icons.js';

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

export async function startSmartSession() {
  const { sections, puzzles, errorHunter, exam, articles } = await loadMany([
    'sections',
    'puzzles',
    'errorHunter',
    'exam',
    'articles',
  ]);

  const allVocab = sections.flatMap((s) => s.vocab || []);
  const v1 = pickRandom(allVocab);
  const v2 = pickRandom(allVocab);

  const due = getDueSrsItems();
  const srsItem = due.length
    ? {
        id: due[0].id,
        prompt: due[0].metadata?.label || due[0].id,
        answer: due[0].metadata?.answer || 'Reviewed item',
      }
    : (() => {
        const a = pickRandom(articles);
        return {
          id: a.id,
          prompt: `${a.meaning} (${a.noun})`,
          answer: `${a.gender} ${a.noun} · ${a.plural}`,
        };
      })();

  const puz = pickRandom(puzzles);
  const err = pickRandom(errorHunter);
  const exPool = [...(exam.hoeren || []), ...(exam.lesen || [])];
  const exQ = pickRandom(exPool);

  const steps = [
    { kind: 'vocab', title: 'Step 1/5 · Fresh Vocabulary', data: [v1, v2] },
    { kind: 'srs', title: 'Step 2/5 · Spaced Repetition', data: srsItem },
    { kind: 'puzzle', title: 'Step 3/5 · V2 Satzbau Builder', data: puz },
    { kind: 'hunter', title: 'Step 4/5 · Fehler finden', data: err },
    { kind: 'exam', title: 'Step 5/5 · Goethe Exam Check', data: exQ },
  ];

  let stepIdx = 0;
  let sessionXp = 0;
  let puzSelected = [];
  let stepResolved = false;

  openModal({
    title: 'Smart 10-Min Session',
    subtitle: 'High-yield mixed circuit across vocab, syntax, traps, and exam readiness',
    maxWidth: '660px',
    onMount(bodyEl, close) {
      const renderStep = () => {
        if (stepIdx >= steps.length) {
          addScore(15, true);
          bumpDailyMetric('smartDone', 1);
          playSfx('mastered');
          bodyEl.innerHTML = `
            <div class="stack-md" style="text-align:center;padding:12px 0">
              <div class="studio-icon-box" style="margin:0 auto;width:52px;height:52px;background:var(--accent-soft);color:var(--accent-text);border-color:var(--accent-border)">
                ${icon('trophy', 24)}
              </div>
              <h3 class="font-display" style="font-size:24px">Session Complete</h3>
              <p class="text-secondary">You cleared all 5 mixed Goethe A1 challenges and earned <strong>+${sessionXp + 15} XP</strong>.</p>
              <div>
                <button type="button" id="smartDoneBtn" class="btn btn--primary">Back to Studio</button>
              </div>
            </div>
          `;
          bodyEl.querySelector('#smartDoneBtn').onclick = close;
          return;
        }

        const st = steps[stepIdx];
        const dots = steps
          .map(
            (_, i) =>
              `<span style="flex:1;height:4px;border-radius:99px;background:${
                i < stepIdx ? 'var(--success)' : i === stepIdx ? 'var(--accent-text)' : 'var(--line)'
              }"></span>`
          )
          .join('');

        let inner = '';
        if (st.kind === 'vocab') {
          inner = `
            <div class="bento-2">
              ${st.data
                .map(
                  (v) => `
                <div class="card panel--compact stack-xs">
                  <div class="row-between">
                    <strong class="font-display" style="font-size:18px">${esc(v.de)}</strong>
                    <button type="button" class="btn btn--sm btn--ghost" data-say="${esc(v.de)}">${icon('volume', 14)}</button>
                  </div>
                  <div class="text-muted" style="font-size:14px">${esc(v.en)}</div>
                </div>
              `
                )
                .join('')}
            </div>
            <div class="row-between" style="justify-content:flex-end">
              <button type="button" id="smartNextBtn" class="btn btn--primary">Mark Reviewed & Continue</button>
            </div>
          `;
        } else if (st.kind === 'srs') {
          inner = `
            <div class="card panel stack-sm" style="background:var(--surface)">
              <span class="eyebrow">Active Recall</span>
              <div class="font-display" style="font-size:22px">${esc(st.data.prompt)}</div>
              <div id="smartSrsAns" class="font-mono" style="display:none;color:var(--accent-text);font-size:16px">${esc(st.data.answer)}</div>
            </div>
            <div class="row-wrap" style="justify-content:flex-end">
              <button type="button" id="smartRevealBtn" class="btn btn--secondary">Reveal Answer</button>
              <button type="button" id="smartAgainBtn" class="btn btn--ghost">Needs Practice</button>
              <button type="button" id="smartKnowBtn" class="btn btn--primary">Got It (+10 XP)</button>
            </div>
          `;
        } else if (st.kind === 'puzzle') {
          const remaining = [...st.data.scrambled];
          puzSelected.forEach((w) => {
            const idx = remaining.indexOf(w);
            if (idx >= 0) remaining.splice(idx, 1);
          });
          inner = `
            <div class="stack-sm">
              <div class="text-muted" style="font-size:13px">Translate to German V2 order: <strong style="color:var(--ink)">"${esc(st.data.english)}"</strong></div>
              <div class="v2-slot-zone">
                ${
                  puzSelected.length
                    ? puzSelected.map((w, i) => `<button type="button" class="word-tile" data-rm-puz="${i}">${esc(w)}</button>`).join('')
                    : '<span class="text-muted" style="font-size:13px">Click word tiles below in order…</span>'
                }
              </div>
              <div class="row-wrap">
                ${remaining.map((w) => `<button type="button" class="word-tile" data-add-puz="${esc(w)}">${esc(w)}</button>`).join('')}
              </div>
              <div id="smartStepFb"></div>
              <div class="row-between">
                <button type="button" id="smartClearPuz" class="btn btn--sm btn--ghost">Clear</button>
                <div class="row-wrap">
                  <button type="button" id="smartCheckPuz" class="btn btn--primary">Check Order</button>
                  <button type="button" id="smartSkipStep" class="btn btn--secondary">Skip</button>
                </div>
              </div>
            </div>
          `;
        } else if (st.kind === 'hunter') {
          inner = `
            <div class="stack-sm">
              <div class="text-muted" style="font-size:13px">${esc(st.data.category)} — Click the <strong>incorrect</strong> word:</div>
              <div class="row-wrap" style="padding:14px;border-radius:var(--r-md);background:var(--surface)">
                ${st.data.tokens.map((tok, i) => `<button type="button" class="hunter-token" data-hunt="${i}">${esc(tok)}</button>`).join('')}
              </div>
              <div id="smartStepFb"></div>
            </div>
          `;
        } else if (st.kind === 'exam') {
          inner = `
            <div class="stack-sm">
              ${st.data.passage ? `<div class="card panel--compact" style="background:var(--surface);font-size:13.5px;white-space:pre-line">${esc(st.data.passage)}</div>` : ''}
              ${st.data.audioScript ? `<button type="button" class="btn btn--secondary btn--sm" data-say="${esc(st.data.audioScript)}">${icon('volume', 14)} Play Audio Script</button>` : ''}
              <div class="font-display" style="font-size:19px">${esc(st.data.question)}</div>
              <div class="option-grid">
                ${st.data.options.map((opt, i) => `<button type="button" class="option-btn" data-ex-opt="${i}"><span class="option-key">${i + 1}</span><span>${esc(opt)}</span></button>`).join('')}
              </div>
              <div id="smartStepFb"></div>
            </div>
          `;
        }

        bodyEl.innerHTML = `
          <div class="stack-md">
            <div class="row-wrap">${dots}</div>
            <div class="row-between">
              <span class="eyebrow">${esc(st.title)}</span>
              <span class="font-mono" style="font-size:12px;color:var(--accent-text)">+${sessionXp} XP</span>
            </div>
            ${inner}
          </div>
        `;

        bodyEl.querySelectorAll('[data-say]').forEach((b) => {
          b.onclick = () => speakGerman(b.dataset.say);
        });

        bodyEl.querySelector('#smartNextBtn')?.addEventListener('click', () => {
          sessionXp += 5;
          addScore(5, true);
          playSfx('tick');
          stepIdx++;
          renderStep();
        });

        bodyEl.querySelector('#smartRevealBtn')?.addEventListener('click', () => {
          const ans = bodyEl.querySelector('#smartSrsAns');
          if (ans) ans.style.display = 'block';
          speakGerman(st.data.answer);
        });
        bodyEl.querySelector('#smartAgainBtn')?.addEventListener('click', () => {
          updateSrs(st.data.id, false);
          stepIdx++;
          renderStep();
        });
        bodyEl.querySelector('#smartKnowBtn')?.addEventListener('click', () => {
          updateSrs(st.data.id, true);
          sessionXp += 10;
          addScore(10, true);
          playSfx('correct');
          stepIdx++;
          renderStep();
        });

        bodyEl.querySelectorAll('[data-add-puz]').forEach((b) => {
          b.onclick = () => {
            puzSelected.push(b.dataset.addPuz);
            renderStep();
          };
        });
        bodyEl.querySelectorAll('[data-rm-puz]').forEach((b) => {
          b.onclick = () => {
            puzSelected.splice(Number(b.dataset.rmPuz), 1);
            renderStep();
          };
        });
        bodyEl.querySelector('#smartClearPuz')?.addEventListener('click', () => {
          puzSelected = [];
          renderStep();
        });
        bodyEl.querySelector('#smartSkipStep')?.addEventListener('click', () => {
          puzSelected = [];
          stepIdx++;
          renderStep();
        });
        bodyEl.querySelector('#smartCheckPuz')?.addEventListener('click', () => {
          const ok = puzSelected.join(' ') === st.data.correct.join(' ');
          const fb = bodyEl.querySelector('#smartStepFb');
          if (ok) {
            playSfx('correct');
            sessionXp += 15;
            addScore(15, true);
            speakGerman(st.data.correct.join(' '));
            fb.innerHTML = `<div class="rule-box"><strong>Correct:</strong> ${esc(st.data.correct.join(' '))}</div>`;
            setTimeout(() => {
              puzSelected = [];
              stepIdx++;
              renderStep();
            }, 900);
          } else {
            playSfx('wrong');
            fb.innerHTML = `<div class="tip-box">Expected order starts with <strong>${esc(st.data.correct[0])}</strong> · ${esc(st.data.rule)}</div>`;
          }
        });

        bodyEl.querySelectorAll('[data-hunt]').forEach((b) => {
          b.onclick = () => {
            if (stepResolved) return;
            const i = Number(b.dataset.hunt);
            const fb = bodyEl.querySelector('#smartStepFb');
            if (i === st.data.errorIndex) {
              stepResolved = true;
              b.classList.add('is-fixed');
              b.textContent = st.data.correction;
              playSfx('correct');
              sessionXp += 15;
              addScore(15, true);
              speakGerman(st.data.correctSentence);
              fb.innerHTML = `<div class="rule-box">${esc(st.data.rule)} <div style="margin-top:8px"><button type="button" id="smartContBtn" class="btn btn--sm btn--primary">Continue</button></div></div>`;
              fb.querySelector('#smartContBtn').onclick = () => {
                stepResolved = false;
                stepIdx++;
                renderStep();
              };
            } else {
              b.classList.add('is-miss');
              playSfx('wrong');
            }
          };
        });

        bodyEl.querySelectorAll('[data-ex-opt]').forEach((b) => {
          b.onclick = () => {
            const idx = Number(b.dataset.exOpt);
            const ok = idx === st.data.answer;
            b.classList.add(ok ? 'is-correct' : 'is-wrong');
            if (ok) {
              sessionXp += 15;
              addScore(15, true);
              playSfx('correct');
            } else {
              playSfx('wrong');
              recordMistake({
                id: st.data.id,
                type: 'exam',
                topic: 'Smart Session Exam',
                prompt: st.data.question,
                correct: st.data.options[st.data.answer],
                wrong: st.data.options[idx],
                rule: st.data.explanation,
              });
            }
            const fb = bodyEl.querySelector('#smartStepFb');
            fb.innerHTML = `<div class="rule-box">${esc(st.data.explanation)} <div style="margin-top:10px"><button type="button" id="smartFinishBtn" class="btn btn--sm btn--primary">Finish Session</button></div></div>`;
            fb.querySelector('#smartFinishBtn').onclick = () => {
              stepIdx++;
              renderStep();
            };
          };
        });
      };

      renderStep();
    },
  });
}
