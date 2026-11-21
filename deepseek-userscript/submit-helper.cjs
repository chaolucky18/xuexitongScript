function createSubmissionHelper({ root, core, isEnabled, onStatus, onRetry }) {
    const attempted = new Set();
    const unresolved = new Set();
    const wrongFeedbackSelector = '.spanNot, .spanNotBack';
    function receiptKey() {
        const url = new URL(root.defaultView.location.href);
        return 'xuexitong-submit-v1:' + [url.origin, url.pathname,
            ...['courseId', 'clazzid', 'cpi', 'chapterId'].map(name => url.searchParams.get(name) || '')].join('|');
    }
    function hasUnconfirmedSubmission() {
        const name = receiptKey();
        try { return unresolved.has(name) || Boolean(root.defaultView.sessionStorage.getItem(name)); }
        catch (_) { return unresolved.has(name); }
    }
    function recordSubmission() {
        const name = receiptKey();
        unresolved.add(name);
        try { root.defaultView.sessionStorage.setItem(name, 'pending-v2'); } catch (_) {}
    }
    function confirmSubmission() {
        const name = receiptKey();
        unresolved.delete(name);
        try { root.defaultView.sessionStorage.removeItem(name); } catch (_) {}
    }
    function confirmed(outcome) { confirmSubmission(); return outcome; }
    const sleep = ms => new Promise(resolve => root.defaultView.setTimeout(resolve, ms));
    function findButton(scope, label) {
        return [...scope.querySelectorAll('button,a,input[type="button"],input[type="submit"],[role="button"]')]
            .find(el => core.visible(el) && core.clean(el.value || el.innerText || el.textContent) === label);
    }
    function inlineContinue(docs = core.documents(root)) {
        for (const doc of docs) {
            if (![...doc.querySelectorAll('video')].some(core.visible)) continue;
            for (const controls of doc.querySelectorAll('.ans-videoquiz .tkTopic_oper')) {
                const link = controls.querySelector('.ans-videoquiz-continue');
                const correct = [...controls.querySelectorAll('.rightInfo, .spanHas')].some(hint =>
                    core.visible(hint) && (hint.matches('.rightInfo') || core.clean(hint.textContent) === '回答正确'));
                if (core.visible(link) && link.getAttribute('aria-disabled') !== 'true' &&
                    /^(继续|继续学习)$/.test(core.clean(link.textContent)) && correct) {
                    confirmSubmission();
                    return link;
                }
            }
        }
        return null;
    }
    function submittedForReview(doc, path) {
        if (!/\/work\/doHomeWorkNew$/.test(path) || findButton(doc, '提交')) return false;
        const status = doc.querySelector('.newTestTitle .testTit_status');
        if (!core.visible(status) || core.clean(status.textContent) !== '待批阅') return false;
        const frame = doc.defaultView.frameElement;
        const wrapper = frame?.ownerDocument.defaultView.frameElement;
        return Boolean(frame?.closest('.ans-attach-ct.ans-job-finished') ||
            wrapper?.closest('.ans-attach-ct.ans-job-finished'));
    }
    function completionKind() {
        for (const doc of core.documents(root)) {
            const text = core.clean(doc.body?.innerText || doc.body?.textContent);
            if (/本次成绩\s*\d+(?:\.\d+)?\s*分/.test(text) && /我的答案|已完成|章节测验|学习检测/.test(text)) {
                return 'chapter';
            }
            let path = doc.location?.pathname || '';
            try { path = new URL(doc.URL).pathname || path; } catch (_) {}
            if (submittedForReview(doc, path)) return 'chapter';
            if ((/\/work\/selectWorkQuestion/.test(path) || /任务点已完成/.test(text)) &&
                /作业|章节测验/.test(text) && /已完成|已批阅/.test(text) && /我的答案/.test(text)) {
                return 'assignment';
            }
        }
        return '';
    }
    const completed = () => {
        const result = Boolean(completionKind());
        if (result) confirmSubmission();
        return result;
    };
    function inlineWrong(overlay) {
        const controls = overlay?.querySelector('.tkTopic_oper');
        return controls && [...controls.querySelectorAll(wrongFeedbackSelector)].find(hint =>
            core.visible(hint) && /^(回答错误|真遗憾[，,]\s*再接再厉)/.test(core.clean(hint.textContent)));
    }
    function availableSubmit(scope) {
        const button = findButton(scope, '提交');
        return button && !button.matches(':disabled') && button.getAttribute('aria-disabled') !== 'true' ? button : null;
    }
    function retryOptions(questions, overlay) {
        const [question] = questions;
        const multiple = question?.kind === '多选题' && typeof onRetry === 'function';
        if (!core.visible(overlay) || questions.length !== 1 ||
            (!multiple && question.kind !== '单选题' && (question.kind !== '判断题' || question.options.length !== 2))) return [];
        return question.options.every(option => option.input?.type === (multiple ? 'checkbox' : 'radio') && core.visible(option.input))
            ? question.options.filter(option => !option.input.matches(':disabled')) : [];
    }
    function rejectedInlineAnswer(questions) {
        const overlay = questions[0]?.card.closest('.ans-videoquiz');
        const wrong = inlineWrong(overlay);
        if (!wrong || !availableSubmit(overlay)) return null;
        const options = retryOptions(questions, overlay);
        const selected = options.filter(option => option.input.checked);
        if (!selected.length || options.length < 2) return null;
        if (hasUnconfirmedSubmission()) {
            // Older releases timed out on this explicit rejection without retrying.
            // Keep newer receipts and other kinds of unresolved results protected.
            if (!wrong.matches('.spanNot') || core.clean(wrong.textContent) !== '回答错误' ||
                !core.documents(root).includes(questions[0].doc) || unresolved.has(receiptKey())) return null;
            try {
                if (root.defaultView.sessionStorage.getItem(receiptKey()) !== 'pending') return null;
            } catch (_) { return null; }
            confirmSubmission();
        }
        return [{ id: 1, letters: selected.map(option => option.letter) }];
    }
    async function submit(questions, answers, key, isCurrent = () => true, retryRejected = false, sameQuestions = () => true) {
        const enabled = () => isEnabled() && isCurrent();
        if (!enabled()) return null;
        const initialCompletion = completionKind();
        if (initialCompletion) return confirmed(initialCompletion);
        if (hasUnconfirmedSubmission()) throw new Error('上次提交结果尚未确认，请核对平台结果后继续');
        if (attempted.has(key)) throw new Error('本次题目已尝试提交，请核对平台结果，避免重复提交');
        if (!questions.length || new Set(questions.map(q => q.doc)).size !== 1) throw new Error('题目不完整或跨多个框架，停止自动提交');
        const doc = questions[0].doc;
        const overlay = questions[0].card.closest('.ans-videoquiz');
        const expected = core.expectedQuestionCount(doc);
        if (expected !== null && expected !== questions.length) throw new Error('识别题量与页面不一致，停止自动提交');
        await sleep(150);
        if (!enabled()) return null;
        if (!sameQuestions() || expected !== core.expectedQuestionCount(doc)) {
            throw new Error('题目已变化，停止自动提交');
        }
        if (overlay && inlineContinue([doc])) return 'inline-continue';
        core.verifyFilled(questions, answers);
        const button = availableSubmit(overlay || doc);
        if (!button) throw new Error('未找到可用的提交按钮，请手动处理');
        const locationKey = root.defaultView.location.href;
        let wrongWasVisible = inlineWrong(overlay);
        if (retryRejected && !wrongWasVisible) throw new Error('随堂题结果已变化，请检查当前答案');
        const answerKey = answer => answer.letters.map(letter => core.clean(letter).toUpperCase()).sort().join('');
        const tried = new Set(overlay ? [answerKey(answers[0])] : []);
        const rejected = [];
        const inline = Boolean(doc.querySelector('video'));
        attempted.add(key);
        let freshWrong = false, awaitingResponse = false, submittedButton;
        const observer = overlay ? new root.defaultView.MutationObserver(records => {
            if (!enabled()) return;
            const available = availableSubmit(overlay);
            if (!available) awaitingResponse = true;
            const feedbackUpdated = records.some(record => {
                const element = record.target.nodeType === 1 ? record.target : record.target.parentElement;
                return element?.closest(wrongFeedbackSelector) || [...record.addedNodes].some(node =>
                    node.nodeType === 1 && (node.matches(wrongFeedbackSelector) || node.querySelector(wrongFeedbackSelector)));
            });
            const submitRestored = records.some(record => record.target === submittedButton &&
                ((record.attributeName === 'disabled' || record.attributeName === 'hidden') && record.oldValue !== null ||
                    record.attributeName === 'aria-disabled' && record.oldValue === 'true' ||
                    record.attributeName === 'style' && /display\s*:\s*none|visibility\s*:\s*hidden/i.test(record.oldValue || '')));
            if (available && inlineWrong(overlay) && (feedbackUpdated || awaitingResponse || submitRestored)) freshWrong = true;
        }) : null;
        function send(target) {
            observer?.disconnect();
            freshWrong = awaitingResponse = false;
            submittedButton = target;
            wrongWasVisible = inlineWrong(overlay);
            observer?.observe(overlay, {subtree: true, childList: true, characterData: true,
                attributes: true, attributeOldValue: true,
                attributeFilter: ['style', 'class', 'hidden', 'disabled', 'aria-disabled']});
            recordSubmission();
            target.click();
        }
        try {
            if (!retryRejected) {
                button.scrollIntoView?.({ block: 'center' });
                onStatus('答案校验通过，正在提交并等待平台结果…');
                send(button);
            }
            const confirmedDialogs = new WeakSet();
            for (let attempt = 0; attempt < 240; attempt++) {
                if (!enabled()) throw new Error('自动提交已关闭或章节已切换，请核对本次结果');
                if (root.defaultView.location.href !== locationKey) throw new Error('章节已经切换，停止本次提交确认');
                if (overlay && inlineContinue([doc])) return 'inline-continue';
                const wrongIsVisible = inlineWrong(overlay);
                if (wrongIsVisible && availableSubmit(overlay) && (freshWrong || !wrongWasVisible || retryRejected)) {
                    observer?.disconnect();
                    confirmSubmission();
                    const retryButton = availableSubmit(overlay);
                    const options = retryOptions(questions, overlay);
                    if (!retryButton || !options.length || !core.documents(root).includes(doc)) {
                        throw new Error('平台判定随堂题答错，请检查当前答案');
                    }
                    core.verifyFilled(questions, answers);
                    let replacement;
                    if (questions[0].kind === '多选题') {
                        rejected.push([...answers[0].letters]);
                        if (rejected.length > 2) throw new Error('平台判定随堂题答错：多选题复核两次仍未通过，请检查当前答案');
                        onStatus('平台判定多选题答错，DeepSeek 正在结合错误组合重新判断…');
                        replacement = await onRetry(questions[0], rejected);
                        if (!enabled() || root.defaultView.location.href !== locationKey ||
                            !core.documents(root).includes(doc) || !core.visible(overlay) ||
                            availableSubmit(overlay) !== retryButton) {
                            throw new Error('随堂题重答期间页面状态已变化，已停止提交');
                        }
                        if (inlineContinue([doc])) return 'inline-continue';
                        core.verifyFilled(questions, answers);
                        core.validateAnswers(questions, replacement);
                        if (tried.has(answerKey(replacement[0]))) {
                            throw new Error('平台判定随堂题答错：DeepSeek 返回了已判错的组合，请检查当前答案');
                        }
                        if (!inlineWrong(overlay)) throw new Error('随堂题结果已变化，请核对当前结果');
                    } else {
                        const alternate = options.find(option => !tried.has(option.letter));
                        if (!alternate) throw new Error('平台判定随堂题答错，请检查当前答案');
                        replacement = [{ id: 1, letters: [alternate.letter] }];
                    }
                    answers = replacement;
                    core.applyAnswers(questions, answers);
                    core.verifyFilled(questions, answers);
                    if (!enabled() || availableSubmit(overlay) !== retryButton) {
                        throw new Error('随堂题提交状态已变化，请检查当前答案');
                    }
                    tried.add(answerKey(answers[0]));
                    retryRejected = false;
                    wrongWasVisible = inlineWrong(overlay);
                    onStatus(`平台判定随堂题答错，正在改选 ${answers[0].letters.join('、')} 并等待结果…`);
                    send(retryButton);
                    continue;
                }
                wrongWasVisible = wrongIsVisible;
                const completion = completionKind();
                if (completion) return confirmed(completion);
                const docs = core.documents(root);
                for (const current of docs) {
                    const pop = current.querySelector('#popok');
                    if (core.visible(pop) && !confirmedDialogs.has(pop)) {
                        const message = core.clean(current.querySelector('#popcontent')?.textContent);
                        if (/未作答|未完成|请选择|请作答|答完/.test(message)) { confirmSubmission(); throw new Error(`平台拒绝提交：${message}`); }
                        if (!/提交|交卷/.test(message)) continue;
                        confirmedDialogs.add(pop); pop.click();
                    }
                    for (const dialog of current.querySelectorAll('[role="dialog"],[role="alertdialog"],.layui-layer-dialog,.el-message-box,.modal')) {
                        const message = core.clean(dialog.textContent);
                        if (!core.visible(dialog) || !/提交|交卷/.test(message)) continue;
                        if (/未作答|未完成|请选择|请作答|答完/.test(message)) { confirmSubmission(); throw new Error(`平台拒绝提交：${message}`); }
                        const confirm = findButton(dialog, '确定') || findButton(dialog, '确认') || findButton(dialog, '提交');
                        if (!confirm || confirmedDialogs.has(confirm)) continue;
                        confirmedDialogs.add(confirm); confirm.click();
                    }
                }
                if (inline && !core.extractQuestions(root).length) return confirmed('inline');
                await sleep(500);
            }
            throw new Error('等待 120 秒仍未确认提交成功，请查看平台结果；不会重复提交');
        } finally { observer?.disconnect(); }
    }
    return { submit, completed, completionKind, inlineContinue, rejectedInlineAnswer, hasUnconfirmedSubmission, recordSubmission, confirmSubmission };
}
module.exports = createSubmissionHelper;
