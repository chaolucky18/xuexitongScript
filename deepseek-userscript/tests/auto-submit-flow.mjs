import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM } from 'jsdom';

async function run({ enabled = true, expected = 1, rejected = false, mode = 'quiz', shortAnswer = false, draft = '', editDuringRequest = false } = {}) {
    const title = shortAnswer ? '章节测试' : mode === 'assignment' ? '作业' : '';
    const written = shortAnswer ? `<div class="TiMu newTiMu"><div class="fontLabel"><span>【简答题】</span>测试简答题</div>
        <iframe id="ueditor_0"></iframe><textarea id="answer1" style="display:none">${draft}</textarea></div>` : '';
    const dom = new JSDOM(`<div class="prev_title">${title}</div><main><p>题量: ${expected}</p>${written}<section id="question"><h3>判断题</h3><p>测试题目。</p>
    <label><input type="radio" name="q" value="A">A、对</label><label><input type="radio" name="q" value="B">B、错</label></section>
    <button id="submit">提交</button><div id="dialogs"></div></main>`, {
        url: 'https://mooc1.chaoxing.com/mycourse/studentstudy', runScripts: 'outside-only',
    });
    const { window } = dom;
    window.Element.prototype.getClientRects = () => [{ width: 100, height: 20 }];
    if (!enabled) window.localStorage.setItem('xuexitong-ai-auto-submit', 'false');
    const textarea = window.document.querySelector('#answer1');
    if (shortAnswer) {
        const iframe = window.document.querySelector('#ueditor_0');
        const body = iframe.contentDocument.body;
        body.contentEditable = 'true';
        body.textContent = draft;
        window.UE = { instants: { answer1: { iframe, textarea, body, key: 'answer1',
            getContentTxt: () => body.textContent,
            setContent(html) { body.innerHTML = html; },
            sync() { textarea.value = body.innerHTML; },
        } } };
    }
    let submitted = 0, confirmed = 0, advanced = 0, requested = 0;
    window.__xuexitongPlayerV3 = { _scriptRunning: true, _isPlaying: true, _clearCheckInterval() {}, play() {}, nextUnit() { advanced++; } };
    window.document.querySelector('#submit').addEventListener('click', () => {
        submitted++;
        if (shortAnswer) assert.match(textarea.value, /已有草稿|认真务实/, 'The editor must sync to the form before submit');
        window.document.querySelector('#dialogs').innerHTML = `<div id="popcontent">${rejected ? '还有未作答的题目' : '确定提交吗？'}</div><button id="popok">确定</button>`;
        window.document.querySelector('#popok').addEventListener('click', () => {
            confirmed++;
            window.document.querySelector('#dialogs').replaceChildren();
            window.document.querySelector('#question').style.display = 'none';
            if (mode === 'pending-review') {
                const attachment = window.document.createElement('div');
                attachment.className = 'ans-attach-ct ans-job-finished';
                attachment.innerHTML = '<iframe></iframe>';
                window.document.body.appendChild(attachment);
                const wrapper = attachment.firstElementChild.contentDocument;
                wrapper.body.innerHTML = '<iframe></iframe>';
                const result = wrapper.querySelector('iframe').contentDocument;
                for (const doc of [wrapper, result]) {
                    doc.defaultView.Element.prototype.getClientRects = window.Element.prototype.getClientRects;
                }
                Object.defineProperty(result, 'URL', { configurable: true,
                    value: 'https://mooc1.chaoxing.com/mooc-ans/work/doHomeWorkNew' });
                result.body.innerHTML = '<header class="newTestTitle"><h3>章节测试</h3><div class="testTit_status">待批阅</div></header>';
                window.document.querySelector('#submit').remove();
            } else if (mode === 'assignment') {
                const frame = window.document.createElement('iframe');
                window.document.body.appendChild(frame);
                const result = frame.contentDocument;
                Object.defineProperty(result, 'URL', { configurable: true,
                    value: 'https://mooc1.chaoxing.com/mooc-ans/work/selectWorkQuestionYiPiYue?submit=false' });
                result.body.innerHTML = '<p>章节测验 已完成 第四章作业 第1次作答 我的答案：B</p>';
            } else {
                const grade = window.document.createElement('p'); grade.textContent = '本次成绩 100 分 我的答案：A';
                window.document.querySelector('main').appendChild(grade);
            }
        });
    });
    window.fetch = async (url, request) => {
        if (url.endsWith('/health')) return { ok: true, json: async () => ({ ok: true, configured: true }) };
        requested++;
        if (editDuringRequest) {
            window.UE.instants.answer1.body.textContent = '用户正在编辑';
        }
        const questions = JSON.parse(request.body).questions;
        const answers = questions.map(q => q.type === '简答题' ?
            {id: q.id, text: '认真务实，积极进取。'} : {id: q.id, letters: ['A']});
        return { ok: true, json: async () => ({ answers }) };
    };
    const core = readFileSync(new URL('../quiz-core.cjs', import.meta.url), 'utf8').replace('module.exports = createQuizCore();', '');
    const helperPath = new URL('../submit-helper.cjs', import.meta.url);
    const helper = existsSync(helperPath) ? readFileSync(helperPath, 'utf8').replace('module.exports = createSubmissionHelper;', '') : '';
    const flow = readFileSync(new URL('../learning-flow.cjs', import.meta.url), 'utf8').replace('module.exports = createLearningFlow;', '');
const assistant = readFileSync(new URL('../review-assistant.js', import.meta.url), 'utf8');
    window.eval(`(function(){${core}\n${helper}\n${flow}\n${assistant}})();`);
    assert.ok(window.document.querySelector('#xuexitong-ai-auto-submit'), 'An automatic submit switch must exist');
    for (let i = 0; i < 40; i++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        if (!window.__xuexitongDeepSeekReview.busy &&
            (window.document.querySelector('[value=A]').checked || window.document.body.textContent.includes('只识别到'))) break;
    }
    const message = window.document.querySelector('#xuexitong-deepseek-review-panel').textContent;
    window.__xuexitongDeepSeekReview.scan();
    await new Promise(resolve => setTimeout(resolve, 40));
    const writtenValue = textarea?.value;
    const selected = window.document.querySelector('[value=A]').checked;
    window.close();
    return { submitted, confirmed, advanced, message, requested, draft: writtenValue, selected };
}

