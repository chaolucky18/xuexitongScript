function createQuizCore() {
    const clean = value => String(value || '').replace(/\s+/g, ' ').trim();
    const kindPattern = /单选题|多选题|判断题/;
    const inputs = 'input[type="radio"],input[type="checkbox"]';
    const text = el => clean(el.innerText || el.textContent);
    function visible(el) {
        if (!el || !el.isConnected) return false;
        for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
            const style = node.ownerDocument.defaultView.getComputedStyle(node);
            if (style.display === 'none' || style.visibility === 'hidden' || node.hidden) return false;
        }
        return el.getClientRects().length > 0;
    }
    function documents(root) {
        const result = [];
        let chapter;
        try { chapter = new URL(root.URL).searchParams.get('chapterId'); } catch (_) {}
        function visit(doc, depth) {
            if (!doc || !doc.body || depth > 3 || result.includes(doc)) return;
            if (depth && chapter) {
                try {
                    const params = new URL(doc.URL).searchParams;
                    const owner = params.get('knowledgeid') || params.get('knowledgeId') || params.get('chapterId');
                    if (owner && owner !== chapter) return;
                } catch (_) {}
            }
            result.push(doc);
            for (const frame of doc.querySelectorAll('iframe')) {
                if (!visible(frame)) continue;
                try { visit(frame.contentDocument, depth + 1); } catch (_) { /* cross origin */ }
            }
        }
        visit(root, 0);
        return result;
    }
    function imageUrls(element, exclude = []) {
        return [...element.querySelectorAll('img')]
            .filter(img => visible(img) && !exclude.some(node => node.contains(img)))
            .map(img => {
                const source = img.getAttribute('data-original') || img.getAttribute('data-src') ||
                    img.currentSrc || img.getAttribute('src');
                try { return source ? new URL(source, img.ownerDocument.baseURI).href : ''; }
                catch (_) { return ''; }
            });
    }
    function isCourseImageUrl(value) {
        if (typeof value !== 'string' || value.length > 1000) return false;
        return /^https:\/\/p[0-9]*\.ananas\.chaoxing\.com\/star3\/(?:origin|[0-9]+_[0-9]+c?)\/[a-z0-9._-]+$/i.test(value);
    }
    function expectedQuestionCount(doc) {
        const count = clean(doc.body?.innerText || doc.body?.textContent).match(/题量\s*[:：]\s*(\d+)/);
        return count ? Number(count[1]) : null;
    }
    const fontMarker = '.font-cxsecret';
    const hasMaskedText = element => Boolean(element.closest(fontMarker) || element.querySelector(fontMarker));
    function shortAnswers(doc) {
        const cards = new Set();
        const questions = [];
        for (const label of doc.querySelectorAll('.TiMu .fontLabel span')) {
            if (text(label) !== '【简答题】' || !visible(label)) continue;
            const card = label.closest('.TiMu');
            if (cards.has(card)) continue;
            const heading = label.closest('.fontLabel');
            const title = text(heading).replace(/^【简答题】\s*/, '');
            if (!title || title.length > 500) continue;
            cards.add(card);
            questions.push({kind: '简答题', title, maskedTitle: hasMaskedText(heading),
                images: imageUrls(heading), options: [], card, doc});
        }
        return questions;
    }
    function writtenField(question) {
        const { card, doc } = question;
        const iframe = card.querySelector('iframe[id^="ueditor_"]');
        if (iframe) {
            const editor = Object.values(doc.defaultView.UE?.instants || {}).find(item => item.iframe === iframe);
            if (!editor?.body || typeof editor.getContentTxt !== 'function' ||
                typeof editor.setContent !== 'function' || typeof editor.sync !== 'function') {
                throw new Error('正在等待简答题编辑器加载。');
            }
            return { editor, field: editor.textarea || doc.getElementById(editor.key) };
        }
        return { field: [...card.querySelectorAll('textarea')].find(visible) };
    }
    function writtenText(question) {
        const { editor, field } = writtenField(question);
        if (!field) throw new Error('未找到简答题的答案输入框。');
        const answer = clean(editor ? editor.getContentTxt() : field.value);
        if (!answer && editor && (editor.hasContents?.() || field.value.trim())) {
            throw new Error('简答题已有无法校验的内容，请检查编辑器。');
        }
        return answer;
    }
    function writeAnswer(question, value) {
        const { editor, field } = writtenField(question);
        if (!field) throw new Error('未找到简答题的答案输入框。');
        if (editor) {
            if (writtenText(question) !== value) {
                const paragraph = question.doc.createElement('p');
                paragraph.textContent = value;
                editor.setContent(paragraph.outerHTML);
            }
            editor.sync();
        } else if (clean(field.value) !== value) {
            field.value = value;
            for (const event of ['input', 'change']) field.dispatchEvent(new question.doc.defaultView.Event(event, {bubbles: true}));
        }
        verifyWritten(question, value);
    }
    function verifyWritten(question, value) {
        const { editor, field } = writtenField(question);
        if (writtenText(question) !== value) throw new Error('简答题答案未写入或已变化，停止自动提交。');
        if (editor) {
            const formValue = question.doc.createElement('template');
            formValue.innerHTML = field.value;
            if (clean(formValue.content.textContent) !== value) throw new Error('简答题答案尚未同步到提交表单。');
        }
    }
    function optionForInput(input, index) {
        let element = input.labels?.[0] || input.closest('label') || input.parentElement;
        for (let i = 0; i < 4 && element; i++) {
            if ((text(element).length > 1 || element.querySelector('img')) && element.querySelectorAll(inputs).length === 1) break;
            const parent = element.parentElement;
            if (!parent || parent.querySelectorAll(inputs).length !== 1) break;
            element = parent;
        }
        if (!element || !visible(element)) return null;
        const raw = text(element);
        const letter = raw.match(/^([A-H])\s*[.、．:：]/)?.[1] || String.fromCharCode(65 + index);
        return { letter, text: clean(raw.replace(/^[A-H]\s*[.、．:：]\s*/, '')), images: imageUrls(element), masked: hasMaskedText(element), element, input };
    }
    function titleFor(card, options) {
        const content = card.closest('.ans-videoquiz') ? card.querySelector('.tkTopic_con') || card : card;
        const walker = card.ownerDocument.createTreeWalker(content, 4);
        const pieces = [];
        let maskedTitle = false, node;
        while ((node = walker.nextNode())) {
            if (options.some(o => o.element.contains(node))) continue;
            if (node.parentElement.closest('button,a,input,script,style,.tkTopic_numbar,.tkTopic_oper,.tkParsing')) continue;
            maskedTitle ||= Boolean(node.parentElement.closest(fontMarker));
            pieces.push(node.textContent);
        }
        const title = clean(pieces.join(' ')).replace(/^[\d\s.、．]+/, '')
            .replace(/[【\[]?(单选题|多选题|判断题)[】\]]?/, '').trim();
        return {title, maskedTitle};
    }
    function extractQuestions(root) {
        const questions = [];
        for (const doc of documents(root)) {
            questions.push(...shortAnswers(doc));
            const seen = new Set();
            for (const input of doc.querySelectorAll(inputs)) {
                let card = input.parentElement;
                for (let depth = 0; card && card !== doc.body && depth < 12; depth++, card = card.parentElement) {
                    if (!visible(card)) continue;
                    const all = [...card.querySelectorAll(inputs)];
                    if (all.length < 2 || all.length > 8) continue;
                    const kinds = text(card).match(/单选题|多选题|判断题/g) || [];
                    if (kinds.length !== 1) continue;
                    const options = all.map(optionForInput);
                    if (options.some(o => !o || (!o.text && !o.images.length))) continue;
                    if (seen.has(card)) break;
                    const {title, maskedTitle} = titleFor(card, options);
                    if (!title || title.length > 500 || options.some(o => o.text.length > 500)) break;
                    seen.add(card);
                    questions.push({ kind: kinds[0], title, maskedTitle, images: imageUrls(card, options.map(o => o.element)), options, card, doc });
                    break;
                }
            }
            // Some chapter forms use clickable option rows instead of native inputs.
            const walker = doc.createTreeWalker(doc.body, 4);
            let node;
            while ((node = walker.nextNode())) {
                if (!kindPattern.test(node.textContent) || !visible(node.parentElement)) continue;
                let card = node.parentElement;
                for (let depth = 0; card && card !== doc.body && depth < 9; depth++, card = card.parentElement) {
                    if (card.querySelector(inputs) || seen.has(card)) break;
                    const kinds = text(card).match(/单选题|多选题|判断题/g) || [];
                    if (kinds.length > 1) break;
                    const labels = [...card.querySelectorAll('span,div,label,li,p,b,i,strong,a')]
                        .filter(el => /^[A-H]$/.test(text(el)) && ![...el.children].some(child => /^[A-H]$/.test(text(child))));
                    const options = [];
                    for (const label of labels) {
                        const letter = text(label);
                        if (options.some(o => o.letter === letter)) continue;
                        let element = label;
                        for (let up = 0; up < 5; up++) {
                            const parent = element.parentElement;
                            if (!parent || parent === card || labels.some(other => other !== label && parent.contains(other))) break;
                            element = parent;
                            if (text(element).length > 1 || element.querySelector('img')) break;
                        }
                        const value = clean(text(element).replace(new RegExp(`^${letter}[.、．]?\\s*`), ''));
                        const images = imageUrls(element);
                        if ((value || images.length) && visible(element)) options.push({ letter, text: value, images, masked: hasMaskedText(element), element, input: null });
                    }
                    if (options.length < 2 || options.length > 8) continue;
                    options.sort((a, b) => a.letter.localeCompare(b.letter));
                    const {title, maskedTitle} = titleFor(card, options);
                    if (!title || title.length > 500 || options.some(o => o.text.length > 500)) break;
                    seen.add(card);
                    questions.push({ kind: kinds[0], title, maskedTitle, images: imageUrls(card, options.map(o => o.element)), options, card, doc });
                    break;
                }
            }
        }
        return questions;
    }
    function validateAnswers(questions, answers) {
        if (!Array.isArray(answers) || answers.length !== questions.length) throw new Error('AI 答案题量不匹配');
        const result = new Map();
        for (const answer of answers) {
            if (!answer || !Number.isInteger(answer.id) || result.has(answer.id)) throw new Error('AI 答案题号错误或重复');
            const q = questions[answer.id - 1];
            if (!q) throw new Error('AI 返回未知题号');
            if (q.kind === '简答题') {
                const value = typeof answer.text === 'string' && clean(answer.text);
                if (!value || value.length > 2000) throw new Error('简答题答案为空或超过字数限制');
                result.set(answer.id, value);
                continue;
            }
            if (!Array.isArray(answer.letters)) throw new Error('AI 返回了无效的选项');
            const letters = answer.letters.map(v => clean(v).toUpperCase());
            if (!letters.length || new Set(letters).size !== letters.length) throw new Error('AI 答案为空或包含重复选项');
            if (q.kind !== '多选题' && letters.length !== 1) throw new Error('单选或判断题必须只有一个答案');
            if (letters.some(letter => !q.options.some(o => o.letter === letter))) throw new Error('AI 返回不存在的选项');
            result.set(answer.id, letters);
        }
        return result;
    }
    function applyAnswers(questions, answers) {
        const validated = validateAnswers(questions, answers);
        if (questions.some(q => !q.card.isConnected || q.options.some(o => !o.element.isConnected))) throw new Error('页面题目已发生变化，请重新识别');
        questions.forEach((q, index) => {
            const desired = validated.get(index + 1);
            if (q.kind === '简答题') {
                writeAnswer(q, desired);
                return;
            }
            for (const option of q.options) {
                const checked = option.input?.checked || option.element.getAttribute('aria-checked') === 'true' || /(?:^|\s)(?:check_answer|active|checked|selected)(?:\s|$)/.test(option.element.className);
                const shouldCheck = desired.includes(option.letter);
                if (option.input?.type === 'radio' && !shouldCheck) continue;
                const before = option.element.outerHTML;
                if (Boolean(checked) !== shouldCheck) (option.input || option.element).click();
                if (option.input && Boolean(option.input.checked) !== shouldCheck) throw new Error('选项未确认选中，请手动核对');
                if (!option.input && shouldCheck && !checked && before === option.element.outerHTML) throw new Error('页面未确认选项变化，已停止自动提交');
            }
            q._filledLetters = desired.join('');
            q._filledMarkup = q.options.map(o => o.element.outerHTML);
        });
    }
    function verifyFilled(questions, answers) {
        const validated = validateAnswers(questions, answers);
        questions.forEach((q, i) => {
            const desired = validated.get(i + 1);
            if (!q.card.isConnected) throw new Error('题目已变化，停止自动提交');
            if (q.kind === '简答题') {
                verifyWritten(q, desired);
                return;
            }
            if (q._filledLetters !== desired.join('') || !q.card.isConnected) throw new Error('填答状态已变化，停止自动提交');
            q.options.forEach((o, index) => {
                if (o.input ? Boolean(o.input.checked) !== desired.includes(o.letter) : o.element.outerHTML !== q._filledMarkup[index])
                    throw new Error('选项状态未确认，停止自动提交');
            });
        });
    }
    return { clean, visible, documents, extractQuestions, validateAnswers, applyAnswers, verifyFilled, expectedQuestionCount, writtenField, writtenText, writeAnswer, isCourseImageUrl };
}
module.exports = createQuizCore();
