// Static store layout + lightweight navigation helper.
// World axes: +X = east (screen right), +Z = south (screen down / toward camera), -Z = north.
// The store floor spans x [-14, 14], z [-14, 13]. The store room is the northern strip (z < -8.5).

export const LAYOUT = {
  floor: { x1: -14, x2: 14, z1: -14, z2: 13 },
  playerBounds: { x1: -13.4, x2: 13.4, z1: -13.4, z2: 12.2 },
  wallHeight: 2.8,
  walls: [
    { name: 'north', x1: -14.3, x2: 14.3, z1: -14.35, z2: -14.0 },
    { name: 'west', x1: -14.35, x2: -14.0, z1: -14.3, z2: 13.3 },
    { name: 'east', x1: 14.0, x2: 14.35, z1: -14.3, z2: 13.3 },
    { name: 'southL', x1: -14.3, x2: 1.6, z1: 13.0, z2: 13.3 },
    { name: 'southR', x1: 4.4, x2: 14.3, z1: 13.0, z2: 13.3 },
  ],
  divider: { z: -8.5, thickness: 0.35, height: 2.1, gap: 3.5 },
  shelves: [
    { id: 0, x: -9.5, price: 4, color: '#ff7d7d', aisles: [-12.2, -7.75] },
    { id: 1, x: -6.0, price: 5, color: '#ffc94d', aisles: [-7.75, -4.25] },
    { id: 2, x: -2.5, price: 6, color: '#6fc3ff', aisles: [-4.25, -0.75] },
    { id: 3, x: 1.0, price: 7, color: '#69e2a4', aisles: [-0.75, 2.75] },
    { id: 4, x: 4.5, price: 8, color: '#b79bff', aisles: [2.75, 6.4] },
  ],
  shelfZ: -1.6,
  shelfLen: 6.4,
  shelfDepth: 1.0,
  shelfCapacity: 6,
  aisles: [-12.2, -7.75, -4.25, -0.75, 2.75],
  frontZ: 2.9,
  backZ: -6.0,
  counter: { x1: 6.6, x2: 12.6, z1: 5.6, z2: 6.6, height: 1.05 },
  lanes: [{ x: 7.6 }, { x: 11.0 }],
  serviceZ: 7.45,
  queueGap: 1.0,
  entrance: { x: 3.0, innerZ: 12.4, outerZ: 15.0 },
  crates: [
    { id: 0, x: -8.0, z: -11.4 },
    { id: 1, x: -3.2, z: -11.4 },
    { id: 2, x: 2.0, z: -11.4 },
    { id: 3, x: 7.2, z: -11.4 },
  ],
  playerStart: { x: 7.6, z: 4.4 },
  staffHome: { x: 9.2, z: 4.4 },
};

export const OBSTACLES = (() => {
  const list = [];
  const halfLen = LAYOUT.shelfLen / 2;
  for (const s of LAYOUT.shelves) {
    list.push({ x1: s.x - 0.55, x2: s.x + 0.55, z1: LAYOUT.shelfZ - halfLen, z2: LAYOUT.shelfZ + halfLen });
  }
  const c = LAYOUT.counter;
  list.push({ x1: c.x1, x2: c.x2, z1: c.z1, z2: c.z2 });
  for (const cr of LAYOUT.crates) {
    list.push({ x1: cr.x - 0.72, x2: cr.x + 0.72, z1: cr.z - 0.72, z2: cr.z + 0.72 });
  }
  const d = LAYOUT.divider;
  list.push({ x1: -14, x2: -d.gap, z1: d.z - d.thickness / 2, z2: d.z + d.thickness / 2 });
  list.push({ x1: d.gap, x2: 14, z1: d.z - d.thickness / 2, z2: d.z + d.thickness / 2 });
  for (const w of LAYOUT.walls) list.push(w);
  return list;
})();

// Customers and staff may walk out through the entrance door (z up to the pavement).
export const ENTITY_BOUNDS = { x1: -13.4, x2: 13.4, z1: -13.4, z2: 16.0 };

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// --- segment / rectangle intersection (Liang-Barsky) ---
function segHitsRect(x1, z1, x2, z2, r) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  let t0 = 0;
  let t1 = 1;
  const p = [-dx, dx, -dz, dz];
  const q = [x1 - r.x1, r.x2 - x1, z1 - r.z1, r.z2 - z1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return true;
}

export function clearLine(a, b) {
  for (const r of OBSTACLES) {
    if (segHitsRect(a.x, a.z, b.x, b.z, r)) return false;
  }
  return true;
}

// --- navigation nodes (static) ---
function buildNodes() {
  const nodes = [];
  const push = (x, z, tag) => {
    if (!nodes.some((n) => Math.abs(n.x - x) < 0.01 && Math.abs(n.z - z) < 0.01)) nodes.push({ x, z, tag });
  };
  for (const x of [-12.2, -7.75, -4.25, -0.75, 2.75, 6.4]) push(x, LAYOUT.frontZ, 'front');
  for (const x of [-12.2, -7.75, -4.25, -0.75, 0, 2.75, 6.4]) push(x, LAYOUT.backZ, 'back');
  push(7.6, 4.4, 'cashier');
  push(11.0, 4.4, 'cashier');
  push(7.6, LAYOUT.serviceZ, 'service');
  push(11.0, LAYOUT.serviceZ, 'service');
  push(6.4, LAYOUT.serviceZ, 'plaza');
  push(LAYOUT.entrance.x, LAYOUT.entrance.innerZ, 'entrance');
  push(LAYOUT.entrance.x, LAYOUT.entrance.outerZ, 'outside');
  push(0, -9.9, 'store');
  for (const c of LAYOUT.crates) push(c.x, c.z + 1.6, 'crate');
  return nodes;
}