assert.deepEqual(await run().then(({ submitted, confirmed, advanced }) => ({ submitted, confirmed, advanced })), { submitted: 1, confirmed: 1, advanced: 1 });
console.log('PASS: auto-submit confirms once and advances only after a grade appears');
assert.equal((await run({ enabled: false })).submitted, 0);
console.log('PASS: manual submit switch still prevents submission');
const incomplete = await run({ expected: 2 });
assert.equal(incomplete.submitted, 0);
assert.equal(incomplete.requested, 0, 'Do not send an incomplete batch for answering');
console.log('PASS: incomplete question count prevents submission');
const rejected = await run({ rejected: true });
assert.equal(rejected.confirmed, 0);
assert.match(rejected.message, /未作答|拒绝/);
console.log('PASS: incomplete-answer warning is never confirmed');
const assignment = await run({ mode: 'assignment' });
assert.deepEqual({ submitted: assignment.submitted, confirmed: assignment.confirmed, advanced: assignment.advanced },
    { submitted: 1, confirmed: 1, advanced: 1 });
console.log('PASS: completed assignments advance to the next section');
const mixed = await run({expected: 2, shortAnswer: true});
assert.equal(mixed.requested, 1);
assert.equal(mixed.selected, true);
assert.match(mixed.draft, /认真务实/);
assert.equal(mixed.submitted, 1);
assert.equal(mixed.confirmed, 1);
const existing = await run({expected: 2, shortAnswer: true, draft: '已有草稿'});
assert.equal(existing.draft, '已有草稿');
assert.equal(existing.submitted, 1);
const changed = await run({expected: 2, shortAnswer: true, editDuringRequest: true});
assert.equal(changed.submitted, 0, 'A draft edited during the API request must not be overwritten or submitted');
const incompleteMixed = await run({expected: 3, shortAnswer: true});
assert.equal(incompleteMixed.requested, 0, 'A short-answer card cannot excuse a genuinely missing question');
console.log('PASS: mixed quizzes write and sync the rich-text answer before submitting, and preserve existing drafts');

const pendingReview = await run({expected: 2, shortAnswer: true, mode: 'pending-review'});
assert.deepEqual(
    {submitted: pendingReview.submitted, confirmed: pendingReview.confirmed, advanced: pendingReview.advanced},
    {submitted: 1, confirmed: 1, advanced: 1},
);
console.log('PASS: a completed quiz awaiting grading advances once without another submission');
