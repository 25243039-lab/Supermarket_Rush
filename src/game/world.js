// Supermarket Rush — pure game simulation (no rendering code in here, so it can be unit tested).
import {
  ENTITY_BOUNDS,
  LAYOUT as L,
  clamp,
  dist,
  findPath,
  nearestAisle,
  resolveCircle,
  spillSpots,
} from './layout.js';
import { computeStars } from './levels.js';

const PLAYER_SPEED = 6.0;
const STAFF_SPEED = 4.6;
const PLAYER_RADIUS = 0.42;
const ENTITY_RADIUS = 0.38;

const rnd = (rng, a, b) => a + rng() * (b - a);

export class World {
  constructor(level, opts = {}) {
    this.level = level;
    this.rng = opts.rng || Math.random;
    this.events = [];
    this.reset();
  }

  reset() {
    const lv = this.level;
    this.time = 0;
    this.timeLeft = lv.duration;
    this.running = true;
    this.finished = false;
    this.stars = 0;
    this.targetReached = false;

    this.player = {
      x: L.playerStart.x,
      z: L.playerStart.z,
      moveTarget: null,
      route: [],
      pending: null,
      channel: 0,
      cooldown: 0,
      carry: false,
      moving: false,
      walk: 0,
      stuck: 0,
      facing: Math.PI,
    };
    this.keys = { x: 0, z: 0 };

    this.shelves = L.shelves.map((s) => {
      let stock = L.shelfCapacity;
      if (lv.startStock !== 'full') stock = lv.startStock[s.id] ?? L.shelfCapacity;
      return {
        id: s.id,
        x: s.x,
        price: s.price,
        color: s.color,
        aisles: s.aisles,
        capacity: L.shelfCapacity,
        stock,
        expired: 0,
      };
    });

    this.customers = [];
    this.nextCustomerId = 1;
    this.lanes = L.lanes.map((lane, i) => ({
      id: i,
      x: lane.x,
      active: i === 0,
      customerId: null,
      queue: [],
    }));

    this.spills = [];
    this.nextSpillId = 1;
    this.spawnTimer = lv.firstSpawn ?? 2.5;
    this.spillTimer = lv.features.spills ? lv.firstSpill ?? 5 : Infinity;
    this.expiryTimer = lv.features.expiry ? lv.firstExpiry ?? 6 : Infinity;

    this.staff = lv.features.staff
      ? {
          x: L.staffHome.x,
          z: L.staffHome.z,
          task: 'idle',
          path: [],
          carry: false,
          channel: 0,
          actCooldown: 0,
          scanCooldown: 0,
          facing: Math.PI,
        }
      : null;

    this.crates = { boxesLeft: lv.boxes ?? Infinity };

    this.stats = {
      served: 0,
      lost: 0,
      wasted: 0,
      cleaned: 0,
      restocked: 0,
      money: 0,
      slipCount: 0,
      abandoned: 0,
    };

    this.events = [];
  }

  // ---------- helpers ----------
  emit(type, data = {}) {
    this.events.push({ type, ...data });
  }

  get happiness() {
    return Math.max(0, Math.min(100, 100 - this.stats.lost * 14 - this.stats.slipCount * 4));
  }

  getCustomer(id) {
    if (id == null) return null;
    return this.customers.find((c) => c.id === id) || null;
  }

  activeCustomers() {
    return this.customers.filter((c) => c.state !== 'leaving' && c.state !== 'leavingAngry');
  }

  // ---------- main loop ----------
  update(dt) {
    if (!this.running) return;
    dt = Math.min(Math.max(dt, 0), 0.06);
    this.time += dt;
    this.timeLeft = Math.max(0, this.timeLeft - dt);

    this.updatePlayer(dt);
    this.updateSpawning(dt);
    this.updateCustomers(dt);
    this.updateLanes(dt);
    this.updateSpills(dt);
    this.updateExpiry(dt);
    if (this.staff) this.updateStaff(dt);
    this.checkTarget();

    if (this.timeLeft <= 0) this.finish();
  }

  // ---------- player commands ----------
  setKeys(x, z) {
    this.keys.x = x;
    this.keys.z = z;
  }

