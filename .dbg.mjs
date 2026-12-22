import { World } from './src/game/world.js';
import { getLevel } from './src/game/levels.js';
function seeded(seed = 1) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const w = new World(getLevel(1), { rng: seeded(7) });
w.events.length = 0;
const dt = 1/30;
for (let i = 0; i < Math.ceil(90/dt); i++) {
  w.update(dt);
  for (const e of w.events) { if (['lost','atCounter','served','targetReached','info'].includes(e.type)) console.log(w.time.toFixed(1), e.type, JSON.stringify(e)); }
  w.events.length = 0;
  if (i % 150 === 0) console.log('t', w.time.toFixed(1), 'cust', w.customers.map(c => `${c.id}:${c.state}:p${c.patience.toFixed(2)}@${c.x.toFixed(1)},${c.z.toFixed(1)}`).join(' | '), 'lane', w.lanes[0].customerId, w.lanes[0].queue);
}
console.log(w.getSummary());
