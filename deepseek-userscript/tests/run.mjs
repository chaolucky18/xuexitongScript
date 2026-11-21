import {readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
for (const file of readdirSync(new URL('.',import.meta.url)).filter(f=>f.endsWith('.mjs')&&f!=='run.mjs')) {
 const result=spawnSync(process.execPath,[fileURLToPath(new URL(file,import.meta.url))],{stdio:'inherit'});
 if(result.status!==0)process.exit(result.status||1);
}
for(const mode of ['play-race','play-success','chapter-race','navigation-retry','iframe-replaced','media-error',
 'inline-answered','inline-modern-retry','inline-modern-recover','inline-submit','inline-wrong','inline-retry','inline-retry-fails','inline-single-retry','inline-single-recover','inline-multi-retry','inline-multi-replace','inline-multi-recover','inline-multi-repeat','inline-multi-fails','inline-multi-stop','learning-check','learning-check-poll','learning-check-manual','multi-video','multi-video-completed','watchdog-video','watchdog-unconfirmed']) {
 const result=spawnSync(process.execPath,[fileURLToPath(new URL('video-quiz-integration.mjs',import.meta.url)),mode],{stdio:'inherit'});
 if(result.status!==0)process.exit(result.status||1);
}