  setMoveTarget(x, z) {
    if (!this.running) return;
    const dest = resolveCircle(x, z, PLAYER_RADIUS);
    this._routeTo(dest);
    this.player.pending = null;
    this.player.channel = 0;
    this.player.stuck = 0;
  }

  _routeTo(dest) {
    const p = this.player;
    if (Math.hypot(dest.x - p.x, dest.z - p.z) < 0.08) {
      p.route = [];
      p.moveTarget = null;
      return;
    }
    p.moveTarget = { x: dest.x, z: dest.z };
    p.route = findPath({ x: p.x, z: p.z }, dest);
  }

  requestAction(a) {
    const p = this.player;
    const range = a.range ?? 1.9;
    const d = Math.hypot(a.x - p.x, a.z - p.z);
    p.pending = { ...a, range, elapsed: 0 };
    p.channel = 0;
    if (d > range - 0.4) {
      const dest = resolveCircle(a.x, a.z, PLAYER_RADIUS);
      this._routeTo(dest);
      p.stuck = 0;
    } else {
      p.moveTarget = null;
      p.route = [];
    }
  }

  _standForShelf(shelf) {
    const p = this.player;
    const aisleX = nearestAisle(shelf, p.x);
    const standZ = clamp(p.z, L.shelfZ - L.shelfLen / 2 + 0.9, L.shelfZ + L.shelfLen / 2 - 0.9);
    return { x: aisleX, z: standZ };
  }

  _standForCounter(lane) {
    const p = this.player;
    return p.z < (L.counter.z1 + L.counter.z2) / 2 ? { x: lane.x, z: 4.7 } : { x: lane.x, z: L.serviceZ + 0.35 };
  }

  tapObject(hit) {
    if (!this.running || !hit) return;
    switch (hit.kind) {
      case 'floor':
        this.setMoveTarget(hit.x, hit.z);
        break;
      case 'shelf': {
        const s = this.shelves[hit.id];
        if (!s) return;
        this.requestAction({ kind: 'shelf', id: hit.id, ...this._standForShelf(s), range: 1.9 });
        break;
      }
      case 'expired': {
        const s = this.shelves[hit.id];
        if (!s) return;
        this.requestAction({ kind: 'expired', id: hit.id, ...this._standForShelf(s), range: 2.1, time: 0.55 });
        break;
      }
      case 'crate': {
        const c = L.crates[hit.id];
        if (!c) return;
        this.requestAction({ kind: 'crate', id: hit.id, x: c.x, z: c.z + 1.7, range: 2.0 });
        break;
      }
      case 'spill': {
        const sp = this.spills.find((s) => s.id === hit.id);
        if (!sp) return;
        this.requestAction({ kind: 'spill', id: sp.id, x: sp.x, z: sp.z, range: 1.8, time: 0.9 });
        break;
      }
      case 'item': {
        const c = this.getCustomer(hit.customerId);
        if (!c || c.state !== 'atCounter') return;
        const lane = this.lanes[c.laneId] || this.lanes[0];
        const stand = this._standForCounter(lane);
        this.requestAction({ kind: 'item', customerId: c.id, index: hit.index ?? -1, ...stand, range: 3.5 });
        break;
      }
      case 'customer': {
        const c = this.getCustomer(hit.id);
        if (!c) return;
        if (c.state === 'atCounter') {
          const lane = this.lanes[c.laneId] || this.lanes[0];
          const stand = this._standForCounter(lane);
          this.requestAction({ kind: 'item', customerId: c.id, index: -1, ...stand, range: 3.5 });
        } else {
          this.emit('info', { msg: 'That customer is still shopping.' });
        }
        break;
      }
      default:
        break;
    }
  }

  // ---------- player ----------
  _stepPlayer(dx, dz) {
    const p = this.player;
    const res = resolveCircle(p.x + dx, p.z + dz, PLAYER_RADIUS);
    const moved = Math.hypot(res.x - p.x, res.z - p.z);
    p.x = res.x;
    p.z = res.z;
    if (moved > 1e-4) {
      p.moving = true;
      p.walk += Math.hypot(dx, dz) * 1.7;
    }
    return moved;
  }

