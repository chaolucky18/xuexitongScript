import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export function createServiceSupervisor({probe, launch, onStatus, now = Date.now}) {
    let child = null, checking = false, stopped = false, failures = 0, exitedAt = 0;
    async function check() {
        if (stopped || checking || child) return;
        checking = true;
        try {
            if (await probe() || stopped) return;
            if (failures >= 3) {
                stopped = true;
                onStatus('本机服务连续启动失败 3 次，已停止重试。请检查端口和运行环境。');
                return;
            }
            if (exitedAt && now() - exitedAt < 5000 * failures) return;
            onStatus('正在启动本机 DeepSeek 服务。重启后请在配置页重新验证密钥。');
            const startedAt = now();
            child = launch();
            const process = child;
            let handled = false;
            const exited = () => {
                if (handled) return;
                handled = true;
                if (child === process) child = null;
                failures = now() - startedAt >= 60000 ? 1 : failures + 1;
                exitedAt = now();
            };
            process.once('exit', exited);
            process.once('error', exited);
        } catch (_) {
            failures++; exitedAt = now();
            onStatus('本机服务启动失败，稍后重试。');
        } finally { checking = false; }
    }
    function stop() {
        stopped = true;
        child?.kill();
        child = null;
    }
    return {check, stop, isStopped: () => stopped};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const supervisor = createServiceSupervisor({
        probe: async () => {
            try {
                const response = await fetch('http://127.0.0.1:37841/', {signal: AbortSignal.timeout(4000)});
                await response.arrayBuffer();
                return response.ok;
            } catch (_) { return false; }
        },
        launch: () => spawn(process.execPath, [fileURLToPath(new URL('./local-service.mjs', import.meta.url))],
            {stdio: 'inherit', cwd: import.meta.dirname}),
        onStatus: message => console.log(message),
    });
    const timer = setInterval(() => {
        supervisor.check();
        if (supervisor.isStopped()) clearInterval(timer);
    }, 5000);
    supervisor.check();
    const stop = () => { clearInterval(timer); supervisor.stop(); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    console.log('本机服务守护已启动。保持此终端打开，按 Control+C 停止守护。');
}
