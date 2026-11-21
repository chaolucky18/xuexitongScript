import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require = createRequire(import.meta.url);
const createWatchdog = require('../progress-watchdog.cjs');
const memory = () => {
 const values = new Map();
 return {getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value)};
};
function setup(shared = {}) {
 let time = shared.time || 1000, active = true;
 const local = shared.local || memory(), session = shared.session || memory();
 const sections = ['1', '2', '3', '4'].map(id => ({id, title: 'Lesson ' + id, complete: false}));
 let sample = {chapter: '1', phase: 'video', token: 'video-1', position: 10};
 const events = [];
 const watchdog = createWatchdog({storage: local, session, scope: 'course', now: () => time,
  isActive: () => active, snapshot: () => sample, sections: () => sections,
  recover: step => events.push(['recover', step]), reload: () => events.push(['reload']),
  navigate: id => {events.push(['navigate', id]); return true;},
  onStatus: message => events.push(['status', message]), onChange() {}, onHalt() {active = false;}});
 function tick(ms = 0) {time += ms; watchdog.observe();}
 function run(ms) {for (let i = 0; i < ms / 5000; i++) tick(5000);}
 return {watchdog, local, session, sections, events, tick, run, get time() {return time;},
  set(value) {sample = {...sample, ...value};}, stop() {active = false;}};
}
{
 const p = setup(); p.tick();
 for (let i = 0; i < 50; i++) {p.set({position: i + 11}); p.tick(10000);}
 assert.equal(p.events.some(e => e[0] === 'recover' || e[0] === 'navigate'), false);
 p.run(60000);
 assert.equal(p.events.filter(e => e[0] === 'recover').length, 1);
 p.run(60000); p.run(60000);
 assert.equal(p.events.filter(e => e[0] === 'reload').length, 1);
 const resumed = setup(p); resumed.tick(); resumed.run(300000);
 assert.equal(resumed.events.filter(e => e[0] === 'reload').length, 0, 'Reload budget survives reload');
 assert.deepEqual(resumed.events.find(e => e[0] === 'navigate'), ['navigate', '2']);
 assert.equal(resumed.watchdog.pending()[0].id, '1');
}
{
 const p = setup(); p.set({blocked: '提交结果待确认'}); p.tick(); p.run(600000);
 assert.equal(p.events.some(e => ['reload', 'navigate', 'recover'].includes(e[0])), false);
 p.set({blocked: '', position: 11}); p.tick(); p.run(60000);
 assert.ok(p.events.some(e => e[0] === 'recover'));
}
{
 const p = setup(); p.tick(); p.run(60000); p.stop(); p.run(600000);
 assert.equal(p.events.filter(e => e[0] === 'recover').length, 1);
 assert.equal(p.events.some(e => e[0] === 'reload'), false);
}
{
 const p = setup(); p.tick(); p.tick(8 * 3600000);
 assert.equal(p.events.some(e => e[0] === 'navigate'), false, 'Waking does not skip an unobserved night');
}
{
 const p = setup(); p.tick(); p.run(300000);
 p.set({chapter: '2', token: 'video-2', position: 0}); p.tick();
 p.sections[0].complete = true; p.tick();
 assert.equal(p.watchdog.pending().length, 0, 'Only platform completion removes deferred work');
}
{
 const p = setup(); p.tick(); p.run(300000);
 p.set({chapter: '2', token: 'video-2'}); p.tick();
 assert.equal(p.watchdog.finishCourse(), true);
 assert.equal(p.watchdog.pending()[0].attempts, 1);
 p.set({chapter: '1', token: 'video-1'}); p.tick();
 p.watchdog.finishCourse();
 assert.equal(p.watchdog.pending()[0].attempts, 2);
 p.tick();
 p.watchdog.finishCourse();
 assert.ok(p.events.some(e => e[0] === 'status' && /回补次数/.test(e[1])));
 assert.equal(p.watchdog.pending().length, 1, 'Exhausted work remains visible');
}
for (const [phase, timeout] of [['documentEnd', 30000], ['navigation', 30000], ['answer', 150000]]) {
 const p = setup(); p.set({phase}); p.tick(); p.run(timeout - 5000);
 assert.equal(p.events.some(e => e[0] === 'recover'), false);
 p.tick(5000);
 assert.equal(p.events.filter(e => e[0] === 'recover').length, 1);
}
{
 const p = setup(); p.tick(); p.run(300000);
 p.set({chapter: '2', token: 'video-2'}); p.tick(); p.watchdog.finishCourse();
 p.set({chapter: '1', resultConfirmed: true}); p.tick();
 p.watchdog.finishCourse(); p.run(20000);
 assert.equal(p.watchdog.pending()[0].attempts, 1, 'Wait for the directory rather than repeat a confirmed quiz');
 p.sections[0].complete = true; p.tick();
 assert.equal(p.watchdog.pending().length, 0);
}
{
 const p = setup(); p.tick(); p.run(300000);
 p.set({chapter: '2', token: 'video-2'}); p.tick(); p.run(300000);
 p.set({chapter: '3', token: 'video-3'}); p.tick(); p.run(300000);
 assert.equal(p.watchdog.pending().length, 3);
 assert.ok(p.events.some(e => e[0] === 'status' && /连续 3 节/.test(e[1])));
 assert.equal(p.events.some(e => e[0] === 'navigate' && e[1] === '4'), false);
}
{
 const p = setup({local: {getItem: () => null, setItem() {throw new Error('storage full');}}});
 p.tick(); p.run(300000);
 assert.equal(p.events.some(e => e[0] === 'navigate'), false, 'Do not lose deferred work when storage fails');
}
console.log('PASS: watchdog measures progress, bounds recovery across reloads, protects submission, queues and backfills tasks');

{
 const p=setup(); p.tick(); p.run(300000);
 p.set({chapter:'2',token:'video-2',position:0}); p.tick();
 for(let i=0;i<240;i++){p.set({position:i+1});p.tick(5000);}
 p.watchdog.finishCourse();
 const before=p.events.length;
 p.set({chapter:'1',token:'video-1',position:10});p.tick(5000);
 assert.equal(p.watchdog.pending()[0].attempts,1,'A new backfill visit must keep its full recovery budget');
 assert.equal(p.events.slice(before).some(e=>['recover','reload','navigate'].includes(e[0])),false,
  'Old elapsed time must not trigger immediate recovery on arrival');
 p.run(60000);
 assert.equal(p.events.slice(before).filter(e=>e[0]==='recover').length,1);
}
console.log('PASS: backfill starts a fresh visit without spending its second attempt on arrival');