  updatePlayer(dt) {
    const p = this.player;
    if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
    p.moving = false;

    if (this.keys.x || this.keys.z) {
      const len = Math.hypot(this.keys.x, this.keys.z) || 1;
      const vx = (this.keys.x / len) * PLAYER_SPEED;
      const vz = (this.keys.z / len) * PLAYER_SPEED;
      p.pending = null;
      p.channel = 0;
      p.route = [];
      p.moveTarget = null;
      p.stuck = 0;
      p.facing = Math.atan2(vx, vz);
      this._stepPlayer(vx * dt, vz * dt);
    } else if (p.route && p.route.length) {
      let remaining = PLAYER_SPEED * dt;
      let segs = 0;
      while (remaining > 1e-5 && p.route.length && segs++ < 4) {
        const wp = p.route[0];
        const dx = wp.x - p.x;
        const dz = wp.z - p.z;
        const dl = Math.hypot(dx, dz);
        if (dl < 0.12) {
          p.route.shift();
          continue;
        }
        const step = Math.min(remaining, dl);
        p.facing = Math.atan2(dx, dz);
        const moved = this._stepPlayer((dx / dl) * step, (dz / dl) * step);
        remaining -= step;
        if (moved < step * 0.25) {
          p.stuck += dt;
          if (p.stuck > 0.6) {
            p.route = [];
            p.moveTarget = null;
            p.pending = null;
            p.stuck = 0;
            p.channel = 0;
          }
          break;
        }
        p.stuck = 0;
      }
      if (!p.route.length) {
        p.moveTarget = null;
        p.route = [];
        p.stuck = 0;
      }
    }

    const a = p.pending;
    if (!a) return;
    a.elapsed += dt;
    if (a.elapsed > 9) {
      p.pending = null;
      p.channel = 0;
      this.emit('info', { msg: 'Could not reach that from here.' });
      return;
    }
    if (p.moveTarget) {
      p.channel = 0;
      return;
    }
    const d = Math.hypot(a.x - p.x, a.z - p.z);
    if (d > a.range + 0.35) {
      p.channel = 0;
      p.pending = null;
      return;
    }
    if (a.time) {
      p.channel += dt;
      if (p.channel >= a.time) {
        p.channel = 0;
        this.performAction(a);
      }
    } else if (p.cooldown <= 0) {
      this.performAction(a);
    }
  }

  performAction(a) {
    const p = this.player;
    switch (a.kind) {
      case 'shelf': {
        const s = this.shelves[a.id];
        p.pending = null;
        if (!s) return;
        if (!this.level.features.restock) {
          this.emit('info', { msg: 'Shelves are fine today — focus on billing!' });
          p.cooldown = 0.25;
          return;
        }
        if (p.carry) {
          if (s.stock < s.capacity) {
            s.stock = s.capacity;
            p.carry = false;
            this.stats.restocked++;
            this.emit('restock', { shelfId: s.id });
            p.cooldown = 0.25;
          } else {
            this.emit('info', { msg: 'That shelf is already full.' });
            p.cooldown = 0.25;
          }
        } else {
          this.emit('info', { msg: 'Pick up a box in the store room first.' });
          p.cooldown = 0.3;
        }
        return;
      }
      case 'crate': {
        p.pending = null;
        if (p.carry) {
          this.emit('info', { msg: 'Hands full! Bring the box to a shelf.' });
          p.cooldown = 0.25;
          return;
        }
        if (this.crates.boxesLeft <= 0) {
          this.emit('info', { msg: 'No boxes left — the delivery is late!' });
          p.cooldown = 0.25;
          return;
        }
        if (this.crates.boxesLeft !== Infinity) this.crates.boxesLeft--;
        p.carry = true;
        this.emit('pickup', { id: a.id });
        p.cooldown = 0.25;
        return;
      }
      case 'expired': {
        p.pending = null;
        const s = this.shelves[a.id];
        if (s && s.expired > 0) {
          this.removeExpired(a.id);
          p.cooldown = 0.2;
        } else {
          this.emit('info', { msg: 'No expired products here.' });
          p.cooldown = 0.25;
        }
        return;
      }
      case 'spill': {
        p.pending = null;
        this.completeClean(a.id);
        p.cooldown = 0.15;
        return;
      }
      case 'item': {
        if (p.cooldown > 0) return;
        const c = this.getCustomer(a.customerId);
        if (!c || c.state !== 'atCounter') {
          p.pending = null;
          return;
        }
        let ok = false;
        if (a.index >= 0) ok = this.scanItem(c, a.index);
        if (!ok) ok = this.scanNext(c);
        p.cooldown = this.level.scanCooldown ?? 0.16;
        p.pending = null;
        return;
      }
      default:
        p.pending = null;
    }
  }

