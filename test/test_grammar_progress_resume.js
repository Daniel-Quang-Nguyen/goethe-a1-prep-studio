const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

console.log('===============================================================');
console.log('   GOETHE A1 GRAMMAR PROGRESSION & RESUME AUDIT SUITE          ');
console.log('===============================================================');

const indexPath = path.join(__dirname, '..', 'index.html');
const html = fs.readFileSync(indexPath, 'utf8');

const scriptMatch = html.match(/<script(?![^>]*src=)[^>]*>([\s\S]*?)<\/script>/i);
if (!scriptMatch) {
  console.error('FATAL: Could not locate single <script> tag.');
  process.exit(1);
}

// Persistent Storage simulator
const storage = {};

function createHarnessContext(persistedStorage = {}) {
  const mockWindow = {
    setTimeout: (fn, ms) => {},
    clearTimeout: (id) => {},
    setInterval: (fn, ms) => {},
    clearInterval: (id) => {},
    localStorage: {
      getItem: k => (k in persistedStorage ? persistedStorage[k] : null),
      setItem: (k, v) => { persistedStorage[k] = String(v); },
      removeItem: k => { delete persistedStorage[k]; }
    },
    location: { hash: '#/grammar' },
    matchMedia: () => ({ matches: false }),
    speechSynthesis: { speak: () => {}, cancel: () => {} },
    addEventListener: () => {},
    document: {
      getElementById: (id) => ({
        id,
        classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
        setAttribute: () => {},
        removeAttribute: () => {},
        style: {},
        innerHTML: '',
        innerText: '',
        textContent: '',
        value: '',
        addEventListener: () => {},
        appendChild: () => {},
        children: [],
        querySelectorAll: () => [],
      querySelector: () => null
      }),
      querySelector: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: () => {},
      createElement: (tag) => ({
        tagName: tag,
        id: '',
        className: '',
        classList: { add: () => {}, remove: () => {}, contains: () => false },
        setAttribute: () => {},
        appendChild: () => {},
        addEventListener: () => {},
        style: {},
        innerHTML: '',
        innerText: ''
      })
    }
  };
  mockWindow.window = mockWindow;
  mockWindow.document.defaultView = mockWindow;

  const context = vm.createContext(mockWindow);
  vm.runInContext(scriptMatch[1], context);
  return context;
}

// Test 1: Initial State Check
console.log('--- Test 1: Initial Checkpoint Baseline ---');
let ctx = createHarnessContext(storage);
assert.strictEqual(ctx.getCheckpoint('grammar', 'praesens'), 0, 'Initial Praesens checkpoint must be 0');
console.log(' [PASS] 1.1 Initial Praesens checkpoint is 0 (Question 1)');

// Test 2: Answering Question N (Question 5, index 4) records progress as N+1 (Question 6, index 5)
console.log('--- Test 2: Answering Question N advances checkpoint to N+1 ---');
ctx.setGrammarTopic('praesens');
ctx.gramIndex = 4; // Student is on Question 5
assert.strictEqual(ctx.gramIndex, 4, 'Grammar index is set to 4 (Question 5)');

// Student answers Question 5
ctx.answerGrammarQuestion(0);
const savedCp = ctx.getCheckpoint('grammar', 'praesens');
assert.strictEqual(savedCp, 5, `Checkpoint for praesens must be 5 (Question 6), got ${savedCp}`);
assert.strictEqual(ctx.appState.checkpoints.grammar.praesens, 5, 'appState.checkpoints.grammar.praesens must be 5');
console.log(' [PASS] 2.1 Answering Question 5 successfully saves checkpoint as Question 6 (index 5)');

// Test 3: Switching topics and returning smoothly resumes at Question 6 (index 5)
console.log('--- Test 3: Topic Switching Resumes at Next Question ---');
ctx.setGrammarTopic('akkusativ');
assert.strictEqual(ctx.currentGrammarTopicId, 'akkusativ', 'Topic switched to Akkusativ');
assert.strictEqual(ctx.gramIndex, 0, 'Akkusativ starts at its checkpoint 0');

// Switch back to Praesens
ctx.setGrammarTopic('praesens');
assert.strictEqual(ctx.currentGrammarTopicId, 'praesens', 'Topic switched back to Praesens');
assert.strictEqual(ctx.gramIndex, 5, `Praesens must resume immediately at index 5 (Question 6), got ${ctx.gramIndex}`);
console.log(' [PASS] 3.1 Switching topics and returning to Praesens resumes directly at Question 6 (index 5)');

// Test 4: Reopening the file / page reload restores and resumes at Question 6
console.log('--- Test 4: Cross-Session Reload Persistence ---');
ctx.saveState(); // Ensure state is serialized to storage['goethe_checkpoints']
assert.ok(storage['goethe_checkpoints'], 'goethe_checkpoints must be persisted in localStorage');

// Simulate fresh application launch with persisted storage
const freshCtx = createHarnessContext(storage);
assert.strictEqual(freshCtx.getCheckpoint('grammar', 'praesens'), 5, 'Fresh session reads persisted Praesens checkpoint 5');

freshCtx.setGrammarTopic('praesens');
assert.strictEqual(freshCtx.gramIndex, 5, `Fresh session resumes Praesens at Question 6 (index 5), got ${freshCtx.gramIndex}`);
console.log(' [PASS] 4.1 Fresh session launch with persisted storage resumes smoothly at Question 6 (index 5)');

// Test 5: Resetting topic restarts at Question 1 (index 0)
console.log('--- Test 5: Reset Topic Checkpoint Mechanics ---');
freshCtx.resetCurrentGrammarCheckpoint();
assert.strictEqual(freshCtx.gramIndex, 0, 'Praesens gramIndex must be 0 after reset');
assert.strictEqual(freshCtx.getCheckpoint('grammar', 'praesens'), 0, 'Praesens checkpoint must be 0 after reset');
console.log(' [PASS] 5.1 resetCurrentGrammarCheckpoint() smoothly resets to Question 1 without corrupting other state');

console.log('===============================================================');
console.log(' SUMMARY: All Grammar Progression & Resume Tests PASSED! (0 errors)');
console.log('===============================================================');
process.exit(0);
