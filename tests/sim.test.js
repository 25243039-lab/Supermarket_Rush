import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/game/world.js';
import { LEVELS, LEVEL_COUNT, computeStars, getLevel } from '../src/game/levels.js';
import { LAYOUT as L } from '../src/game/layout.js';

function seeded(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeWorld(levelId, seed = 7) {
  const w = new World(getLevel(levelId), { rng: seeded(seed) });
  w.events.length = 0;
  return w;
}

function step(w, seconds, dt = 1 / 30, onTick = null) {
  const n = Math.ceil(seconds / dt);
  for (let i = 0; i < n; i++) {
    w.update(dt);
    if (onTick) onTick(w);
    w.events.length = 0;
  }
}

function placeForCounter(w, customer, laneId = 0) {
  const lane = w.lanes[laneId];
  const c = customer;
  lane.customerId = c.id;
  c.laneId = laneId;
  c.state = 'toCounter';
  c.path = [{ x: lane.x, z: L.serviceZ }];
  c.x = lane.x;
  c.z = L.serviceZ + 1.2;
}

test('level table: 10 levels, 90-150s each, difficulty grows', () => {
  assert.equal(LEVEL_COUNT, 10);
  assert.equal(LEVELS.length, 10);
  LEVELS.forEach((lv, i) => {
    assert.equal(lv.id, i + 1);
    assert.ok(lv.duration >= 90 && lv.duration <= 150, `duration ${lv.id}`);
    assert.ok(lv.target.served > 0 && lv.target.money > 0 && lv.target.happiness > 0);
    assert.ok(lv.instruction.length > 20);
    assert.ok(lv.tip.length > 10);
  });
  const l1 = getLevel(1);
  assert.deepEqual(l1.features, { restock: false, spills: false, expiry: false, staff: false });
  assert.equal(getLevel(2).features.restock, true);
  assert.equal(getLevel(2).features.spills, false);
  assert.equal(getLevel(3).features.spills, true);
  assert.equal(getLevel(4).features.expiry, true);
  assert.equal(getLevel(6).features.staff, true);
  assert.equal(getLevel(8).lanes, 1);
  assert.equal(getLevel(8).features.dim, true);
  assert.ok(getLevel(8).scanCooldown > getLevel(7).scanCooldown);
  assert.ok(Number.isFinite(getLevel(9).boxes));
  assert.equal(getLevel(10).features.staff, true);
  assert.equal(getLevel(10).features.expiry, true);
  assert.ok(getLevel(10).spawnEvery < getLevel(5).spawnEvery);
});

test('star rules', () => {
  const lv = getLevel(1);
  assert.equal(computeStars(lv, { served: 0, money: 999, happiness: 100 }), 0);
  assert.equal(computeStars(lv, { served: 99, money: 0, happiness: 10 }), 1);
  assert.equal(computeStars(lv, { served: 99, money: 999, happiness: 10 }), 2);
  assert.equal(computeStars(lv, { served: 99, money: 999, happiness: 100 }), 3);
});

test('billing: scanning items at the counter pays, serves and frees the lane', () => {
  const w = makeWorld(1);
  const c = w.spawnCustomer();
  c.items = [
    { price: 4, color: '#fff', shelfId: 0, scanned: false },
    { price: 6, color: '#fff', shelfId: 1, scanned: false },
  ];
  c.wanted = 2;
  placeForCounter(w, c);
  step(w, 1.5);
  assert.equal(c.state, 'atCounter');
  w.player.x = 7.6;
  w.player.z = 7.9;
  w.tapObject({ kind: 'item', customerId: c.id, index: 0 });
  step(w, 0.4);
  assert.equal(w.stats.money, 4);
  assert.equal(w.stats.served, 0);
  w.tapObject({ kind: 'item', customerId: c.id, index: 1 });
  step(w, 0.4);
  assert.equal(w.stats.money, 10);
  assert.equal(w.stats.served, 1);
  assert.equal(w.lanes[0].customerId, null);
  assert.equal(c.state, 'leaving');
  step(w, 12);
  assert.equal(w.getCustomer(c.id), null, 'customer walks out and is removed');
});

test('tutorial level never runs shelves empty', () => {
  const w = makeWorld(1);
  const c = w.spawnCustomer();
  c.state = 'picking';
  c.shelfId = 2;
  c.pickTimer = 0.1;
  w.shelves[2].stock = 1;
  step(w, 0.5);
  assert.equal(w.shelves[2].stock, L.shelfCapacity);
  assert.equal(c.items.length, 1);
});

test('restock: carry a box from the store room to an empty shelf', () => {
  const w = makeWorld(2);
  assert.equal(w.shelves[0].stock, 0);
  w.player.x = -8.0;
  w.player.z = -9.7;
  w.tapObject({ kind: 'crate', id: 0 });
  step(w, 0.6);
  assert.equal(w.player.carry, true);
  w.tapObject({ kind: 'shelf', id: 0 });
  step(w, 4);
  assert.equal(w.player.carry, false);
  assert.equal(w.shelves[0].stock, L.shelfCapacity);
  assert.equal(w.stats.restocked, 1);
});

test('restock: tapping a shelf without a box gives a hint and changes nothing', () => {
  const w = makeWorld(2);
  w.player.x = -7.75;
  w.player.z = -1.5;
  w.tapObject({ kind: 'shelf', id: 0 });
  step(w, 1);
  assert.equal(w.player.carry, false);
  assert.equal(w.shelves[0].stock, 0);
  assert.equal(w.stats.restocked, 0);
});

test('patience: ignoring customers loses them and lowers happiness', () => {
  const w = makeWorld(1);
  step(w, 96);
  assert.ok(w.stats.lost >= 1, 'at least one customer gave up');
  assert.ok(w.happiness < 100);
  assert.equal(w.finished, true);
  assert.equal(w.stars, 0);
  const rep = w.getSummary();
  assert.equal(rep.passed, false);
  assert.ok(rep.tip.length > 10);
});

test('spill: slips hurt patience, cleaning removes the spill', () => {
  const w = makeWorld(3);
  const sp = w.spawnSpill();
  assert.ok(sp);
  const c = w.spawnCustomer();
  c.state = 'picking';
  c.pickTimer = 5;
  c.x = sp.x;
  c.z = sp.z;
  step(w, 0.3);
  assert.equal(w.stats.slipCount, 1);
  assert.ok(c.patience < c.maxPatience);

  w.player.x = sp.x + 0.5;
  w.player.z = sp.z + 0.5;
  w.tapObject({ kind: 'spill', id: sp.id });
  step(w, 1.6);
  assert.equal(w.stats.cleaned, 1);
  assert.equal(w.spills.length, 0);
});

test('expiry: expired products annoy pickers and can be thrown away', () => {
  const w = makeWorld(4);
  w.shelves[1].expired = 1;
  const c = w.spawnCustomer();
  c.state = 'picking';
  c.shelfId = 1;
  c.pickTimer = 0.05;
  step(w, 0.4);
  assert.ok(c.patience < c.maxPatience, 'expired product annoyed the picker');
  assert.equal(w.shelves[1].expired, 1);

  const aisle = L.shelves[1].aisles[0];
  w.player.x = aisle;
  w.player.z = L.shelfZ;
  w.tapObject({ kind: 'expired', id: 1 });
  step(w, 1.4);
  assert.equal(w.shelves[1].expired, 0);
  assert.equal(w.stats.wasted, 1);
});

test('staff: helper opens a second register and serves customers', () => {
  const w = makeWorld(6);
  w.assignStaff('billing');
  assert.equal(w.lanes[1].active, true);
  const a = w.spawnCustomer();
  a.items = [{ price: 5, color: '#fff', shelfId: 0, scanned: false }];
  placeForCounter(w, a, 0);
  const b = w.spawnCustomer();
  b.items = [
    { price: 5, color: '#fff', shelfId: 0, scanned: false },
    { price: 6, color: '#fff', shelfId: 1, scanned: false },
  ];
  placeForCounter(w, b, 1);
  step(w, 14);
  assert.equal(w.stats.served, 2, 'helper handled the second lane');
  assert.ok(w.stats.money >= 16);

  w.assignStaff('clean');
  assert.equal(w.lanes[1].active, false);
  const sp = w.spawnSpill();
  step(w, 20);
  assert.ok(w.stats.cleaned >= 1, 'helper cleaned the spill');
  assert.ok(!w.spills.includes(sp));
});

test('staff: helper restocks shelves and removes expired products', () => {
  const w = makeWorld(6);
  const log = [];
  const tick = (world) => {
    for (const e of world.events) if (e.type === 'restock' || e.type === 'trash') log.push({ ...e, t: world.time });
  };
  w.assignStaff('restock');
  w.shelves[0].stock = 0;
  w.shelves[2].stock = 1;
  step(w, 25, 1 / 30, tick);
  assert.ok(w.stats.restocked >= 2, `helper refilled shelves (${w.stats.restocked})`);
  assert.ok(log.some((e) => e.type === 'restock' && e.shelfId === 0 && e.by === 'staff'));
  assert.ok(log.some((e) => e.type === 'restock' && e.shelfId === 2 && e.by === 'staff'));

  w.assignStaff('expiry');
  const before = w.stats.wasted;
  w.shelves[3].expired = 1;
  step(w, 20, 1 / 30, tick);
  assert.equal(w.shelves[3].expired, 0);
  assert.ok(w.stats.wasted > before);
});

test('power cut keeps the second register shut even with a helper', () => {
  const w = makeWorld(8);
  assert.equal(w.lanes.filter((l) => l.active).length, 1);
  w.assignStaff('billing');
  assert.equal(w.lanes[1].active, false);
  const c = w.spawnCustomer();
  c.items = [{ price: 5, color: '#fff', shelfId: 0, scanned: false }];
  placeForCounter(w, c, 0);
  step(w, 12);
  assert.ok(w.stats.served >= 1, 'helper still helps at the single till');
});

test('limited boxes: store room runs out and refills stop', () => {
  const w = makeWorld(9);
  assert.equal(w.crates.boxesLeft, 9);
  w.player.x = -8.0;
  w.player.z = -9.7;
  for (let i = 0; i < 12; i++) {
    w.tapObject({ kind: 'crate', id: 0 });
    step(w, 0.5);
    if (!w.player.carry) break;
    w.tapObject({ kind: 'shelf', id: 0 });
    step(w, 4);
    w.player.x = -8.0;
    w.player.z = -9.7;
  }
  assert.equal(w.crates.boxesLeft, 0);
  assert.equal(w.player.carry, false);
});

test('level 1 is winnable by a bot that only bills', () => {
  const w = makeWorld(1, 3);
  step(w, 95, 1 / 30, (world) => {
    const lane = world.lanes[0];
    const c = lane.customerId != null ? world.getCustomer(lane.customerId) : null;
    if (c && c.state === 'atCounter' && c.items.some((i) => !i.scanned)) {
      world.player.x = 7.6;
      world.player.z = 7.9;
      world.tapObject({ kind: 'item', customerId: c.id, index: -1 });
    }
  });
  const rep = w.getSummary();
  assert.equal(w.finished, true);
  assert.ok(rep.served >= getLevel(1).target.served, `served ${rep.served}`);
  assert.ok(rep.stars >= 2, `stars ${rep.stars}`);
});

test('level 2 is winnable by a bot that restocks and bills', () => {
  const w = makeWorld(2, 11);
  step(w, 110, 1 / 30, (world) => {
    const empty = world.shelves.find((s) => s.stock <= 1);
    const lane = world.lanes[0];
    const c = lane.customerId != null ? world.getCustomer(lane.customerId) : null;
    if (c && c.state === 'atCounter' && c.items.some((i) => !i.scanned)) {
      world.player.x = 7.6;
      world.player.z = 7.9;
      world.tapObject({ kind: 'item', customerId: c.id, index: -1 });
    } else if (empty && !world.player.pending) {
      if (!world.player.carry) world.tapObject({ kind: 'crate', id: 0 });
      else world.tapObject({ kind: 'shelf', id: empty.id });
    }
  });
  const rep = w.getSummary();
  assert.ok(rep.served >= getLevel(2).target.served, `served ${rep.served}`);
  assert.ok(rep.restocked >= 1, `restocked ${rep.restocked}`);
  assert.ok(rep.stars >= 1, `stars ${rep.stars}`);
});

test('all 10 levels simulate cleanly for 15 seconds', () => {
  for (let id = 1; id <= LEVEL_COUNT; id++) {
    const w = makeWorld(id, id * 13);
    if (w.staff) w.assignStaff('restock');
    step(w, 15);
    assert.ok(w.time > 14);
    assert.ok(Number.isFinite(w.player.x) && Number.isFinite(w.player.z));
    for (const s of w.shelves) assert.ok(s.stock >= 0 && s.stock <= s.capacity);
    assert.ok(w.stats.lost >= 0);
  }
});