  // ---------- customers ----------
  spawnCustomer() {
    const lv = this.level;
    const [bmin, bmax] = lv.basket;
    const wanted = Math.max(1, bmin + Math.floor(this.rng() * (bmax - bmin + 1)));
    const c = {
      id: this.nextCustomerId++,
      x: L.entrance.x,
      z: L.entrance.outerZ,
      state: 'toShelf',
      path: [],
      speed: rnd(this.rng, 2.5, 3.1),
      wanted,
      items: [],
      patience: 1,
      maxPatience: lv.patience,
      pickTimer: 0,
      shelfId: null,
      laneId: null,
      slotIndex: -1,
      slipFlags: {},
      look: Math.floor(this.rng() * 6),
      lostReason: null,
      walk: 0,
      facing: 0,
      visited: [],
    };
    this.customers.push(c);
    this.emit('spawn', { id: c.id });
    this.sendToShelf(c);
    return c;
  }

  pickShelf(c) {
    const fresh = this.shelves.filter((s) => s.stock > 0);
    if (!fresh.length) return null;
    if (fresh.length === 1) return fresh[0];
    // prefer shelves with more stock, avoid the one just visited
    const scored = fresh.map((s) => ({
      s,
      score: s.stock * 2 + (c.visited.includes(s.id) ? -3 : 0) + rnd(this.rng, 0, 3),
    }));
    scored.sort((a, b) => b.score - a.score);
    return scored[0].s;
  }

  sendToShelf(c) {
    const s = this.pickShelf(c);
    if (!s) {
      if (c.items.length === 0) {
        this.emit('info', { msg: 'A customer found empty shelves!' });
        this.loseCustomer(c, 'empty');
      } else {
        this.sendToPay(c);
      }
      return;
    }
    const aisleX = nearestAisle(s, c.x);
    const standZ = rnd(this.rng, L.shelfZ - L.shelfLen / 2 + 0.8, L.shelfZ + L.shelfLen / 2 - 0.8);
    c.state = 'toShelf';
    c.shelfId = s.id;
    c.visited.push(s.id);
    c.path = findPath({ x: c.x, z: c.z }, { x: aisleX, z: standZ });
  }

  finishPicking(c) {
    const s = this.shelves[c.shelfId];
    if (s && s.stock > 0) {
      s.stock -= 1;
      c.items.push({ price: s.price, color: s.color, shelfId: s.id, scanned: false });
      this.emit('pick', { customerId: c.id, shelfId: s.id });
      if (!this.level.features.restock) s.stock = s.capacity; // tutorial: shelves never run dry
      if (s.expired > 0) {
        // an expired product was sitting on this shelf
        c.patience = Math.max(0, c.patience - 0.22);
        this.emit('complaint', { customerId: c.id, shelfId: s.id });
        if (c.patience <= 0) {
          this.loseCustomer(c, 'expired');
          return;
        }
      }
    } else if (s && s.expired > 0) {
      c.patience = Math.max(0, c.patience - 0.3);
      this.emit('complaint', { customerId: c.id, shelfId: s.id });
      if (c.patience <= 0) {
        this.loseCustomer(c, 'expired');
        return;
      }
    }

    if (c.items.length < c.wanted) {
      this.sendToShelf(c);
    } else {
      this.sendToPay(c);
    }
  }

  pickLane() {
    let best = null;
    let bestScore = Infinity;
    for (const lane of this.lanes) {
      if (!lane.active) continue;
      const score = lane.queue.length + (lane.customerId !== null ? 1 : 0) + rnd(this.rng, 0, 0.4);
      if (score < bestScore) {
        bestScore = score;
        best = lane;
      }
    }
    return best || this.lanes[0];
  }

  sendToPay(c) {
    const lane = this.pickLane();
    c.laneId = lane.id;
    c.slotIndex = lane.queue.length;
    lane.queue.push(c.id);
    c.state = 'toQueue';
    c.path = findPath({ x: c.x, z: c.z }, { x: lane.x, z: L.serviceZ + L.queueGap * (c.slotIndex + 1) });
  }

