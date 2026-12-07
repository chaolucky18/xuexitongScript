(function () {
    if (window.top !== window || window.__xuexitongDeepSeekReview) return;
    const LOCAL_TOKEN = '__LOCAL_TOKEN__';
    const LOCAL_URL = 'http://127.0.0.1:37841';
    const core = createQuizCore();
    const state = { active: false, epoch: 0, waitingForReview: false, configured: false, busy: false, signature: '', attempted: new Set(), ready: null, completed: false };
    const requests = new Set();
    let scanTimer, healthTimer, watchdogTimer;
    window.__xuexitongDeepSeekReview = state;
    const panel = document.createElement('section');
    panel.id = 'xuexitong-deepseek-review-panel';
    panel.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;width:330px;max-height:55vh;overflow:auto;background:#fff;color:#17212b;border:1px solid #cbd5e1;border-radius:12px;padding:16px;box-shadow:0 8px 32px #0003;font:14px/1.6 system-ui';
    const title = document.createElement('strong');
    title.textContent = 'DeepSeek 答题助手';
    const stopButton = document.createElement('button');
    stopButton.id = 'xuexitong-script-stop';
    stopButton.textContent = '停止脚本';
    stopButton.style.cssText = 'float:right;border:0;border-radius:5px;padding:3px 8px;cursor:pointer';
    stopButton.addEventListener('click', () => { window.__xuexitongPlayerV3?.destroy(); stop(); });
    const startButton = document.createElement('button');
    startButton.id = 'xuexitong-script-start';
    startButton.textContent = '启动脚本';
    startButton.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:2147483647;padding:9px 16px;border:0;border-radius:8px;background:#2563eb;color:#fff;cursor:pointer';
    startButton.addEventListener('click', () => { window.__xuexitongPlayerV3?.run(); });
    startButton.hidden = true;
    document.body.appendChild(startButton);
    const connection = document.createElement('div');
    connection.textContent = '正在连接本机服务…';
    const status = document.createElement('div');
    const result = document.createElement('div');
    const surveySettings = document.createElement('details');
    const surveySummary = document.createElement('summary');
    surveySummary.textContent = '问卷评分设置'; surveySettings.append(surveySummary);
    const surveyEnabled = document.createElement('input'); surveyEnabled.type = 'checkbox';
    const surveyEnabledLabel = document.createElement('label');
    surveyEnabledLabel.append(surveyEnabled, ' 自动填写本课程同类评价'); surveySettings.append(surveyEnabledLabel);
    const scoreInputs = ['知识量', '趣味性', '教师参与', '课程设计'].map(label => {
        const row = document.createElement('label'), select = document.createElement('select');
        for (let score = 1; score <= 5; score++) {
            const option = document.createElement('option'); option.value = String(score); option.textContent = `${score} 分`; select.append(option);
        }
        select.value = '5'; row.style.display = 'block'; row.append(label + ' ', select); surveySettings.append(row);
        return select;
    });
    const surveyCommentLabel = document.createElement('label'), surveyComment = document.createElement('textarea');
    surveyCommentLabel.textContent = '其他建议'; surveyCommentLabel.style.display = 'block';
    surveyComment.value = '暂无建议'; surveyComment.maxLength = 1000; surveyComment.style.width = '100%';
    surveyCommentLabel.append(surveyComment); surveySettings.append(surveyCommentLabel);
    const saveSurvey = document.createElement('button'); saveSurvey.textContent = '保存本课程问卷规则'; surveySettings.append(saveSurvey);
    function surveyRuleKey() {
        const params = new URL(location.href).searchParams;
        return 'xuexitong-survey-v1:' + ['courseId', 'clazzid', 'cpi'].map(name => params.get(name) || '').join(':');
    }
    function surveyRule() {
        try {
            const rule = JSON.parse(localStorage.getItem(surveyRuleKey()) || 'null');
            return rule?.enabled ? rule : null;
        } catch (_) { return null; }
    }
    const savedSurvey = surveyRule();
    if (savedSurvey) {
        surveyEnabled.checked = true;
        scoreInputs.forEach((input, i) => { input.value = String(savedSurvey.scores?.[i] || 5); });
        surveyComment.value = savedSurvey.comment || '';
    }
    saveSurvey.addEventListener('click', () => {
        if (!new URL(location.href).searchParams.get('courseId')) return;
        const rule = {enabled: surveyEnabled.checked, scores: scoreInputs.map(input => Number(input.value)), comment: surveyComment.value.trim()};
        if (rule.enabled && !rule.comment) { status.textContent = '请填写“其他建议”或关闭自动填写。'; return; }
        try { localStorage.setItem(surveyRuleKey(), JSON.stringify(rule)); }
        catch (_) { status.textContent = '无法保存问卷规则，请检查浏览器存储设置。'; return; }
        state.survey?.ruleChanged();
        status.textContent = rule.enabled ? '问卷规则已保存，仅用于本课程中题目和选项相同的章节评价。' : '问卷自动填写已关闭。';
        scan();
    });
    const setup = document.createElement('a');
    setup.href = `${LOCAL_URL}/`;
    setup.target = '_blank'; setup.rel = 'noopener'; setup.textContent = '打开本机配置页';
    setup.style.cssText = 'display:inline-block;margin:8px 0;color:#2563eb';
    const autoLabel = document.createElement('label');
    const auto = document.createElement('input'); auto.type = 'checkbox'; auto.checked = true;
    autoLabel.append(auto, document.createTextNode(' 自动识题作答'));
    const submitLabel = document.createElement('label');
    const autoSubmit = document.createElement('input'); autoSubmit.type = 'checkbox';
    autoSubmit.id = 'xuexitong-ai-auto-submit';
    try { autoSubmit.checked = localStorage.getItem('xuexitong-ai-auto-submit') !== 'false'; }
    catch (_) { autoSubmit.checked = true; }
    submitLabel.append(autoSubmit, document.createTextNode(' 答案校验后自动提交'));
    const watchdogLabel = document.createElement('label');
    const watchdogEnabled = document.createElement('input');
    watchdogEnabled.type = 'checkbox'; watchdogEnabled.checked = true;
    try { watchdogEnabled.checked = localStorage.getItem('xuexitong-watchdog-enabled') !== 'false'; } catch (_) {}
    watchdogLabel.append(watchdogEnabled, ' 自动恢复卡住的步骤');
    const watchdogStatus = document.createElement('div');
    watchdogStatus.id = 'xuexitong-watchdog-status';
    const deferredDetails = document.createElement('details');
    const deferredSummary = document.createElement('summary');
    const deferredList = document.createElement('div');
    deferredDetails.append(deferredSummary, deferredList);
    const resumeRecovery = document.createElement('button');
    resumeRecovery.textContent = '继续尝试恢复'; resumeRecovery.hidden = true;
    const button = document.createElement('button');
    button.textContent = '重新识别并作答';
    button.style.cssText = 'display:block;width:100%;padding:9px;margin-top:10px;border:0;border-radius:7px;background:#2563eb;color:white;cursor:pointer;font:inherit';
    panel.append(title, stopButton, connection, setup, document.createElement('br'), autoLabel, document.createElement('br'), submitLabel, document.createElement('br'), watchdogLabel, surveySettings, status, result,
        watchdogStatus, deferredDetails, resumeRecovery, button);
    panel.hidden = true;
    document.body.appendChild(panel);
    let submission, continuedInline, currentVideo;
    let watchdog;
    let playedVideos = new WeakSet();
    function clearChapter() {
        state.ready = null; state.signature = ''; state.completed = false;
        continuedInline = currentVideo = null;
        playedVideos = new WeakSet();
        result.replaceChildren(); status.textContent = ''; state.waitingForReview = false;
        state.lineRecovery?.reset();
        state.survey?.reset();
    }
    const resumeVideo = () => {
        const app = window.__xuexitongPlayerV3;
        if (app) { app._nextUnitPending = false; app._tryTimes = 0; app._videoEl = null; app.play(); }
    };
    const navigation = typeof createSectionNavigation === 'function' ? createSectionNavigation({
        root: document, core, isActive: () => state.active,
        onStatus: message => { status.textContent = message; }, onVideo: resumeVideo,
        onFallback: () => { if (!watchdogEnabled.checked || !watchdog?.finishCourse()) window.__xuexitongPlayerV3?.nextUnit(); },
    }) : null;
    const lineRecovery = typeof createVideoLineRecovery === 'function' ? createVideoLineRecovery({
        root: document, core, isActive: () => state.active, getVideo: () => state.findVideo(),
        onStatus: message => { status.textContent = message; },
    }) : null;
    const flow = createLearningFlow({ root: document, core, isActive: () => state.active,
        onHold: () => { state.waitingForReview = true; holdPlayback(); },
        onRelease: () => { state.waitingForReview = false; },
        onEnter: clearChapter, onReset: changeChapter,
        isVideoTaskComplete: () => {
            const entries = videoEntries();
            return entries.length > 0 && entries.every(entry => entry.complete);
        },
        onStatus: message => { status.textContent = message; },
        onNext: advanceSection,
        onVideo: () => {
            const app = window.__xuexitongPlayerV3;
            if (app) { app._videoEl = null; app.play(); }
        },
    });
    const videoSelector = 'video#video_html5_api, video[id*="video_html5"]';
    function videoEntries() {
        const docs = core.documents(document);
        const frames = docs.flatMap(doc => [...doc.querySelectorAll('iframe.ans-insertvideo-online')])
            .filter(core.visible);
        const byFrame = new Map(frames.map(frame => [frame, {
            frame, video: null, complete: Boolean(frame.closest('.ans-attach-ct.ans-job-finished')),
        }]));
        const entries = [...byFrame.values()];
        for (const doc of docs) {
            const frame = doc.defaultView?.frameElement;
            const videos = [...doc.querySelectorAll(videoSelector)].filter(core.visible);
            if (!videos.length) continue;
            let wrapper = frame;
            while (wrapper && !byFrame.has(wrapper)) wrapper = wrapper.ownerDocument.defaultView?.frameElement;
            if (wrapper) {
                byFrame.get(wrapper).video ||= videos[0];
            } else {
                for (const video of videos) entries.push({ video, frame,
                    complete: Boolean((frame || video).closest('.ans-attach-ct.ans-job-finished')) });
            }
        }
        return entries;
    }
    const needsVideo = ({video, complete}) => !complete && (!video || (!video.ended && !playedVideos.has(video)));
    state.hasVideoFrames = () => videoEntries().length > 0;
    state.findVideo = () => {
        const entries = videoEntries();
        if (currentVideo && entries.some(entry => entry.video === currentVideo)) return currentVideo;
        const target = entries.find(needsVideo) || entries[0];
        currentVideo = target?.video || null;
        return currentVideo;
    };
    state.advanceVideo = video => {
        playedVideos.add(video);
        const target = videoEntries().find(needsVideo);
        if (!target) return false;
        currentVideo = target.video || null;
        lineRecovery?.reset();
        target.frame?.scrollIntoView?.({ block: 'center' });
        resumeVideo();
        return true;
    };
    const documentScrollTimes = new WeakMap();
    const scrollRange = element => element.scrollHeight - element.clientHeight;
    const documentFrames = () => core.documents(document).flatMap(doc =>
        [...doc.querySelectorAll('iframe.insertdoc-online-pdf, iframe.insertdoc-online-ppt')]).filter(core.visible);
    function documentScroller(frame) {
        if (!frame.contentDocument) return null;
        const docs = core.documents(frame.contentDocument);
        const scrollable = docs.flatMap(doc =>
            [doc.querySelector('#viewerContainer'), doc.scrollingElement])
            .filter(el => el && el.clientHeight > 0 && scrollRange(el) > 0)
            .sort((a, b) => scrollRange(b) - scrollRange(a))[0];
        if (scrollable) return scrollable;
        let pageCount = 1;
        try { pageCount = Math.max(1, Number(JSON.parse(frame.getAttribute('data') || '{}').pagenum) || 1); }
        catch (_) { /* Unknown page count still requires a decoded page. */ }
        for (const doc of docs) {
            if ([...doc.querySelectorAll('iframe')].some(core.visible)) continue;
            const scroller = doc.querySelector('#viewerContainer') || doc.scrollingElement;
            if (!scroller || scroller.clientHeight <= 0) continue;
            // Reader toolbar icons do not establish that a document page loaded.
            const pageImages = [...doc.querySelectorAll('img')].filter(img => core.visible(img) && img.complete &&
                img.naturalWidth >= 200 && img.naturalHeight >= 200 &&
                !img.closest('button,a,nav,.toolbar,#toolbarContainer'));
            const renderedPages = [...doc.querySelectorAll('.page[data-loaded="true"]')]
                .filter(page => core.visible(page) && page.querySelector('canvas'));
            if (pageImages.length >= pageCount || renderedPages.length >= pageCount) return scroller;
        }
        return null;
    }
    function isSupplementalDocument(frame) {
        try {
            const metadata = JSON.parse(frame.getAttribute('data') || '{}');
            const attachments = frame.ownerDocument.defaultView?.mArg?.attachments;
            if (!metadata.objectid || !Array.isArray(attachments)) return false;
            const attachment = attachments.find(item => item.type === 'document' &&
                item.property?.objectid === metadata.objectid);
            // The editor's _jobid can exist on supplemental materials. The
            // course task registration supplies jobid for required documents.
            return Boolean(attachment && !attachment.jobid && attachment.job !== true && attachment.isJob !== true);
        } catch (_) {
            return false;
        }
    }
    function handleDocumentStep() {
        if (!state.active || flow.isQuizPage() || state.findVideo()) return false;
        const frames = documentFrames();
        if (!frames.length) return false;

        const chapterId = new URL(location.href).searchParams.get('chapterId');
        const currentChapter = document.getElementById(`cur${chapterId}`);
        const chapterComplete = currentChapter?.matches('#coursetree .posCatalog_active') &&
            Boolean(currentChapter.querySelector(':scope > .icon_Completed'));
        const pendingViewers = frames.filter(frame => !frame.closest('.ans-attach-ct.ans-job-finished'))
            .map(frame => ({ frame, scroller: documentScroller(frame), supplemental: isSupplementalDocument(frame) }));
        const pendingIndex = pendingViewers.findIndex(({scroller, supplemental}) =>
            !scroller || scroller.scrollTop < scrollRange(scroller) - 1 || (!chapterComplete && !supplemental));
        if (chapterComplete && pendingIndex === -1) {
            flow.advanceDocument(true);
            return true;
        }
        if (pendingIndex === -1) {
            const cardDocs = new Set(frames.map(frame => frame.ownerDocument));
            const settledCards = new Set(frames.map(frame => frame.closest('.ans-attach-ct')));
            const otherTasksPending = [...cardDocs].some(doc =>
                [...doc.querySelectorAll('.ans-attach-ct:not(.ans-job-finished)')]
                    .some(card => !settledCards.has(card) && core.visible(card)));
            if (otherTasksPending) status.textContent = '课件已完成，等待本页其他任务点完成。';
            else flow.advanceDocument();
            return true;
        }

        const { frame, scroller } = pendingViewers[pendingIndex];
        const label = frame.classList.contains('insertdoc-online-ppt') ? 'PPT' : 'PDF';
        if (!scroller) {
            status.textContent = `正在等待 ${label} 课件加载并确认完成。`;
            return true;
        }
        const bottom = scrollRange(scroller);
        const now = Date.now();
        if (scroller.scrollTop < bottom - 1 && now - (documentScrollTimes.get(scroller) ?? -Infinity) >= 1500) {
            documentScrollTimes.set(scroller, now);
            scroller.scrollTop = Math.min(bottom, scroller.scrollTop + Math.floor(scroller.clientHeight * 0.85));
        }
        status.textContent = !chapterComplete && scroller.scrollTop >= bottom - 1
            ? `${label} 已翻到末尾，等待学习通确认完成。`
            : `正在翻阅 ${label} 课件。`;
        return true;
    }
    state.handleDocumentStep = handleDocumentStep;
    const survey = typeof createSurveyFlow === 'function' ? createSurveyFlow({
        root: document, core, isActive: () => state.active, getRule: surveyRule,
        isAutoSubmit: () => autoSubmit.checked,
        onHold: () => { state.waitingForReview = true; holdPlayback(); },
        onStatus: message => { status.textContent = message; },
        onComplete: () => { state.waitingForReview = false; advanceSection(); },
        submissionGuard: {
            pending: () => submission?.hasUnconfirmedSubmission() || false,
            begin: () => submission?.recordSubmission(),
            confirm: () => submission?.confirmSubmission(),
        },
    }) : null;
    state.survey = survey;
    state.beforeNext = () => state.recoveryHalted || submission?.hasUnconfirmedSubmission() ||
        survey?.beforeNext() || flow.beforeNext();
    state.canRecover = () => watchdogEnabled.checked && !state.recoveryHalted;
    state.isSurveyPage = () => survey?.present() || false;
    state.isQuizPage = flow.isQuizPage; state.stepTitle = flow.stepTitle;
    state.lineRecovery = lineRecovery;
    state.recoverVideoLine = () => lineRecovery?.observe() || false;
    function changeChapter() {
        state.epoch++;
        for (const controller of requests) controller.abort();
        requests.clear();
        state.busy = false; state.operation = ''; button.disabled = false;
        resetSubmissionHelper(); clearChapter();
    }
    function resetSubmissionHelper() {
        const epoch = state.epoch;
        submission = createSubmissionHelper({ root: document, core,
            isEnabled: () => state.active && state.epoch === epoch && autoSubmit.checked,
            onRetry: retryInlineMulti,
            onStatus: message => { if (state.active && state.epoch === epoch) status.textContent = message; } });
    }
    function start() {
        if (state.active) return;
        state.active = true; state.epoch++; state.recoveryHalted = false;
        resumeRecovery.hidden = true;
        if (watchdog?.isHalted()) watchdog.resume();
        navigation?.reset(); flow.reset(); lineRecovery?.reset(); clearChapter();
        resetSubmissionHelper();
        state.attempted.clear(); state.signature = ''; state.completed = false;
        panel.hidden = false; startButton.hidden = true;
        scan(); health();
        scanTimer = setInterval(scan, 1500);
        healthTimer = setInterval(health, 10000);
        watchdogTimer = setInterval(() => watchdog?.observe(), 5000);
    }
    function stop() {
        state.active = false; state.epoch++;
        navigation?.reset(); flow.reset(); lineRecovery?.reset();
        clearInterval(scanTimer); clearInterval(healthTimer); clearInterval(watchdogTimer);
        for (const controller of requests) controller.abort();
        requests.clear();
        state.busy = false; state.operation = ''; state.ready = null; state.waitingForReview = false;
        button.disabled = false; result.replaceChildren(); status.textContent = '';
        panel.hidden = true; startButton.hidden = false;
    }
    state.start = start; state.stop = stop;
    function questionsNow() {
        const activeVideoDoc = state.findVideo()?.ownerDocument;
        return core.extractQuestions(document).filter(q => !panel.contains(q.card) &&
            (!q.card.closest('.ans-videoquiz') || q.doc === activeVideoDoc));
    }
    function signature(questions) {
        return JSON.stringify([flow.sectionKey(), questions.map(q => [q.kind, q.title, q.images, q.maskedTitle,
            q.options.map(o => [o.letter, o.text, o.images, o.masked])])]);
    }
    function holdPlayback() {
        const app = window.__xuexitongPlayerV3;
        if (app) { app._isPlaying = false; app._clearCheckInterval(); }
        for (const doc of core.documents(document)) for (const video of doc.querySelectorAll('video')) {
            if (!video.paused) video.pause();
        }
    }
    async function localRequest(path, options = {}) {
        const controller = new AbortController();
        requests.add(controller);
        try {
        const response = await fetch(`${LOCAL_URL}${path}`, { ...options,
            headers: { 'X-Xuexitong-Token': LOCAL_TOKEN, ...(options.headers || {}) },
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(path === '/answer' ? 135000 : 4000)]),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || `本机服务 HTTP ${response.status}`);
        return data;
        } finally { requests.delete(controller); }
    }
    async function health() {
        if (!state.active) return;
        const epoch = state.epoch;
        try {
            const data = await localRequest('/health');
            if (!state.active || epoch !== state.epoch) return;
            state.configured = data.configured;
            connection.textContent = data.configured ? '已连接 DeepSeek · deepseek-flash' : '本机服务已连接，等待你输入 API Key';
            connection.style.color = data.configured ? '#047857' : '#92400e';
        } catch (_) {
            if (!state.active || epoch !== state.epoch) return;
            state.configured = false;
            connection.textContent = '本机服务未连接：请启动服务；如有提示，允许课程页访问本机网络';
            connection.style.color = '#b45309';
        }
        scan();
    }
    function questionPayload(q, index) {
        return {id: index + 1, type: q.kind, question: q.title,
            ...(q.images.length ? {images: q.images} : {}),
            options: q.options.map(option => ({letter: option.letter, text: option.text,
                ...(option.images.length ? {images: option.images} : {})}))};
    }
    async function decodedQuestions(questions) {
        const fields = questions.flatMap(q => [q.maskedTitle ? q.title : '',
            ...q.options.filter(o => o.masked).map(o => o.text)]).join('');
        if (!fields) return questions;
        const doc = questions[0].doc;
        const style = [...doc.querySelectorAll('style')].find(item => /@font-face\s*\{[^}]*font-cxsecret/i.test(item.textContent));
        const font = style?.textContent.match(/font-cxsecret[^}]*?base64,([a-z0-9+/=]+)/i)?.[1];
        if (!font) throw new Error('题目字体尚未加载，无法读取完整题目。');
        const characters = [...new Set(fields)].join('');
        const { mapping } = await localRequest('/decode-font', {method: 'POST',
            headers: {'Content-Type': 'application/json'}, body: JSON.stringify({font, characters})});
        const decode = value => [...value].map(character => mapping[character] ?? character).join('');
        return questions.map(q => ({...q, title: q.maskedTitle ? decode(q.title) : q.title,
            options: q.options.map(o => o.masked ? {...o, text: decode(o.text)} : o)}));
    }
    async function retryInlineMulti(question, rejected) {
        if (!state.active || !auto.checked || !autoSubmit.checked || !state.configured) {
            throw new Error('多选题复核需要连接 DeepSeek 并开启自动作答、自动提交');
        }
        const epoch = state.epoch, chapter = flow.sectionKey();
        const expected = signature([question]);
        const [decoded] = await decodedQuestions([question]);
        const payload = questionPayload(decoded, 0);
        const feedback = '平台已判错以下答案组合：' + rejected.map(letters => letters.join('、')).join('；') +
            '。多选题可能所有选项都正确，请逐项核对，不要默认只选两项。给出不同的完整答案组合。';
        if (decoded.title.length + feedback.length + 1 > 500) {
            throw new Error('多选题题干过长，无法完整附加判错反馈，请手动核对');
        }
        payload.question = decoded.title + '\n' + feedback;
        state.operation = 'answer';
        try {
            const data = await localRequest('/answer', {method: 'POST',
                headers: {'Content-Type': 'application/json'}, body: JSON.stringify({questions: [payload]})});
            if (!state.active || !auto.checked || !autoSubmit.checked || epoch !== state.epoch || chapter !== flow.sectionKey() ||
                signature(questionsNow()) !== expected) throw new Error('题目已切换，已取消多选题重答');
            const validated = core.validateAnswers([question], data.answers);
            const row = document.createElement('p');
            row.textContent = `多选题重答建议：${validated.get(1).join('、')} · ${question.title}`;
            result.replaceChildren(row);
            return data.answers;
        } finally { if (state.active && epoch === state.epoch) state.operation = 'submit'; }
    }
    async function answer(questions, key, rejectedAnswer = null) {
        if (!state.active || state.busy) return;
        const doc = questions[0].doc;
        const expected = core.expectedQuestionCount(doc);
        if (expected !== null && expected !== questions.length) {
            status.textContent = `页面有 ${expected} 题，只识别到 ${questions.length} 题，正在等待题目加载。`;
            return;
        }
        if (questions.some(q => q.doc !== doc)) {
            status.textContent = '题目来自多个框架，正在等待当前测验加载。';
            return;
        }
        const draftFor = q => q.kind === '简答题' ? core.writtenText(q) : '';
        let drafts;
        try { drafts = questions.map(draftFor); }
        catch (error) { status.textContent = error.message; return; }
        const images = questions.flatMap(q => [...q.images, ...q.options.flatMap(o => o.images)]);
        if (images.length > 40 || images.some(url => !core.isCourseImageUrl(url))) {
            status.textContent = '有题目图片尚未加载或来源无法识别，请核对后手动处理。';
            return;
        }
        const epoch = state.epoch;
        const chapter = flow.sectionKey();
        if (submission.hasUnconfirmedSubmission()) {
            status.textContent = '上次提交结果尚未确认，请核对平台结果后继续。'; return;
        }
        state.busy = true; state.operation = 'answer'; state.attempted.add(key); button.disabled = true;
        status.textContent = rejectedAnswer ? '检测到已判错的随堂题，正在重试…'
            : `已识别 ${questions.length} 题，DeepSeek 正在作答…`;
        result.replaceChildren();
        try {
            const decoded = await decodedQuestions(questions);
            if (!state.active || epoch !== state.epoch || chapter !== flow.sectionKey()) return;
            const unanswered = decoded.filter((q, i) => !drafts[i]);
            const payload = unanswered.map(questionPayload);
            const generated = rejectedAnswer || (payload.length ? (await localRequest('/answer', {
                method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({questions: payload}),
            })).answers : []);
            if (!state.active || epoch !== state.epoch || chapter !== flow.sectionKey()) return;
            const current = questionsNow();
            if (signature(current) !== key || current.some((q, i) => q.card !== questions[i].card)) {
                throw new Error('题目已经切换，未填入旧题答案');
            }
            if (current.some((q, i) => draftFor(q) !== drafts[i])) throw new Error('简答题已被编辑，请重新识别并作答');
            core.validateAnswers(unanswered, generated);
            const byId = new Map(generated.map(answer => [answer.id, answer]));
            let nextId = 1;
            const answers = current.map((_, i) => drafts[i] ? {id: i + 1, text: drafts[i]} :
                {...byId.get(nextId++), id: i + 1});
            const validated = core.validateAnswers(current, answers);
            core.applyAnswers(current, answers);
            for (let i = 0; i < current.length; i++) {
                const row = document.createElement('p');
                row.style.margin = '6px 0';
                const value = validated.get(i + 1);
                row.textContent = `第 ${i + 1} 题：${Array.isArray(value) ? value.join('、') : value} · ${decoded[i].title}`;
                result.appendChild(row);
            }
            state.ready = { questions: current, answers, key, retryRejected: Boolean(rejectedAnswer) };
            if (autoSubmit.checked) await submitReady();
            else status.textContent = '答案已填入，请核对后点击课程页面的“提交”。';
        } catch (error) { if (state.active && epoch === state.epoch) status.textContent = `已停止：${error.message}`; }
        finally { if (epoch === state.epoch) { state.busy = false; state.operation = ''; button.disabled = false; } }
    }
    async function submitReady() {
        if (!state.active || !state.ready || !autoSubmit.checked) return;
        if (resumeInline()) return;
        const epoch = state.epoch;
        const chapter = flow.sectionKey();
        const { questions, answers, key, retryRejected } = state.ready;
        const sameQuestions = () => {
            const current = questionsNow();
            return signature(current) === key && current.every((q, i) => q.card === questions[i].card);
        };
        if (!sameQuestions()) throw new Error('题目已变化，停止自动提交');
        state.operation = 'submit';
        const outcome = await submission.submit(questions, answers, key,
            () => state.active && epoch === state.epoch && chapter === flow.sectionKey(), retryRejected, sameQuestions);
        if (!state.active || epoch !== state.epoch || chapter !== flow.sectionKey()) return;
        if (!outcome) return;
        if (outcome === 'inline-continue') { resumeInline(); return; }
        state.ready = null;
        state.completed = true;
        state.waitingForReview = false;
        status.textContent = outcome === 'assignment' ? '作业已确认完成，继续下一节。'
            : outcome === 'chapter' ? '平台已确认提交结果，继续下一节。' : '随堂题已提交，继续播放。';
        if (outcome === 'chapter' || outcome === 'assignment') flow.completeQuiz();
        else window.__xuexitongPlayerV3?.play();
    }
    function resumeInline() {
        const activeVideoDoc = state.findVideo()?.ownerDocument;
        const link = activeVideoDoc && submission.inlineContinue([activeVideoDoc]);
        if (!link) { continuedInline = null; return false; }
        if (link !== continuedInline) {
            continuedInline = link;
            result.replaceChildren();
            state.ready = null;
            state.completed = true;
            state.waitingForReview = false;
            status.textContent = '随堂题已答对，继续播放当前视频。';
            link.click();
        }
        return true;
    }
    function scan() {
        if (!state.active || state.recoveryHalted) return;
        try {
            if (state.recoverVideoLine()) return;
            const chapterChanged = flow.sync();
            navigation?.observe();
            if (chapterChanged) return;
            if (survey?.observe()) return;
            if (!state.busy && resumeInline()) return;
            const questions = questionsNow();
            const completed = submission.completed();
            const waitingForQuiz = flow.observe({ completed, hasQuestions: questions.length > 0, busy: state.busy });
            if (completed) {
                state.waitingForReview = false;
                if (!state.busy && !waitingForQuiz) status.textContent = '当前测验已完成。';
                return;
            }
            if (!questions.length) {
                if (waitingForQuiz || handleDocumentStep()) return;
                if (state.waitingForReview && !state.busy) {
                    state.waitingForReview = false;
                    window.__xuexitongPlayerV3?.play();
                }
                if (!state.busy && !state.completed) status.textContent = '等待课程页出现题目。';
                return;
            }
            state.waitingForReview = true; holdPlayback();
            const key = signature(questions);
            if (state.signature !== key) {
                state.signature = key; state.ready = null; state.completed = false; result.replaceChildren();
                status.textContent = `已识别 ${questions.length} 题，等待 DeepSeek 连接。`;
            }
            if (questions.length > 30) { status.textContent = '题量超过 30，请分批手动处理。'; return; }
            if (auto.checked && !state.busy && !state.attempted.has(key)) {
                const rejectedAnswer = autoSubmit.checked ? submission.rejectedInlineAnswer(questions) : null;
                if (rejectedAnswer || state.configured) answer(questions, key, rejectedAnswer);
            }
        } catch (error) { status.textContent = `识题停止：${error.message}`; }
    }
    state.scan = scan;
    button.addEventListener('click', async () => {
        await health();
        if (!state.active || !state.configured || state.busy) return;
        if (submission.completed()) { status.textContent = '当前测验已完成，不再重复作答。'; return; }
        const questions = questionsNow();
        if (questions.length && questions.length <= 30) {
            const rejected = autoSubmit.checked ? submission.rejectedInlineAnswer(questions) : null;
            answer(questions, signature(questions), rejected);
        }
    });
    auto.addEventListener('change', scan);
    autoSubmit.addEventListener('change', async () => {
        try { localStorage.setItem('xuexitong-ai-auto-submit', String(autoSubmit.checked)); } catch (_) {}
        if (!state.active || !autoSubmit.checked || !state.ready || state.busy) return;
        const epoch = state.epoch;
        state.busy = true; button.disabled = true;
        try { await submitReady(); } catch (error) { if (state.active && epoch === state.epoch) status.textContent = `已停止：${error.message}`; }
        finally { if (epoch === state.epoch) { state.busy = false; state.operation = ''; button.disabled = false; } }
    });
    function advanceSection() {
        if (watchdogEnabled.checked && watchdog?.isReviewing()) return watchdog.finishCourse();
        if (navigation) { navigation.start({supersedeArrived: true}); return true; }
        window.__xuexitongPlayerV3?.nextUnit();
    }
    function progressSnapshot() {
        const chapter = new URL(location.href).searchParams.get('chapterId');
        const questions = questionsNow();
        const resultConfirmed = submission?.completed() || false;
        let blocked = '';
        if (!auto.checked || !autoSubmit.checked) blocked = '人工检查模式已开启，自动恢复正在等待你的操作。';
        else if (submission?.hasUnconfirmedSubmission()) blocked = '提交结果尚未确认，请核对平台结果；待补记录会继续保留。';
        else if (!resultConfirmed && !state.busy && !state.ready && questions.some(q => {
            if (q.kind !== '简答题') return false;
            try { return Boolean(core.writtenText(q)); } catch (_) { return false; }
        })) blocked = '简答题已有草稿，答题卡住时会保留草稿。';
        else if (questions.length && !state.configured) blocked = '答题需要连接本机 DeepSeek 服务，请在本机配置页检查。';
        else if (survey?.present() && !surveyRule()) blocked = '请先保存本课程问卷评分规则，自动恢复正在等待配置。';
        else if (!survey?.present() && core.documents(document).some(doc =>
            [...doc.querySelectorAll('textarea,input[type="text"],input:not([type])')]
                .some(input => !panel.contains(input) && core.visible(input) && input.value?.trim()))) {
            blocked = '页面有待核对的文字输入，请处理后继续自动恢复。';
        }
        else if (core.documents(document).some(doc =>
            [...doc.querySelectorAll('input[type="password"],iframe[src*="captcha"],.yidun_popup')]
                .some(core.visible))) blocked = '页面需要登录或验证，请完成后继续。';
        const base = {chapter, blocked, resultConfirmed, phase: 'loading', token: 'page', position: 0};
        const target = navigation?.target();
        if (target && target !== chapter) return {...base, phase: 'navigation', token: target};
        if (state.operation || questions.length) return {...base,
            phase: state.operation || 'answer', token: signature(questions)};
        const video = state.findVideo();
        if (video) return {...base, phase: 'video',
            token: String(videoEntries().findIndex(entry => entry.video === video)),
            position: Math.floor(video.currentTime || 0)};
        const readers = documentFrames().map((frame, index) => ({scroller: documentScroller(frame), index}));
        const reader = readers.find(({scroller}) => scroller && scroller.scrollTop < scrollRange(scroller) - 1) || readers[0];
        if (reader?.scroller) return {...base,
            phase: reader.scroller.scrollTop >= scrollRange(reader.scroller) - 1 ? 'documentEnd' : 'document',
            token: String(reader.index), position: Math.floor(reader.scroller.scrollTop)};
        if (target) return {...base, phase: 'navigation', token: target};
        return base;
    }
    function recoverStep(step, sample) {
        if (!state.active || state.recoveryHalted || submission?.hasUnconfirmedSubmission()) return;
        if (sample.phase === 'video') {
            const video = state.findVideo();
            if (video?.ended) {
                if (!state.advanceVideo(video)) window.__xuexitongPlayerV3?.nextUnit();
            } else if (step === 1 || !state.recoverVideoLine()) resumeVideo();
        } else if (sample.phase === 'answer') {
            if (!state.busy && state.configured) {
                state.ready = null; resetSubmissionHelper();
                state.attempted.delete(signature(questionsNow())); scan();
            }
            health();
        } else if (sample.phase === 'navigation') navigation?.retry();
        else {
            state.handleDocumentStep();
            if (sample.phase === 'loading') resumeVideo();
            scan();
        }
    }
    if (typeof createProgressWatchdog === 'function') {
        const params = new URL(location.href).searchParams;
        watchdog = createProgressWatchdog({
            scope: ['courseId', 'clazzid', 'cpi'].map(name => params.get(name) || '').join(':'),
            storage: {getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value)},
            session: {getItem: key => sessionStorage.getItem(key), setItem: (key, value) => sessionStorage.setItem(key, value)},
            isActive: () => state.active && watchdogEnabled.checked,
            snapshot: progressSnapshot,
            sections: () => (navigation?.sections() || []).map(node => ({
                id: node.id.replace(/^cur/, ''), title: core.clean(node.querySelector('.posCatalog_name')?.textContent),
                complete: Boolean(node.querySelector(':scope > .icon_Completed')),
            })).filter(item => item.id),
            recover: recoverStep,
            reload: () => {
                if (!submission?.hasUnconfirmedSubmission()) location.reload();
            },
            navigate: targetId => {
                if (submission?.hasUnconfirmedSubmission()) return false;
                holdPlayback(); changeChapter();
                navigation?.reset();
                return navigation?.start({targetId}) || false;
            },
            onStatus: message => { watchdogStatus.textContent = message; },
            onChange: queue => {
                deferredSummary.textContent = `待补章节（${queue.length}）`;
                const rows = queue.map(item => {
                    const row = document.createElement('p');
                    row.textContent = `${item.title} · ${item.reason} · 已回补 ${item.attempts}/2 次`;
                    return row;
                });
                deferredList.replaceChildren(...rows);
            },
            onHalt: () => {
                state.recoveryHalted = true; state.waitingForReview = true;
                resumeRecovery.hidden = false; holdPlayback();
            },
        });
        state.watchdog = watchdog;
        state.finishCourse = () => watchdogEnabled.checked ? watchdog.finishCourse() : false;
        watchdogEnabled.addEventListener('change', () => {
            try { localStorage.setItem('xuexitong-watchdog-enabled', String(watchdogEnabled.checked)); } catch (_) {}
            if (watchdogEnabled.checked) watchdog.resume();
        });
        resumeRecovery.addEventListener('click', () => {
            state.recoveryHalted = false; state.waitingForReview = false; resumeRecovery.hidden = true;
            watchdog.resume(); resumeVideo(); scan();
        });
    } else deferredSummary.textContent = '待补章节（0）';
    window.addEventListener('pagehide', stop, { once: true });
    if (window.__xuexitongPlayerV3?._scriptRunning) start();
})();
