import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createServiceSupervisor} from '../service-supervisor.mjs';
let available = true, time = 1000;
const children = [], messages = [];
const supervisor = createServiceSupervisor({probe: async () => available, now: () => time,
 launch() {const child = new EventEmitter(); child.kill = () => child.emit('exit', 0); children.push(child); return child;},
 onStatus: message => messages.push(message)});
await supervisor.check();
assert.equal(children.length, 0, 'An existing configured service must be retained');
available = false;
await Promise.all([supervisor.check(), supervisor.check()]);
assert.equal(children.length, 1, 'Only one replacement process may start');
children[0].emit('error', new Error('launch failed')); children[0].emit('exit', 1);
time += 5000; await supervisor.check(); assert.equal(children.length, 2);
children[1].emit('exit', 1); time += 10000; await supervisor.check();
assert.equal(children.length, 3);
children[2].emit('exit', 1); time += 15000; await supervisor.check();
assert.equal(supervisor.isStopped(), true);
assert.ok(messages.some(message => /3 次/.test(message)));
supervisor.stop(); await supervisor.check(); assert.equal(children.length, 3);
console.log('PASS: service supervisor preserves a running service, restarts once, and bounds repeated startup failures');
