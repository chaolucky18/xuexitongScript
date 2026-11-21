function createProgressWatchdog({storage, session, scope, isActive, snapshot, sections,
    recover, reload, navigate, onStatus, onChange, onHalt, now = Date.now}) {
    const key = `xuexitong-watchdog-v1:${scope}`;
    const timeouts = {video: 60000, document: 60000, documentEnd: 30000,
        answer: 150000, submit: 120000, navigation: 30000, loading: 60000};
    let lastTick = 0, routing = null, halted = false, awaitingCompletion = null;
    function read(store, name, fallback) {
        try { return JSON.parse(store.getItem(name)) || fallback; }
        catch (_) { return fallback; }
    }
    function data() {
        const value = read(storage, key, {});
        return {queue: Array.isArray(value.queue) ? value.queue.filter(item =>
            typeof item.id === 'string' && Number.isInteger(item.attempts) && item.attempts >= 0) : [],
            streak: Number(value.streak) || 0, reviewing: value.reviewing === true, completedCount: Number(value.completedCount) || 0};
    }
    function halt(message) {
        halted = true;
        onStatus(message);
        onHalt();
    }
    function save(store, name, value) {
        try { store.setItem(name, JSON.stringify(value)); return true; }
        catch (_) { halt('无法保存恢复记录，请检查浏览器存储后继续。'); return false; }
    }
    function reconcile() {
        const state = data();
        const completed = new Set(sections().filter(item => item.complete).map(item => item.id));
        const queue = state.queue.filter(item => !completed.has(item.id));
        if (queue.length !== state.queue.length || completed.size > state.completedCount) {
            state.queue = queue; state.streak = 0;
            state.completedCount = Math.max(completed.size, state.completedCount);
            save(storage, key, state);
        }
        onChange(state.queue);
        return state;
    }
    function go(id) {
        if (routing === id) return true;
        routing = id;
        if (navigate(id)) return true;
        routing = null;
        halt('目录目标暂时不可用，待补记录已保留，请检查课程目录。');
        return false;
    }
    function finishCourse() {
        if (!isActive() || halted) return true;
        const state = reconcile();
        if (!state.queue.length) {
            if (!state.reviewing) return false;
            halt('待补章节已由学习通确认完成。');
            return true;
        }
        if (state.streak >= 3) {
            halt('连续 3 节恢复失败，请检查网络或课程页面。待补记录已保留。');
            return true;
        }
        if (routing) return true;
        const current = snapshot();
        if (state.reviewing && current.resultConfirmed && state.queue.some(item => item.id === current.chapter)) {
            if (awaitingCompletion?.id !== current.chapter) {
                awaitingCompletion = {id: current.chapter, at: now()};
            }
            if (now() - awaitingCompletion.at >= 30000) {
                halt('本节成绩已确认，但目录仍显示未完成，请核对剩余任务。待补记录已保留。');
            } else onStatus('本节成绩已确认，正在等待学习通更新目录…');
            return true;
        }
        awaitingCompletion = null;
        const target = state.queue.find(item => item.attempts < 2);
        if (!target) {
            halt('待补章节已达到回补次数上限，请查看待补列表处理。');
            return true;
        }
        target.attempts++;
        state.reviewing = true;
        if (!save(storage, key, state)) return true;
        if (!save(session, `${key}:${target.id}`, {at: now(), actionAt: now(), step: 0, values: {}, seenAt: now()})) return true;
        onChange(state.queue);
        onStatus(`正在回补「${target.title}」（${target.attempts}/2）…`);
        if (target.id === snapshot().chapter) { routing = target.id; reload(); }
        else go(target.id);
        return true;
    }
    function observe() {
        if (!isActive()) return;
        const state = reconcile();
        if (halted) return;
        const sample = snapshot(), time = now();
        if (!sample.chapter) return;
        if (routing === sample.chapter) routing = null;
        if (awaitingCompletion) { finishCourse(); return; }
        const trackKey = `${key}:${sample.chapter}`;
        const track = read(session, trackKey, {at: time, actionAt: time, step: 0, values: {}});
        // An unobserved interval can be system sleep or browser suspension.
        // Exclude that time rather than immediately skipping on wake.
        const observedAt = lastTick || track.seenAt;
        if (observedAt && time - observedAt > 30000) {
            track.at += time - observedAt;
            track.actionAt += time - observedAt;
        }
        lastTick = track.seenAt = time;
        const token = `${sample.phase}:${sample.token || ''}`;
        const position = Number(sample.position) || 0;
        if (!(token in track.values) || position > track.values[token]) {
            track.values[token] = position;
            // Loading after a reload is not evidence that the stalled task moved.
            if (sample.phase !== 'loading') {
                track.at = track.actionAt = time; track.step = 0;
                onStatus('自动恢复已开启，正在监控实际学习进度。');
            }
        }
        if (sample.blocked) {
            track.at = track.actionAt = time;
            onStatus(sample.blocked);
            save(session, trackKey, track);
            return;
        }
        const timeout = timeouts[sample.phase] || 60000;
        if (time - track.actionAt < timeout) { save(session, trackKey, track); return; }
        if (time - track.at >= 300000) {
            if (!state.queue.some(item => item.id === sample.chapter)) {
                const section = sections().find(item => item.id === sample.chapter);
                state.queue.push({id: sample.chapter, title: section?.title || sample.chapter,
                    reason: `${({video: '视频', document: '文档阅读', documentEnd: '文档完成确认',
                        answer: '答题', submit: '提交确认', navigation: '章节跳转', loading: '页面加载'})[sample.phase] || '当前步骤'}连续 5 分钟没有进展`, attempts: 0});
            }
            state.streak++;
            if (!save(storage, key, state)) return;
            onChange(state.queue);
            track.at = track.actionAt = time;
            if (!save(session, trackKey, track)) return;
            if (state.streak >= 3) {
                halt('连续 3 节恢复失败，请检查网络或课程页面。待补记录已保留。'); return;
            }
            onStatus('当前节已加入待补列表，继续后续章节。');
            const all = sections(), index = all.findIndex(item => item.id === sample.chapter);
            if (state.reviewing || index < 0 || !all[index + 1]) finishCourse();
            else go(all[index + 1].id);
            return;
        }
        track.actionAt = time;
        track.step++;
        if (!save(session, trackKey, track)) return;
        if (track.step <= 2) {
            onStatus(`当前步骤没有进展，正在恢复（${track.step}/2）…`);
            recover(track.step, sample);
        } else if (track.step === 3) {
            onStatus('当前步骤恢复失败，正在重新加载本节…');
            reload();
        }
    }
    function resume() {
        halted = false; routing = awaitingCompletion = null; lastTick = 0;
        const state = data(); state.streak = 0;
        save(storage, key, state);
        const sample = snapshot();
        save(session, `${key}:${sample.chapter}`, {at: now(), actionAt: now(), step: 0, values: {}});
    }
    return {observe, finishCourse, resume, pending: () => data().queue,
        isReviewing: () => data().reviewing, isHalted: () => halted};
}
module.exports = createProgressWatchdog;
