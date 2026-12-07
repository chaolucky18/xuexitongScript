// ==UserScript==
// @name         学习通 DeepSeek 课后作业助手
// @namespace    xuexitong-local-homework
// @version      1.1.0
// @description  分批填写学习通课后作业中的空白选择题和简答题，保留已有答案
// @match        https://mooc1-api.chaoxing.com/mooc-ans/mooc2/work/dowork*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==
(function () {
    'use strict';
    if (window.top !== window || location.origin !== 'https://mooc1-api.chaoxing.com' ||
        location.pathname !== '/mooc-ans/mooc2/work/dowork') return;
    const LOCAL_TOKEN = '__LOCAL_TOKEN__';
    const LOCAL_URL = 'http://127.0.0.1:37841';
    const BATCH_SIZE = 10;
    const panelId = 'xuexitong-homework-assistant';
    if (document.getElementById(panelId)) return;

    /* __HOMEWORK_QUIZ_CORE__ */
    const { clean, validateAnswers, writtenField, writtenText, writeAnswer } = createQuizCore();
    const displayText = el => clean(el?.innerText ?? el?.textContent);
    const selector = '.stem_answer .answerBg[role="radio"], .stem_answer .answerBg[role="checkbox"]';

    function readWrittenQuestion(question) {
        let target;
        try {
            target = writtenField(question);
        } catch (_) {
            // UEditor may still be initializing.
            return null;
        }
        const { editor, field } = target;
        const qid = field?.id.match(/^answer(\d+)$/)?.[1];
        if (!qid || !field.matches('.stem_answer textarea') || field.name !== field.id ||
            !question.card.contains(field) || field.disabled || field.readOnly) return null;
        return {
            ...question, qid, field, options: [],
            hasAnswer: () => Boolean(field.value.trim() || editor?.hasContents?.() || writtenText(question)),
            key: JSON.stringify([question.number, qid, question.kind, question.title]),
        };
    }

    function readQuestion(card) {
        const heading = card.querySelector('.mark_name');
        const match = displayText(heading).match(/^(\d+)[.．、]\s*[(（]\s*(单选题|多选题|判断题|简答题)\s*[)）]\s*(.+)$/);
        if (!match) return null;
        const [, num, kind, title] = match;
        const supported = title.length <= 500 &&
            !card.matches('.font-cxsecret') && !heading.closest('.font-cxsecret') &&
            !heading.querySelector('.font-cxsecret, img, math, svg');
        const question = { number: Number(num), card, doc: card.ownerDocument, kind, title, supported };
        if (kind === '简答题') return readWrittenQuestion(question);

        const nodes = [...card.querySelectorAll(selector)];
        const qid = nodes[0]?.getAttribute('qid');
        if (!qid || !/^\d+$/.test(qid)) return null;
        const field = card.querySelector(`input[type="hidden"][id="answer${qid}"]`);
        const options = nodes.map(node => {
            const label = node.querySelector('.num_option, .num_option_dx');
            return {
                node, letter: displayText(label), text: displayText(node.querySelector('.answer_p')),
                checked: () => node.getAttribute('aria-checked') === 'true' ||
                    Boolean(label?.matches('.check_answer, .check_answer_dx')),
            };
        });
        const role = kind === '多选题' ? 'checkbox' : 'radio';
        if (!field || nodes.some(node => node.getAttribute('qid') !== qid || node.getAttribute('role') !== role) ||
            options.length < 2 || options.length > 8 ||
            options.some(o => !/^[A-H]$/.test(o.letter) || !o.text) ||
            new Set(options.map(o => o.letter)).size !== options.length) return null;
        const hasAnswer = () => Boolean(clean(field.value)) || options.some(o => o.checked());
        return {
            ...question, qid, field, options, hasAnswer,
            supported: supported && options.every(o => o.text.length <= 500) &&
                !card.querySelector('.font-cxsecret') &&
                !options.some(o => o.node.querySelector('.answer_p img, .answer_p math, .answer_p svg')),
            key: JSON.stringify([num, qid, kind, title, options.map(o => [o.letter, o.text])]),
        };
    }

    function inspect() {
        const cards = [...document.querySelectorAll('.questionLi')];
        const total = [...document.querySelectorAll('.infoHead span')].map(displayText)
            .map(value => value.match(/^题量\s*[:：]\s*(\d+)$/)).find(Boolean);
        const expected = Number(total?.[1]);
        if (!expected || cards.length !== expected) {
            throw new Error(expected ? `当前加载 ${cards.length} 题，作业共有 ${expected} 题，请等题目加载完成。` : '未识别到作业题量。');
        }
        const questions = cards.map(readQuestion).filter(Boolean).sort((a, b) => a.number - b.number);
        if (new Set(questions.map(q => q.qid)).size !== questions.length ||
            new Set(questions.map(q => q.number)).size !== questions.length ||
            questions.some(q => q.number < 1 || q.number > expected)) {
            throw new Error('题号无法唯一对应，请手动检查。');
        }
        const unanswered = questions.filter(q => q.supported && !q.hasAnswer());
        return { expected, unanswered, manual: expected - questions.length + questions.filter(q => !q.supported && !q.hasAnswer()).length };
    }

    function fillChoices(q, choices) {
        for (const option of q.options) if (choices.includes(option.letter)) option.node.click();
        const selected = q.options.filter(o => o.checked()).map(o => o.letter);
        if (!clean(q.field.value) || selected.length !== choices.length || selected.some(letter => !choices.includes(letter))) {
            throw new Error(`第 ${q.number} 题的选项未能完整写入，请手动检查。`);
        }
    }

    async function request(path, signal, body) {
        let response;
        try {
            response = await fetch(LOCAL_URL + path, {
                method: body ? 'POST' : 'GET',
                headers: { 'X-Xuexitong-Token': LOCAL_TOKEN, ...(body && { 'Content-Type': 'application/json' }) },
                body: body && JSON.stringify(body),
                signal: AbortSignal.any([signal, AbortSignal.timeout(body ? 135000 : 5000)]),
            });
        } catch (error) {
            if (error.name === 'TimeoutError') throw new Error('本机服务响应超时，请稍后重试。');
            if (error.name === 'TypeError') throw new Error('无法连接本机服务，请检查服务是否运行，以及 Chrome 的本机网络权限。');
            throw error;
        }
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || `本机服务 HTTP ${response.status}`);
        return data;
    }

    const panel = document.createElement('section');
    panel.id = panelId;
    panel.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;box-sizing:border-box;width:min(340px,calc(100vw - 36px));padding:14px;background:#fff;color:#17212b;border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 8px 32px #0003;font:14px/1.6 system-ui';
    const heading = document.createElement('strong');
    heading.textContent = 'DeepSeek 课后作业助手';
    const status = document.createElement('div');
    status.setAttribute('role', 'status');
    status.style.margin = '6px 0';
    const start = document.createElement('button');
    start.type = 'button';
    start.textContent = '填写未答题';
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.textContent = '停止';
    stop.hidden = true;
    stop.style.marginLeft = '8px';
    panel.append(heading, status, start, stop);
    document.body.append(panel);
    const manualNote = count => count ? `另有 ${count} 题需手动处理。` : '';
    try {
        const { expected, unanswered, manual } = inspect();
        status.textContent = `共 ${expected} 题，可填写 ${unanswered.length} 道空题。${manualNote(manual)}`;
    } catch (error) { status.textContent = error.message; }

    let controller;
    stop.addEventListener('click', () => controller?.abort());
    window.addEventListener('pagehide', () => controller?.abort());
    start.addEventListener('click', async () => {
        if (controller) return;
        const signal = (controller = new AbortController()).signal;
        const page = location.href;
        let filled = 0;
        start.disabled = true;
        stop.hidden = false;
        try {
            const { unanswered, manual } = inspect();
            if (!unanswered.length) {
                status.textContent = `没有可填写的空题。${manualNote(manual)}`;
                return;
            }
            status.textContent = '正在连接本机 DeepSeek 服务…';
            if (!(await request('/health', signal)).configured) throw new Error('请先在本机配置页验证 DeepSeek API Key。');
            for (let index = 0; index < unanswered.length; index += BATCH_SIZE) {
                signal.throwIfAborted();
                if (location.href !== page) throw new Error('作业页面已切换。');
                const batch = unanswered.slice(index, index + BATCH_SIZE).filter(q => !q.hasAnswer());
                if (!batch.length) continue;
                status.textContent = `正在处理第 ${batch[0].number} 至 ${batch.at(-1).number} 题，已填 ${filled} 题…`;
                const { answers } = await request('/answer', signal, { questions: batch.map((q, i) => ({
                    id: i + 1, type: q.kind, question: q.title, options: q.options.map(({ letter, text }) => ({ letter, text })),
                })) });
                signal.throwIfAborted();
                if (location.href !== page) throw new Error('作业页面已切换。');
                const validated = validateAnswers(batch, answers);
                for (const [i, original] of batch.entries()) {
                    const q = original.card.isConnected && readQuestion(original.card);
                    if (!q || !q.supported || q.key !== original.key || q.field !== original.field) throw new Error(`第 ${original.number} 题的内容已变化。`);
                    if (q.hasAnswer()) continue;
                    const answer = validated.get(i + 1);
                    if (q.kind === '简答题') writeAnswer(q, answer);
                    else fillChoices(q, answer);
                    filled++;
                }
            }
            status.textContent = `已填写 ${filled} 题。请在页面核对答案。${manualNote(manual)}`;
        } catch (error) {
            status.textContent = signal.aborted ? `已停止，保留已填写的 ${filled} 题。`
                : `已停止，已填写 ${filled} 题：${error.message}`;
        } finally {
            controller = undefined;
            start.disabled = false;
            stop.hidden = true;
        }
    });
})();
