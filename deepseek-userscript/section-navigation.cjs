// Keep a fixed destination until the URL and its video actually arrive.
function createSectionNavigation({root, core, isActive, onStatus, onVideo, onFallback, now = Date.now}) {
    let pending = null;
    const locationKey = () => {
        const u = new URL(root.defaultView.location.href);
        return [u.origin, u.pathname, ...['courseId', 'clazzid', 'chapterId'].map(k => u.searchParams.get(k) || '')].join('|');
    };
    const chapterId = () => new URL(root.defaultView.location.href).searchParams.get('chapterId');
    function reset() { pending = null; }
    function chapterControl(node) {
        const control = node?.querySelector('.posCatalog_name');
        return control?.closest('.posCatalog_select') === node ? control : null;
    }
    function attempt() {
        const p = pending;
        if (!p || !isActive() || locationKey() !== p.from) return;
        p.attempts++; p.last = now();
        const target = p.targetId ? chapterControl(root.getElementById(p.targetId)) : p.target;
        if (target?.isConnected) target.click();
        onStatus(`测验已完成，正在进入下一小节（${p.attempts}/3）…`);
    }
    function sections() {
        return [...root.querySelectorAll('#coursetree .posCatalog_select:not(.firstLayer)')].filter(node => {
            const control = chapterControl(node);
            if (!control) return false;
            // A playable chapter can also have a sibling list of quizzes or lessons.
            if (/\bgetTeacherAjax\s*\(/.test(control.getAttribute('onclick') || '')) return true;
            const nested = node.querySelector('.posCatalog_select');
            const sibling = node.nextElementSibling;
            return !nested && !(sibling?.matches('ul') && sibling.querySelector('.posCatalog_select'));
        });
    }
    function start({supersedeArrived = false, targetId = null} = {}) {
        if (!isActive()) return false;
        if (pending?.arrived && supersedeArrived) reset();
        if (pending) return true;
        const nodes = sections();
        const index = nodes.findIndex(el => el.id === `cur${chapterId()}`) >= 0
            ? nodes.findIndex(el => el.id === `cur${chapterId()}`)
            : nodes.findIndex(el => el.classList.contains('posCatalog_active'));
        const node = targetId ? nodes.find(item => item.id === `cur${targetId}`) : nodes[index + 1];
        if (index < 0 || !node) {
            if (targetId) return false;
            // The original player handles course-end and unsupported directory layouts.
            onFallback?.(); return;
        }
        pending = {from:locationKey(), destination:node.id?.replace(/^cur/, '') || null,
            targetId:node.id, target:chapterControl(node), attempts:0, last:0,
            arrived:0, plays:0, playAt:0};
        attempt();
        return true;
    }
    function observe() {
        if (!pending) return false;
        if (!isActive()) { reset(); return false; }
        const p = pending;
        if (p.arrived && locationKey() === p.from) { reset(); return false; }
        if (locationKey() !== p.from) {
            if (p.destination && chapterId() !== p.destination) { reset(); return false; }
            if (!p.arrived) p.arrived = now() || 1;
            const video = core.documents(root).flatMap(doc => [...doc.querySelectorAll('video')]).find(core.visible);
            if (video && !video.paused && p.plays) { reset(); return false; }
            if (video && p.plays < 3 && (!p.plays || now() - p.playAt >= 8000)) {
                p.plays++; p.playAt = now(); onVideo();
                onStatus('已进入下一小节，正在启动视频…');
            }
            if (now() - p.arrived >= 120000) {
                onStatus('下一小节视频加载或播放超时，请检查页面后重新启动脚本。'); reset();
            }
            return true;
        }
        if (now() - p.last >= 8000) {
            if (p.attempts < 3) attempt();
            else { onStatus('测验已完成，但下一小节未打开；请检查页面提示，或手动点击下一节。'); reset(); }
        }
        return true;
    }
    return {start, observe, reset, sections,
        target: () => pending?.destination || null,
        retry: () => { if (pending && !pending.arrived && pending.attempts < 3) attempt(); }};
}
module.exports = createSectionNavigation;
