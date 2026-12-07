function createLearningFlow({ root, core, isActive, onHold, onRelease, onEnter, onReset, onStatus, onNext, onVideo, isVideoTaskComplete = () => false }) {
    const chapterKey = () => {
        const url = new URL(root.defaultView.location.href);
        return [url.origin, url.pathname, ...['courseId', 'clazzid', 'chapterId'].map(name => url.searchParams.get(name) || '')].join('|');
    };
    let key = chapterKey(), pending = false, approved = false, advanced = false, openedAt = 0, loaded = false, failed = false, returning = false;
    let videoTaskComplete = false;
    const tabs = () => [...root.querySelectorAll('.prev_white')].filter(core.visible);
    const label = el => core.clean(el.textContent).replace(/^\d+\s*/, '');
    const tabFor = name => tabs().find(el => label(el) === name);
    const quizTitles = ['章节测验', '学习检测', '章节测试'];
    const quizTab = () => quizTitles.map(tabFor).find(Boolean);
    const isChapterQuiz = title => quizTitles.includes(title);
    function stepTitle() {
        const current = tabs().find(el => el.parentElement?.classList.contains('active') || el.getAttribute('aria-selected') === 'true');
        if (current) return label(current);
        const fallback = root.querySelector('.prev_title');
        return core.clean(fallback?.title || fallback?.textContent);
    }
    function sync() {
        const next = chapterKey();
        if (next === key) return false;
        reset();
        onReset();
        return true;
    }
    function beforeNext(reason = '视频已结束') {
        sync();
        if (!isActive()) return true;
        if (approved) { approved = false; return false; }
        if (advanced) return true;
        const quiz = quizTab();
        if (!quiz) { advanced = true; return false; }
        if (!pending && !advanced) {
            pending = true; openedAt = Date.now();
            onEnter(); onHold(); onStatus(`${reason}，正在打开当前小节的${label(quiz)}…`);
            if (!isChapterQuiz(stepTitle())) quiz.click();
        }
        return true;
    }
    function finishSection(message) {
        pending = false; approved = advanced = true;
        onRelease(); onStatus(message);
        if (onNext() === true) approved = false;
    }
    function advanceDocument(chapterComplete = false) {
        sync();
        if (!isActive() || advanced) return;
        if (chapterComplete) finishSection('目录已确认当前小节完成，进入下一小节。');
        else if (!beforeNext('课件已完成')) finishSection('课件已确认完成，进入下一小节。');
    }
    function completeQuiz() {
        sync();
        if (!isActive() || advanced) return;
        if (pending || videoTaskComplete || !quizTab()) {
            finishSection('当前小节测验已确认完成，进入下一小节。');
        } else if (!returning) {
            // A manually opened quiz only advances when the video task is complete.
            const video = tabFor('视频') || tabFor('安全知识');
            if (!video) return;
            returning = true; onRelease();
            onStatus('测验已完成，返回视频；视频结束后再进入下一小节。');
            video.click(); onVideo();
        }
    }
    function observe({ completed, hasQuestions, busy }) {
        sync();
        if (!isActive()) return false;
        const title = stepTitle();
        const quizPage = isChapterQuiz(title);
        const reviewPage = quizPage || title === '作业';
        if (!reviewPage && !videoTaskComplete) videoTaskComplete = isVideoTaskComplete();
        if (pending || reviewPage) onHold();
        if (completed && (pending || reviewPage) && !busy) { completeQuiz(); return true; }
        if (pending) {
            loaded ||= hasQuestions || completed;
            if (!loaded && Date.now() - openedAt >= 120000) failed = true;
            if (!loaded) onStatus(failed ? '测验加载超时，已停留在当前小节，请检查页面；不会跳过测验。' : '等待当前小节的测验加载，不会跳到下一小节。');
            return true;
        }
        if (returning && !quizPage) returning = false;
        return quizPage;
    }
    function reset() {
        key = chapterKey(); pending = approved = advanced = loaded = failed = returning = videoTaskComplete = false; openedAt = 0;
    }
    return { beforeNext, advanceDocument, completeQuiz, observe, sync, reset, sectionKey: chapterKey, stepTitle,
        isQuizPage: () => {
            const title = stepTitle();
            return isChapterQuiz(title) || title === '作业';
        } };
}
module.exports = createLearningFlow;
