import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const script = readFileSync(new URL('../dist/学习通-DeepSeek课后作业.user.js', import.meta.url), 'utf8');
const url = 'https://mooc1-api.chaoxing.com/mooc-ans/mooc2/work/dowork?workId=123';
const panelSelector = '#xuexitong-homework-assistant';
function fixture({ page = url, total = 50, cards = total, saved = [], written = [], request } = {}) {
    const markup = Array.from({ length: cards }, (_, i) => {
        const n = i + 1, id = 9000 + n, multi = n > 30 && n <= 40, judge = n > 40;
        if (written.includes(n)) {
            return `<div class="questionLi"><h3 class="mark_name">${n}. <span>(简答题)</span> 测试题 ${n}</h3>
                <div class="stem_answer"><iframe id="ueditor_${n}"></iframe>
                <textarea id="answer${id}" name="answer${id}" hidden>${saved.includes(n) ? '已有表单草稿' : ''}</textarea></div></div>`;
        }
        const options = judge ? ['对', '错'] : ['甲', '乙', '丙', '丁'];
        return `<div class="questionLi" aria-label="题目 ${n}.">
            <h3 class="mark_name">${n}. <span>(${judge ? '判断题' : multi ? '多选题' : '单选题'})</span> 测试题 ${n}</h3>
            <input type="hidden" id="answer${id}" value="${saved.includes(n) ? 'A' : ''}">
            <div class="stem_answer">${options.map((option, o) => {
                const letter = 'ABCD'[o];
                return `<div class="answerBg" role="${multi ? 'checkbox' : 'radio'}" qid="${id}">
                    <span class="${multi ? 'num_option_dx' : 'num_option'}">${letter}</span>
                    <div class="answer_p">${option}</div></div>`;
            }).join('')}</div></div>`;
    }).join('');
    const dom = new JSDOM(`<form><header class="infoHead"><span>题量: ${total}</span></header>
        ${markup}<button id="save" type="button">暂时保存</button><button id="submit">提交</button></form>`,
        { url: page, runScripts: 'outside-only' });
    const { window: w } = dom;
    const d = w.document;
    const editors = {};
    for (const n of written) {
        const iframe = d.querySelector(`#ueditor_${n}`);
        const textarea = d.querySelector(`#answer${9000 + n}`);
        if (!iframe) continue;
        const body = iframe.contentDocument.body;
        editors[textarea.id] = {
            iframe, textarea, body,
            hasContents: () => Boolean(body.textContent.trim() || body.querySelector('img')),
            getContentTxt: () => body.textContent,
            setContent(html) { body.innerHTML = html; },
            sync() { textarea.value = body.innerHTML; },
        };
    }
    w.UE = { instants: editors };
    let submitted = 0, savedCalls = 0;
    d.querySelector('form').addEventListener('submit', e => { e.preventDefault(); submitted++; });
    d.querySelector('#save').addEventListener('click', () => savedCalls++);
    for (const card of d.querySelectorAll('.questionLi')) {
        const options = [...card.querySelectorAll('.answerBg')], field = card.querySelector('input');
        for (const option of options) {
            option.addEventListener('click', () => {
                if (option.getAttribute('role') === 'radio') {
                    for (const other of options) if (other !== option) other.setAttribute('aria-checked', 'false');
                }
                option.setAttribute('aria-checked', String(option.getAttribute('aria-checked') !== 'true'));
                field.value = options.filter(o => o.getAttribute('aria-checked') === 'true')
                    .map(o => o.querySelector('span').textContent).join('');
            });
        }
    }
    const batches = [];
    w.fetch = async (target, init) => {
        const path = new URL(target).pathname;
        assert.ok(init.signal && init.headers['X-Xuexitong-Token']);
        if (path === '/health') return { ok: true, json: async () => ({ configured: true }) };
        assert.equal(path, '/answer');
        const { questions } = JSON.parse(init.body);
        batches.push(questions);
        await request?.({ batch: batches.length, d, init });
        return { ok: true, json: async () => ({ answers: questions.map(q =>
            q.type === '简答题' ? { id: q.id, text: `模型草稿 <b>${q.question}</b>` }
                : { id: q.id, letters: q.type === '多选题' ? ['B', 'D'] : ['B'] }) }) };
    };
    w.eval(script);
    const panel = d.querySelector(panelSelector);
    return { d, panel, batches, editor: n => editors[`answer${9000 + n}`], start: () => panel.querySelector('button').click(),
        field: n => d.querySelector(`#answer${9000 + n}`).value,
        submissions: () => [savedCalls, submitted], close: () => w.close() };
}
async function until(predicate) {
    for (let i = 0; i < 80; i++) {
        if (predicate()) return;
        await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert.fail('作业助手未在预期时间内更新');
}

{
    const f = fixture({ saved: [1], request: ({ batch, d }) => {
        if (batch === 1) d.querySelectorAll('.questionLi')[1].querySelector('.answerBg').click();
    } });
    assert.ok(f.panel);
    assert.match(f.panel.textContent, /50 题/);
    assert.equal(f.batches.length, 0, '等待用户点击后才发送题目');
    f.start();
    await until(() => f.field(50) === 'B' && !f.panel.querySelector('button').disabled);
    assert.equal(f.field(1), 'A', '保留页面初始草稿');
    assert.equal(f.field(2), 'A', '保留请求期间用户的选择');
    assert.equal(f.field(31), 'BD', '多选只选中模型指定的两个选项');
    assert.deepEqual(f.batches.flat().map(q => q.question), Array.from({length:49}, (_, i) => `测试题 ${i + 2}`));
    for (const batch of f.batches) {
        assert.ok(batch.length < 30);
        assert.deepEqual(batch.map(q => q.id), batch.map((_, i) => i + 1));
    }
    assert.deepEqual(f.submissions(), [0, 0]);
    f.close();
}
{
    const f = fixture({ request: ({ batch }) => { if (batch === 2) throw new Error('模拟断线'); } });
    f.start();
    await until(() => /模拟断线/.test(f.panel.textContent));
    assert.equal(f.field(1), 'B');
    assert.equal(f.field(50), '');
    assert.deepEqual(f.submissions(), [0, 0]);
    f.close();
}
{
    const f = fixture({ cards: 49 });
    f.start();
    assert.equal(f.batches.length, 0);
    assert.match(f.panel.textContent, /49.*50/);
    f.close();
}
{
    const f = fixture({ page: 'https://mooc1-api.chaoxing.com/exam-ans/exam/test/reVersionTestStartNew' });
    assert.equal(f.panel, null);
    f.close();
}
{
    const f = fixture({ total: 2, written: [1, 2] });
    f.start();
    await until(() => /已填写 2 题/.test(f.panel.textContent));
    assert.deepEqual(f.batches[0].map(q => [q.type, q.question, q.options]), [
        ['简答题', '测试题 1', []], ['简答题', '测试题 2', []],
    ]);
    for (const n of [1, 2]) {
        assert.equal(f.editor(n).body.textContent, `模型草稿 <b>测试题 ${n}</b>`);
        assert.equal(f.editor(n).body.querySelector('b'), null, '按纯文本写入模型答案');
        assert.equal(f.field(n), f.editor(n).body.innerHTML, '同步到对应的作业表单字段');
    }
    assert.deepEqual(f.submissions(), [0, 0]);
    f.close();
}
{
    const f = fixture({ total: 5, written: [1, 2, 3, 4], saved: [1], request: ({ d }) => {
        d.querySelector('#ueditor_3').contentDocument.body.textContent = '请求期间手动填写';
    } });
    f.editor(2).body.innerHTML = '<p><img alt="已有附件"></p>';
    f.start();
    await until(() => /已填写 2 题/.test(f.panel.textContent));
    assert.deepEqual(f.batches[0].map(q => q.question), ['测试题 3', '测试题 4', '测试题 5']);
    assert.equal(f.field(1), '已有表单草稿');
    assert.ok(f.editor(2).body.querySelector('img'));
    assert.equal(f.editor(3).body.textContent, '请求期间手动填写');
    assert.equal(f.field(3), '', '不会同步或改写用户正在编辑的草稿');
    assert.match(f.field(4), /测试题 4/);
    assert.equal(f.field(5), 'B');
    assert.deepEqual(f.submissions(), [0, 0]);
    f.close();
}
console.log('homework-assistant: objective and written answers, draft preservation and no save or submit');