const NODES = buildNodes();
const ADJ = NODES.map((a, i) =>
  NODES.map((b, j) => (i !== j && clearLine(a, b) ? true : false)),
);

function simplify(path) {
  const out = [];
  for (const p of path) {
    const last = out[out.length - 1];
    if (last && dist(last, p) < 0.15) continue;
    out.push(p);
  }
  // drop collinear midpoints
  const res = [];
  for (let i = 0; i < out.length; i++) {
    const a = res[res.length - 1];
    const b = out[i];
    const c = out[i + 1];
    if (a && c) {
      const abx = b.x - a.x, abz = b.z - a.z;
      const bcx = c.x - b.x, bcz = c.z - b.z;
      const cross = Math.abs(abx * bcz - abz * bcx);
      if (cross < 1e-4 && abx * bcx + abz * bcz > 0) continue;
    }
    res.push(b);
  }
  return res;
}

/** Shortest walkable path from `from` to `to`, returned as waypoints (last one is `to`). */
export function findPath(from, to) {
  const target = { x: to.x, z: to.z };
  if (dist(from, target) < 0.05) return [];
  if (clearLine(from, target)) return [target];
  const n = NODES.length;
  const d = new Array(n).fill(Infinity);
  const prev = new Array(n).fill(-1);
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    if (clearLine(from, NODES[i])) d[i] = dist(from, NODES[i]);
  }
  for (let k = 0; k < n; k++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) if (!used[i] && d[i] < best) { best = d[i]; u = i; }
    if (u < 0) break;
    used[u] = true;
    for (let v = 0; v < n; v++) {
      if (!ADJ[u][v]) continue;
      const nd = d[u] + dist(NODES[u], NODES[v]);
      if (nd < d[v]) { d[v] = nd; prev[v] = u; }
    }
  }
  let end = -1;
  let total = Infinity;
  for (let i = 0; i < n; i++) {
    if (d[i] === Infinity) continue;
    if (!clearLine(NODES[i], target)) continue;
    const t = d[i] + dist(NODES[i], target);
    if (t < total) { total = t; end = i; }
  }
  if (end < 0) return [target];
  const path = [];
  let cur = end;
  let guard = 0;
  while (cur >= 0 && guard++ < n + 2) {
    path.unshift({ x: NODES[cur].x, z: NODES[cur].z });
    cur = prev[cur];
  }
  path.push(target);
  return simplify(path);
}

/** Push a circle out of every obstacle. Returns a clamped, walkable centre. */
export function resolveCircle(x, z, r, bounds = LAYOUT.playerBounds) {
  let px = x;
  let pz = z;
  for (let iter = 0; iter < 2; iter++) {
    for (const o of OBSTACLES) {
      const cx = clamp(px, o.x1, o.x2);
      const cz = clamp(pz, o.z1, o.z2);
      const dx = px - cx;
      const dz = pz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-6) {
        const dl = Math.sqrt(d2);
        const push = r - dl;
        px += (dx / dl) * push;
        pz += (dz / dl) * push;
      } else {
        const left = px - o.x1;
        const right = o.x2 - px;
        const top = pz - o.z1;
        const bottom = o.z2 - pz;
        const m = Math.min(left, right, top, bottom);
        if (m === left) px = o.x1 - r;
        else if (m === right) px = o.x2 + r;
        else if (m === top) pz = o.z1 - r;
        else pz = o.z2 + r;
      }
    }
  }
  return { x: clamp(px, bounds.x1, bounds.x2), z: clamp(pz, bounds.z1, bounds.z2) };
}

export function nearestAisle(shelf, px) {
  let best = shelf.aisles[0];
  let bd = Infinity;
  for (const a of shelf.aisles) {
    const dd = Math.abs(a - px);
    if (dd < bd) { bd = dd; best = a; }
  }
  return best;
}

/** Points where customers can walk through a spill (used for spawning spills where they matter). */
export function spillSpots() {
  const spots = [];
  for (const x of LAYOUT.aisles) {
    spots.push({ x, z: -3.0 });
    spots.push({ x, z: 0.2 });
    spots.push({ x, z: LAYOUT.frontZ });
  }
  spots.push({ x: 0.5, z: LAYOUT.frontZ });
  spots.push({ x: 4.0, z: LAYOUT.frontZ });
  spots.push({ x: 5.6, z: 9.6 });
  spots.push({ x: 7.6, z: 10.6 });
  spots.push({ x: 4.2, z: 11.6 });
  spots.push({ x: -4.25, z: LAYOUT.backZ });
  return spots;
}