  scanItem(c, index) {
    if (!c || c.state !== 'atCounter') return false;
    const item = c.items[index];
    if (!item || item.scanned) return false;
    item.scanned = true;
    const price = Math.max(1, Math.round(item.price * (this.level.priceMul ?? 1)));
    this.stats.money += price;
    this.emit('scan', { customerId: c.id, price, laneId: c.laneId, index });
    if (c.items.every((it) => it.scanned)) this.finishService(c);
    return true;
  }

  scanNext(c) {
    if (!c || c.state !== 'atCounter') return false;
    const i = c.items.findIndex((it) => !it.scanned);
    if (i < 0) return false;
    return this.scanItem(c, i);
  }

  finishService(c) {
    const lane = this.lanes[c.laneId];
    if (lane && lane.customerId === c.id) lane.customerId = null;
    c.laneId = null;
    c.slotIndex = -1;
    c.state = 'leaving';
    this.stats.served++;
    this.emit('served', { id: c.id });
    this.pathToExit(c);
  }

  pathToExit(c) {
    const path = findPath({ x: c.x, z: c.z }, { x: L.entrance.x, z: L.entrance.innerZ });
    path.push({ x: L.entrance.x, z: L.entrance.outerZ });
    c.path = path;
  }

  loseCustomer(c, reason) {
    if (c.state === 'leaving' || c.state === 'leavingAngry' || c.state === 'gone') return;
    if (c.laneId !== null && this.lanes[c.laneId]) {
      const lane = this.lanes[c.laneId];
      if (lane.customerId === c.id) lane.customerId = null;
      lane.queue = lane.queue.filter((id) => id !== c.id);
      for (const id of lane.queue) {
        const q = this.getCustomer(id);
        if (q) q.slotIndex = -1;
      }
    }
    c.laneId = null;
    c.slotIndex = -1;
    c.items = [];
    c.lostReason = reason;
    c.state = 'leavingAngry';
    this.stats.lost++;
    this.emit('lost', { id: c.id, reason });
    this.pathToExit(c);
  }

