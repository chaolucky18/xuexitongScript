const { JSDOM } = require('jsdom');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

// Exercise the shipped closure, including extraction, answer validation, and lifecycle.
const source = readFileSync(join(__dirname, '../deepseek-console/xuexitong-console.js'), 'utf8');
const attach = source.slice(source.indexOf('function attachQuizAutomation(app)'), source.indexOf('function initializePlayer()'));
async function waitFor(condition) {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail('Timed out waiting for fixture state');
}

function fixture(t, { kind = '判断题', failure = false, pending = false, result = 'hide', letters, nested = false } = {}) {
  const markup = `<video></video><section id="quiz"><h3>${kind}</h3><p id="title">测试题干</p><label><input name="q" type="${kind === '多选题' ? 'checkbox' : 'radio'}">A、甲</label><label><input name="q" type="${kind === '多选题' ? 'checkbox' : 'radio'}">B、乙</label><button>提交</button></section>`;
  const dom = new JSDOM(nested ? '<iframe></iframe>' : markup, { url: 'https://mooc1.chaoxing.com/mycourse/studentstudy', runScripts: 'outside-only' });
  const w = dom.window;
  const doc = nested ? w.document.querySelector('iframe').contentDocument : w.document;
  if (nested) doc.body.innerHTML = markup;
  for (const win of new Set([w, doc.defaultView])) {
    Object.defineProperty(win.HTMLElement.prototype, 'innerText', { get() { return this.textContent; } });
    win.HTMLElement.prototype.getClientRects = function () { return this.isConnected && !this.closest('[hidden]') ? [{}] : []; };
  }
  // Collapse polling waits; all requests remain mocked and no external calls are made.
  w.setTimeout = fn => setTimeout(fn, 1);
  w.AbortSignal = AbortSignal;
  const state = { calls: 0, submits: 0, errors: [], continued: 0 };
  w.console = { log() {}, warn() {}, error(...args) { state.errors.push(args); } };
  const response = () => ({ ok: !failure, status: failure ? 502 : 200, json: async () => failure ? { error: 'mock API failure' } : { answers: [{ id: 1, letters: letters || (kind === '多选题' ? ['A', 'B'] : ['B']) }] } });
  w.fetch = async (_url, request) => {
    state.calls++;
    state.payload = JSON.parse(request.body);
    return pending ? new Promise(resolve => { state.resolve = () => resolve(response()); }) : response();
  };
  w.eval(`const PAGE=window; const LOCAL_URL='http://localhost'; const LOCAL_TOKEN='test'; ${attach}; window.attach=attachQuizAutomation;`);
  const app = { destroy() {}, _isChapterTest() { return false; } };
  w.attach(app);
  doc.querySelector('button').onclick = () => {
    state.submits++;
    if (result === 'hide') doc.querySelector('#quiz').hidden = true;
    if (result === 'wrong') doc.querySelector('#quiz').append('回答错误');
    if (result === 'continue') {
      const button = doc.createElement('button');
      button.textContent = '继续学习';
      button.onclick = () => { state.continued++; doc.querySelector('#quiz').hidden = true; };
      doc.querySelector('#quiz').append(button);
    }
  };
  t.after(() => { app.destroy(); w.close(); });
  return { w, doc, app, state };
}

for (const kind of ['单选题', '多选题', '判断题']) {
  test(`${kind}: extract, request once while busy, select and submit`, async t => {
    const { app, state } = fixture(t, { kind });
    const inspected = app.inspectVideoQuiz();
    assert.equal(inspected.question, '测试题干');
    assert.deepEqual(Array.from(inspected.options, o => o.text), ['甲', '乙']);
    assert.equal(app._handleVideoQuiz(), true);
    assert.equal(app._handleVideoQuiz(), true);
    await waitFor(() => state.submits === 1);
    await waitFor(() => !app._handleVideoQuiz());
    assert.equal(state.calls, 1);
    assert.equal(state.payload.questions[0].type, kind);
    assert.equal(state.errors.length, 0);
  });
}
test('nested player iframe and continue-learning result', async t => {
  const { app, state } = fixture(t, { nested: true, result: 'continue' });
  app._handleVideoQuiz();
  await waitFor(() => state.continued === 1);
  await waitFor(() => !app._handleVideoQuiz());
  assert.equal(state.submits, 1);
  assert.equal(state.errors.length, 0);
});
for (const options of [{ failure: true }, { letters: ['H'] }, { letters: ['A', 'B'] }]) {
  test(`bad API response stops without selecting/submitting: ${JSON.stringify(options)}`, async t => {
    const { app, state, doc } = fixture(t, options);
    app._handleVideoQuiz();
    await waitFor(() => state.errors.length);
    assert.equal(state.submits, 0);
    assert.equal(doc.querySelector('input:checked'), null);
    assert.equal(app._handleVideoQuiz(), true);
    assert.equal(state.calls, 1);
  });
}
for (const action of ['change', 'destroy', 'replace', 'navigate']) {
  test(`discard stale response after ${action}`, async t => {
    const { app, state, doc, w } = fixture(t, { pending: true });
    app._handleVideoQuiz();
    await waitFor(() => state.resolve);
    if (action === 'change') doc.querySelector('#title').textContent = '另一道题';
    if (action === 'destroy') app.destroy();
    if (action === 'replace') doc.querySelector('input').replaceWith(doc.querySelector('input').cloneNode());
    if (action === 'navigate') w.history.pushState({}, '', '?chapter=2');
    state.resolve();
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(state.submits, 0);
    assert.equal(doc.querySelector('input:checked'), null);
  });
}
for (const result of ['wrong', 'unchanged']) {
  test(`failed result (${result}) does not retry submission`, async t => {
    const { app, state } = fixture(t, { result });
    app._handleVideoQuiz();
    await waitFor(() => state.errors.length);
    for (let i = 0; i < 5; i++) assert.equal(app._handleVideoQuiz(), true);
    assert.equal(state.submits, 1);
    assert.equal(state.calls, 1);
  });
}
test('explicit recovery after manual resolution releases playback', async t => {
  const { app, state, doc } = fixture(t, { failure: true });
  app._handleVideoQuiz();
  await waitFor(() => state.errors.length);
  doc.querySelector('#quiz').hidden = true;
  app.retryVideoQuiz();
  assert.equal(app._handleVideoQuiz(), false);
});
test('chapter mode does not enter video quiz flow', t => {
  const { app, state } = fixture(t);
  app._isChapterTest = () => true;
  assert.equal(app._handleVideoQuiz(), false);
  assert.equal(state.calls, 0);
});
test('image question is stopped without API request', t => {
  const { app, state, doc } = fixture(t);
  doc.querySelector('#quiz').append(doc.createElement('img'));
  assert.equal(app._handleVideoQuiz(), true);
  assert.equal(state.calls, 0);
  assert.equal(state.errors.length, 1);
});