  updateSpawning(dt) {
    const lv = this.level;
    if (this.activeCustomers().length >= lv.maxCustomers) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = rnd(this.rng, lv.spawnEvery * 0.8, lv.spawnEvery * 1.2);
      if (this.activeCustomers().length < lv.maxCustomers) this.spawnCustomer();
    }
  }

  moveEntity(e, dt, speed) {
    if (!e.path || !e.path.length) return true;
    let remaining = speed * dt;
    while (remaining > 0 && e.path.length) {
      const wp = e.path[0];
      const dx = wp.x - e.x;
      const dz = wp.z - e.z;
      const dl = Math.hypot(dx, dz);
      if (dl < 0.06) {
        e.path.shift();
        continue;
      }
      const step = Math.min(remaining, dl);
      const res = resolveCircle(e.x + (dx / dl) * step, e.z + (dz / dl) * step, ENTITY_RADIUS, ENTITY_BOUNDS);
      const moved = Math.hypot(res.x - e.x, res.z - e.z);
      e.x = res.x;
      e.z = res.z;
      e.facing = Math.atan2(dx, dz);
      e.walk = (e.walk || 0) + dt * 9;
      remaining -= step;
      if (moved < step * 0.2) break; // blocked, retry next frame
    }
    return e.path.length === 0;
  }

  onArrive(c) {
    switch (c.state) {
      case 'toShelf':
        c.state = 'picking';
        c.pickTimer = rnd(this.rng, 0.8, 1.35);
        break;
      case 'toQueue':
        c.state = 'inQueue';
        break;
      case 'toCounter':
        c.state = 'atCounter';
        this.emit('atCounter', { id: c.id, laneId: c.laneId });
        break;
      case 'leaving':
      case 'leavingAngry':
        c.state = 'gone';
        break;
      default:
        break;
    }
  }

  checkSlip(c) {
    for (const sp of this.spills) {
      if (!sp.active || c.slipFlags[sp.id]) continue;
      if (dist(c, sp) > sp.r + 0.35) continue;
      c.slipFlags[sp.id] = true;
      c.patience -= 0.32;
      this.stats.slipCount++;
      sp.hits++;
      this.emit('slip', { customerId: c.id, spillId: sp.id, x: sp.x, z: sp.z });
      if (c.patience <= 0) {
        this.loseCustomer(c, 'slipped');
        return;
      }
    }
  }

  updateCustomers(dt) {
    const lv = this.level;
    const drain = lv.queueDrain ?? 1.3;
    for (const c of this.customers) {
      if (c.state === 'gone') continue;
      const leaving = c.state === 'leaving' || c.state === 'leavingAngry';
      if (!leaving) {
        let rate = 1;
        if (c.state === 'toCounter' || c.state === 'atCounter') rate = drain;
        else if (c.state === 'toQueue' || c.state === 'inQueue') rate = drain * 0.9;
        c.patience -= (dt / c.maxPatience) * rate;
        if (c.patience <= 0) {
          this.loseCustomer(c, 'impatient');
          continue;
        }
      }
      switch (c.state) {
        case 'toShelf':
        case 'toQueue':
        case 'toCounter':
        case 'leaving':
        case 'leavingAngry':
          if (this.moveEntity(c, dt, c.speed)) this.onArrive(c);
          break;
        case 'picking':
          c.pickTimer -= dt;
          if (c.pickTimer <= 0) this.finishPicking(c);
          break;
        default:
          break;
      }
      if (c.state !== 'gone' && !leaving) this.checkSlip(c);
    }
    this.customers = this.customers.filter((c) => c.state !== 'gone');
  }

  updateLanes() {
    for (const lane of this.lanes) {
      if (!lane.active) continue;
      // promote the next waiting customer to the service spot
      let guard = 0;
      while (lane.customerId === null && lane.queue.length && guard++ < 4) {
        const cid = lane.queue[0];
        const c = this.getCustomer(cid);
        const valid =
          c &&
          c.laneId === lane.id &&
          c.state !== 'gone' &&
          c.state !== 'leaving' &&
          c.state !== 'leavingAngry' &&
          c.state !== 'atCounter';
        lane.queue.shift();
        if (!valid) continue;
        lane.customerId = c.id;
        c.state = 'toCounter';
        c.slotIndex = -1;
        c.path = findPath({ x: c.x, z: c.z }, { x: lane.x, z: L.serviceZ });
      }
      // reposition waiting customers
      lane.queue.forEach((cid, i) => {
        const c = this.getCustomer(cid);
        if (!c || c.laneId !== lane.id) return;
        if (c.state === 'toShelf' || c.state === 'picking') return;
        if (c.slotIndex !== i) {
          c.slotIndex = i;
          c.state = 'toQueue';
          c.path = findPath({ x: c.x, z: c.z }, { x: lane.x, z: L.serviceZ + L.queueGap * (i + 1) });
        }
      });
    }
  }

  // ---------- spills ----------
  updateSpills(dt) {
    const lv = this.level;
    if (!lv.features.spills) return;
    this.spillTimer -= dt;
    if (this.spillTimer > 0) return;
    this.spillTimer = rnd(this.rng, lv.spillEvery * 0.75, lv.spillEvery * 1.3);
    if (this.spills.length >= (lv.maxSpills ?? 2)) return;
    this.spawnSpill();
  }

  spawnSpill() {
    const spots = spillSpots().filter(
      (p) => !this.spills.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < 2.6),
    );
    if (!spots.length) return null;
    // keep spills away from the store room and the cashier's own corner
    const usable = spots.filter((p) => !(p.x > 6.4 && p.z > 3.0 && p.z < 6.0));
    const pool = usable.length ? usable : spots;
    const p = pool[Math.floor(this.rng() * pool.length)];
    const sp = { id: this.nextSpillId++, x: p.x, z: p.z, r: 0.95, active: true, hits: 0, age: 0 };
    this.spills.push(sp);
    this.emit('spill', { id: sp.id, x: sp.x, z: sp.z });
    return sp;
  }

  completeClean(id) {
    const i = this.spills.findIndex((s) => s.id === id);
    if (i < 0) return false;
    const [sp] = this.spills.splice(i, 1);
    this.stats.cleaned++;
    this.emit('clean', { id: sp.id, x: sp.x, z: sp.z });
    return true;
  }

  // ---------- expiry ----------
  updateExpiry(dt) {
    const lv = this.level;
    if (!lv.features.expiry) return;
    this.expiryTimer -= dt;
    if (this.expiryTimer > 0) return;
    this.expiryTimer = rnd(this.rng, lv.expiryEvery * 0.75, lv.expiryEvery * 1.25);
    const cands = this.shelves.filter((s) => s.expired < 2 && s.stock > 0);
    if (!cands.length) return;
    const s = cands[Math.floor(this.rng() * cands.length)];
    s.expired++;
    this.emit('expiredSpawn', { shelfId: s.id });
  }

  removeExpired(shelfId) {
    const s = this.shelves[shelfId];
    if (!s || s.expired <= 0) return false;
    s.expired--;
    this.stats.wasted++;
    this.emit('trash', { shelfId: s.id });
    return true;
  }

  // ---------- staff ----------
  assignStaff(task) {
    if (!this.staff) return;
    const lv = this.level;
    const s = this.staff;
    if (s.task === task) return;

    // close the helper's register when they stop billing
    if (s.task === 'billing' && task !== 'billing' && lv.lanes > 1) {
      const lane1 = this.lanes[1];
      const lane0 = this.lanes[0];
      lane1.active = false;
      const moved = [...lane1.queue];
      if (lane1.customerId !== null) moved.unshift(lane1.customerId);
      lane1.queue = [];
      lane1.customerId = null;
      for (const id of moved) {
        const c = this.getCustomer(id);
        if (!c) continue;
        c.laneId = 0;
        c.slotIndex = -1;
        lane0.queue.push(id);
      }
      for (const id of lane0.queue) {
        const c = this.getCustomer(id);
        if (c) c.slotIndex = -1;
      }
    }
    if (task === 'billing' && lv.lanes > 1) this.lanes[1].active = true;

    s.task = task;
    s.path = [];
    s.channel = 0;
    s.actCooldown = 0;
    s.scanCooldown = 0;
    this.emit('staff', { task });
  }

  updateStaff(dt) {
    const s = this.staff;
    const lv = this.level;
    if (s.actCooldown > 0) s.actCooldown = Math.max(0, s.actCooldown - dt);
    if (s.scanCooldown > 0) s.scanCooldown = Math.max(0, s.scanCooldown - dt);
    this.moveEntity(s, dt, STAFF_SPEED);
    switch (s.task) {
      case 'billing':
        this.staffBilling(s, lv);
        break;
      case 'restock':
        this.staffRestock(s, dt);
        break;
      case 'clean':
        this.staffClean(s, dt);
        break;
      case 'expiry':
        this.staffExpiry(s, dt);
        break;
      default:
        break;
    }
  }

  _staffGo(s, point) {
    if (s.path.length) return;
    const d = Math.hypot(point.x - s.x, point.z - s.z);
    if (d < 0.5) return;
    s.path = findPath({ x: s.x, z: s.z }, point);
  }

  staffBilling(s, lv) {
    const lane = lv.lanes > 1 && this.lanes[1].active ? this.lanes[1] : this.lanes[0];
    const station = { x: lane.x, z: 4.6 };
    if (s.path.length) return;
    const d = Math.hypot(station.x - s.x, station.z - s.z);
    if (d > 0.7) {
      s.path = findPath({ x: s.x, z: s.z }, station);
      return;
    }
    if (s.scanCooldown > 0) return;
    const order = [lane, ...this.lanes.filter((l) => l !== lane && l.active)];
    for (const l of order) {
      const c = l.customerId != null ? this.getCustomer(l.customerId) : null;
      if (c && c.state === 'atCounter' && c.items.some((i) => !i.scanned)) {
        this.scanNext(c);
        s.scanCooldown = lv.staffScanGap ?? 0.7;
        break;
      }
    }
  }

  staffRestock(s) {
    if (s.actCooldown > 0) return;
    if (s.path.length) return;
    if (!s.carry) {
      if (this.crates.boxesLeft <= 0) {
        // nothing to carry: wait near the store room door
        this._staffGo(s, { x: 0, z: -9.6 });
        return;
      }
      let best = null;
      let bd = Infinity;
      for (const c of L.crates) {
        const stand = { x: c.x, z: c.z + 1.7 };
        const d = Math.hypot(stand.x - s.x, stand.z - s.z);
        if (d < bd) { bd = d; best = stand; }
      }
      if (bd < 1.4) {
        if (this.crates.boxesLeft !== Infinity) this.crates.boxesLeft--;
        s.carry = true;
        s.actCooldown = 0.35;
        this.emit('pickup', { by: 'staff' });
      } else if (best) {
        s.path = findPath({ x: s.x, z: s.z }, best);
      }
      return;
    }
    const cands = this.shelves.filter((sh) => sh.stock < sh.capacity);
    if (!cands.length) return;
    cands.sort((a, b) => a.stock - b.stock || a.id - b.id);
    const sh = cands[0];
    const aisleX = nearestAisle(sh, s.x);
    const standZ = clamp(s.z, L.shelfZ - L.shelfLen / 2 + 0.9, L.shelfZ + L.shelfLen / 2 - 0.9);
    const stand = { x: aisleX, z: standZ };
    const d = Math.hypot(stand.x - s.x, stand.z - s.z);
    if (d < 1.7) {
      sh.stock = sh.capacity;
      s.carry = false;
      this.stats.restocked++;
      s.actCooldown = 0.4;
      this.emit('restock', { shelfId: sh.id, by: 'staff' });
    } else {
      s.path = findPath({ x: s.x, z: s.z }, stand);
    }
  }

  staffClean(s, dt) {
    if (!this.spills.length) {
      if (s.path.length === 0) this._staffGo(s, { x: 12.4, z: 4.4 });
      return;
    }
    let best = null;
    let bd = Infinity;
    for (const sp of this.spills) {
      const d = Math.hypot(sp.x - s.x, sp.z - s.z);
      if (d < bd) { bd = d; best = sp; }
    }
    if (!best) return;
    if (bd < 1.15) {
      s.path = [];
      s.channel += dt;
      if (s.channel >= 0.9) {
        s.channel = 0;
        s.actCooldown = 0.3;
        this.completeClean(best.id);
      }
    } else {
      s.channel = 0;
      this._staffGo(s, { x: best.x, z: best.z });
    }
  }

  staffExpiry(s, dt) {
    const cands = this.shelves.filter((sh) => sh.expired > 0);
    if (!cands.length) {
      s.channel = 0;
      if (s.path.length === 0) this._staffGo(s, { x: 6.4, z: 2.9 });
      return;
    }
    let best = null;
    let bd = Infinity;
    for (const sh of cands) {
      const aisleX = nearestAisle(sh, s.x);
      const d = Math.hypot(aisleX - s.x, L.shelfZ - s.z);
      if (d < bd) { bd = d; best = sh; }
    }
    const aisleX = nearestAisle(best, s.x);
    const standZ = clamp(s.z, L.shelfZ - L.shelfLen / 2 + 0.9, L.shelfZ + L.shelfLen / 2 - 0.9);
    const stand = { x: aisleX, z: standZ };
    const d = Math.hypot(stand.x - s.x, stand.z - s.z);
    if (d < 1.8) {
      s.path = [];
      s.channel += dt;
      if (s.channel >= 0.7) {
        s.channel = 0;
        s.actCooldown = 0.35;
        this.removeExpired(best.id);
      }
    } else {
      s.channel = 0;
      this._staffGo(s, stand);
    }
  }

  // ---------- targets / finish ----------
  checkTarget() {
    const t = this.level.target;
    const met = this.stats.served >= t.served && this.stats.money >= t.money;
    if (met && !this.targetReached) {
      this.targetReached = true;
      this.emit('targetReached', {});
    }
  }

  finish() {
    if (!this.running) return;
    this.running = false;
    this.finished = true;
    this.stars = computeStars(this.level, {
      served: this.stats.served,
      money: this.stats.money,
      happiness: this.happiness,
    });
    this.emit('levelEnd', { stars: this.stars });
  }

  getSummary() {
    const lv = this.level;
    const passed = this.stars >= 1;
    return {
      levelId: lv.id,
      levelName: lv.name,
      stars: this.stars,
      passed,
      served: this.stats.served,
      lost: this.stats.lost,
      wasted: this.stats.wasted,
      cleaned: this.stats.cleaned,
      restocked: this.stats.restocked,
      money: this.stats.money,
      happiness: Math.round(this.happiness),
      timeLeft: Math.ceil(this.timeLeft),
      target: lv.target,
      tip: lv.tip,
    };
  }
}
