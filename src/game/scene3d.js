// Supermarket Rush — Three.js scene: bright low-poly cartoon supermarket, characters, effects and picking.
import * as THREE from 'three';
import { LAYOUT as L } from './layout.js';

const DEG = Math.PI / 180;
const TILT = 52 * DEG; // camera elevation
const FOV = 42;
const PORTRAIT_WIDTH = 15.5;

const SHIRTS = ['#ff6b6b', '#4dabf7', '#51cf66', '#ffd43b', '#cc5de8', '#ff922b', '#20c997', '#f06595'];
const PANTS = ['#3b5b8c', '#4a4e69', '#2f6f5e', '#7a4a2f', '#3d3d55', '#5c6b73'];
const SKINS = ['#f8d5b5', '#eab68c', '#c98d62', '#9c6644', '#f3e0c8', '#b07a55'];
const HAIRS = ['#2b2b33', '#5c3b21', '#a1552a', '#d9b26f', '#3d3d4d', '#1f1f26'];

const TASK_BADGE = {
  idle: { letter: 'Z', color: '#8d99ae', title: 'Idle' },
  billing: { letter: '$', color: '#2fb3a3', title: 'Billing' },
  restock: { letter: 'R', color: '#e08e2b', title: 'Restock' },
  clean: { letter: 'C', color: '#3a86ff', title: 'Clean' },
  expiry: { letter: 'E', color: '#e63946', title: 'Expiry' },
};

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function labelTexture(text, opts = {}) {
  const { bg = null, fg = '#ffffff', stroke = null, size = 64, pad = 22, border = null } = opts;
  const font = `800 ${size}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
  const probe = makeCanvas(4, 4).getContext('2d');
  probe.font = font;
  const tw = Math.ceil(probe.measureText(text).width);
  const c = makeCanvas(Math.max(8, tw + pad * 2), size + pad * 2);
  const ctx = c.getContext('2d');
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (bg) {
    ctx.fillStyle = bg;
    roundRect(ctx, 2, 2, c.width - 4, c.height - 4, (size + pad * 2) * 0.3);
    ctx.fill();
    if (border) {
      ctx.lineWidth = size * 0.08;
      ctx.strokeStyle = border;
      ctx.stroke();
    }
  }
  if (stroke) {
    ctx.lineWidth = size * 0.16;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke;
    ctx.strokeText(text, c.width / 2, c.height / 2 + size * 0.04);
  }
  ctx.fillStyle = fg;
  ctx.fillText(text, c.width / 2, c.height / 2 + size * 0.04);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: c.width / c.height };
}

function tileTexture(a, b, line, tiles = 4, px = 512) {
  const c = makeCanvas(px, px);
  const ctx = c.getContext('2d');
  const s = px / tiles;
  for (let i = 0; i < tiles; i++) {
    for (let j = 0; j < tiles; j++) {
      ctx.fillStyle = (i + j) % 2 ? a : b;
      ctx.fillRect(i * s, j * s, s, s);
    }
  }
  ctx.strokeStyle = line;
  ctx.lineWidth = 3;
  for (let i = 0; i <= tiles; i++) {
    ctx.beginPath();
    ctx.moveTo(i * s, 0);
    ctx.lineTo(i * s, px);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i * s);
    ctx.lineTo(px, i * s);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

export class Scene3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.bgDay = new THREE.Color('#e3f3ef');
    this.bgNight = new THREE.Color('#111a33');
    this.scene.background = this.bgDay.clone();

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 260);
    this.dir = new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT)).normalize();
    this.focus = new THREE.Vector3(0, 0, 1.1);
    this.camTarget = new THREE.Vector3(0, 0, 1.1);
    this.camDist = 32;
    this.portrait = false;

    this.time = 0;
    this.dim = false;

    this._geo = new Map();
    this._mats = new Map();
    this.pickables = new Set();
    this.floats = [];
    this.taps = [];
    this.tapGeo = new THREE.RingGeometry(0.3, 0.42, 24);
    this.tapMat = this._basic('#ffffff', { transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false });

    this.shelfViews = [];
    this.crateViews = [];
    this.customerViews = new Map();
    this.spillViews = new Map();
    this.laneItems = [{ items: [] }, { items: [] }];

    this.whiteTex = (() => {
      const c = makeCanvas(4, 4);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 4, 4);
      return new THREE.CanvasTexture(c);
    })();

    this._buildLights();
    this._buildStore();
    this._buildShelves();
    this._buildCounter();
    this._buildCrates();
    this._buildEntrance();
    this._buildDecor();
    this._buildActors();

    this.resize();
  }

  // ---------------------------------------------------------------- helpers
  _mat(color, extra) {
    const key = extra ? `${color}|${JSON.stringify(extra)}` : color;
    let m = this._mats.get(key);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color, ...(extra || {}) });
      this._mats.set(key, m);
    }
    return m;
  }

  _basic(color, extra) {
    const key = `basic|${color}|${extra ? JSON.stringify(extra) : ''}`;
    let m = this._mats.get(key);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color, ...(extra || {}) });
      this._mats.set(key, m);
    }
    return m;
  }

  _geoBox(w, h, d) {
    const key = `b|${w}|${h}|${d}`;
    let g = this._geo.get(key);
    if (!g) {
      g = new THREE.BoxGeometry(w, h, d);
      this._geo.set(key, g);
    }
    return g;
  }

  _box(w, h, d, color, x, y, z, opts = {}) {
    const m = new THREE.Mesh(this._geoBox(w, h, d), opts.basic ? this._basic(color) : this._mat(color));
    m.position.set(x, y, z);
    m.castShadow = opts.cast !== false;
    m.receiveShadow = !!opts.receive;
    if (opts.hit) m.userData.hit = opts.hit;
    (opts.parent || this.scene).add(m);
    if (opts.hit && opts.pick !== false) this.pickables.add(m);
    return m;
  }

  _sprite(text, opts = {}) {
    const { tex, aspect } = labelTexture(text, opts);
    const height = opts.height ?? 0.5;
    const spr = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }),
    );
    spr.scale.set(height * aspect, height, 1);
    spr.renderOrder = opts.renderOrder ?? 4;
    return spr;
  }

  _planeSign(tex, w, h, x, y, z, rotY = 0) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true }),
    );
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotY;
    this.scene.add(mesh);
    return mesh;
  }

  // ---------------------------------------------------------------- lights
  _buildLights() {
    this.hemi = new THREE.HemisphereLight('#ffffff', '#ffe4bd', 1.85);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight('#fff4dd', 1.9);
    this.sun.position.set(13, 26, 11);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -19;
    sc.right = 19;
    sc.top = 19;
    sc.bottom = -19;
    sc.near = 4;
    sc.far = 72;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.sun);
    this.sun.target.position.set(0, 0, 0);
    this.scene.add(this.sun.target);

    this.fill = new THREE.DirectionalLight('#e2f2ff', 0.5);
    this.fill.position.set(-14, 12, 18);
    this.scene.add(this.fill);

    this.lamps = new THREE.Group();
    for (const [x, z] of [[0, 0], [9.6, 6.1], [-5.5, -6], [3, 11.5]]) {
      const pl = new THREE.PointLight('#ffd08a', 0, 15, 1.5);
      pl.position.set(x, 2.8, z);
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.17, 8, 6),
        this._basic('#ffe9ad'),
      );
      bulb.position.set(x, 2.85, z);
      this.lamps.add(pl, bulb);
    }
    this.lamps.visible = false;
    this.scene.add(this.lamps);

    this.playerLamp = new THREE.PointLight('#fff2cf', 0, 10, 1.8);
    this.playerLamp.position.set(7.6, 2.4, 4.4);
    this.scene.add(this.playerLamp);
  }

  setDim(on) {
    this.dim = !!on;
    this.hemi.intensity = on ? 0.5 : 1.85;
    this.sun.intensity = on ? 0.42 : 1.9;
    this.fill.intensity = on ? 0.12 : 0.5;
    this.scene.background.copy(on ? this.bgNight : this.bgDay);
    this.lamps.visible = on;
    for (const child of this.lamps.children) {
      if (child.isPointLight) child.intensity = on ? 38 : 0;
    }
    this.playerLamp.intensity = on ? 18 : 0;
  }

  // ---------------------------------------------------------------- store shell
  _buildStore() {
    // outside ground + pavement
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120),
      this._mat('#c3e6d2'),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.08;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const paveTex = tileTexture('#d5dce4', '#cbd3dc', '#bcc5d1', 4, 256);
    paveTex.repeat.set(28 / 4, 5.4 / 4);
    const pave = new THREE.Mesh(
      new THREE.PlaneGeometry(28, 5.4),
      new THREE.MeshLambertMaterial({ map: paveTex }),
    );
    pave.rotation.x = -Math.PI / 2;
    pave.position.set(0, -0.03, 15.7);
    pave.receiveShadow = true;
    this.scene.add(pave);

    const road = new THREE.Mesh(new THREE.PlaneGeometry(60, 7), this._mat('#8f9aa8'));
    road.rotation.x = -Math.PI / 2;
    road.position.set(0, -0.05, 22);
    this.scene.add(road);
    for (let i = -3; i <= 3; i++) {
      const dash = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.3), this._basic('#fff7d6'));
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(i * 4.5, -0.04, 22);
      this.scene.add(dash);
    }

    // shop floor
    const floorTex = tileTexture('#fffaf0', '#f4e8d2', '#e6d6b8');
    floorTex.repeat.set(28 / 8, 21.5 / 8);
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(28, 21.5),
      new THREE.MeshLambertMaterial({ map: floorTex }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, 2.25);
    floor.receiveShadow = true;
    floor.userData.hit = { kind: 'floor' };
    this.scene.add(floor);
    this.floor = floor;
    this.pickables.add(floor);

    // store room floor
    const roomTex = tileTexture('#e2e8f1', '#d6dde8', '#c6cfdd');
    roomTex.repeat.set(28 / 8, 5.5 / 8);
    const roomFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(28, 5.5),
      new THREE.MeshLambertMaterial({ map: roomTex }),
    );
    roomFloor.rotation.x = -Math.PI / 2;
    roomFloor.position.set(0, 0.004, -11.25);
    roomFloor.receiveShadow = true;
    this.scene.add(roomFloor);

    // walls
    const wallCol = '#fbf5e7';
    const capCol = '#2fb3a3';
    // north
    this._box(28.6, 2.6, 0.35, wallCol, 0, 1.3, -14.175, { receive: true });
    this._box(28.7, 0.3, 0.47, capCol, 0, 2.72, -14.175);
    // west + east
    this._box(0.35, 2.2, 27.6, wallCol, -14.175, 1.1, -0.5, { receive: true });
    this._box(0.47, 0.3, 27.7, capCol, -14.175, 2.32, -0.5);
    this._box(0.35, 2.2, 27.6, wallCol, 14.175, 1.1, -0.5, { receive: true });
    this._box(0.47, 0.3, 27.7, capCol, 14.175, 2.32, -0.5);
    // south low wall (kept low so it never hides the shop floor)
    this._box(15.9, 0.48, 0.3, wallCol, -6.35, 0.24, 13.15, { receive: true });
    this._box(9.9, 0.48, 0.3, wallCol, 9.35, 0.24, 13.15, { receive: true });
    this._box(15.9, 0.1, 0.36, capCol, -6.35, 0.52, 13.15);
    this._box(9.9, 0.1, 0.36, capCol, 9.35, 0.52, 13.15);

    // store room divider with doorway gap
    const dz = L.divider.z;
    this._box(10.5, 1.5, 0.3, '#fff2d9', -8.75, 0.75, dz, { receive: true });
    this._box(10.5, 1.5, 0.3, '#fff2d9', 8.75, 0.75, dz, { receive: true });
    this._box(10.5, 0.18, 0.4, capCol, -8.75, 1.56, dz);
    this._box(10.5, 0.18, 0.4, capCol, 8.75, 1.56, dz);
    // doorway posts
    this._box(0.3, 2.0, 0.34, capCol, -3.6, 1.0, dz);
    this._box(0.3, 2.0, 0.34, capCol, 3.6, 1.0, dz);
    this._box(7.5, 0.24, 0.34, capCol, 0, 2.05, dz);

    const roomSign = this._sprite('STORE ROOM', { bg: '#2fb3a3', fg: '#ffffff', height: 0.56, border: '#ffffff' });
    roomSign.position.set(0, 1.45, dz + 0.3);
    this.scene.add(roomSign);

    // store banner on the north wall
    const { tex: bannerTex } = labelTexture('SUPERMARKET  RUSH', {
      bg: '#ff7a59',
      fg: '#ffffff',
      size: 92,
      pad: 34,
      border: '#ffe066',
    });
    this._planeSign(bannerTex, 9.4, 9.4 / (bannerTex.image.width / bannerTex.image.height), 0, 1.72, -13.96);
  }

  // ---------------------------------------------------------------- shelves
  _buildShelves() {
    const len = L.shelfLen;
    const capacity = L.shelfCapacity;
    const boards = 3;
    const perSide = 6;
    const total = boards * perSide * 2;
    const prodGeo = this._geoBox(0.28, 0.28, 0.46);

    for (const s of L.shelves) {
      const g = new THREE.Group();
      g.position.set(s.x, 0, L.shelfZ);
      this.scene.add(g);
      const hit = { kind: 'shelf', id: s.id };

      this._box(1.0, 0.16, len, '#2a9d8f', 0, 0.08, 0, { parent: g, hit, receive: true });
      this._box(0.2, 1.52, len - 0.18, '#eef2f7', 0, 0.92, 0, { parent: g, hit });
      for (const side of [-1, 1]) {
        for (let b = 0; b < boards; b++) {
          this._box(0.46, 0.07, len - 0.2, '#dfe6ee', side * 0.3, 0.42 + b * 0.44, 0, { parent: g, hit, cast: false });
        }
      }
      for (const e of [-1, 1]) {
        this._box(0.98, 1.5, 0.1, s.color, 0, 0.8, e * (len / 2 - 0.04), { parent: g, hit });
      }
      this._box(0.92, 0.26, len - 0.16, s.color, 0, 1.72, 0, { parent: g, hit });

      // products
      const mat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
      const inst = new THREE.InstancedMesh(prodGeo, mat, total);
      inst.castShadow = true;
      inst.userData.hit = hit;
      const dummy = new THREE.Object3D();
      const base = new THREE.Color(s.color);
      const variants = [base.clone(), base.clone().lerp(new THREE.Color('#ffffff'), 0.42), base.clone().multiplyScalar(0.84)];
      let idx = 0;
      for (let b = 0; b < boards; b++) {
        for (const side of [-1, 1]) {
          for (let k = 0; k < perSide; k++) {
            dummy.position.set(side * 0.33, 0.455 + b * 0.44 + 0.14, -len / 2 + 0.56 + k * 1.05);
            dummy.rotation.set(0, 0, 0);
            dummy.updateMatrix();
            inst.setMatrixAt(idx, dummy.matrix);
            inst.setColorAt(idx, variants[(k + b + (side > 0 ? 1 : 0)) % 3]);
            idx++;
          }
        }
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.instanceColor.needsUpdate = true;
      inst.count = total;
      g.add(inst);
      this.pickables.add(inst);

      // price label at the south end of the shelf
      const priceLabel = this._sprite('$0', { bg: '#ffffff', fg: '#26323f', height: 0.52, border: s.color });
      priceLabel.position.set(s.x, 2.08, L.shelfZ + len / 2 + 0.05);
      this.scene.add(priceLabel);

      // expired marker
      const exp = new THREE.Group();
      exp.position.set(s.x, 0, L.shelfZ + len / 2 + 0.25);
      const cube = new THREE.Mesh(this._geoBox(0.5, 0.5, 0.5), this._basic('#ff3b30'));
      cube.position.y = 2.4;
      cube.castShadow = false;
      cube.userData.hit = { kind: 'expired', id: s.id };
      exp.add(cube);
      this.pickables.add(cube);
      const warn = this._sprite('!', { bg: '#ff3b30', fg: '#ffffff', height: 0.5, border: '#ffffff' });
      warn.position.y = 2.98;
      exp.add(warn);
      exp.visible = false;
      this.scene.add(exp);

      this.shelfViews[s.id] = { group: g, inst, total, capacity, priceLabel, exp, cube, warn };
    }
  }

  // ---------------------------------------------------------------- counter
  _buildCounter() {
    const c = L.counter;
    const cx = (c.x1 + c.x2) / 2;
    const cw = c.x2 - c.x1;
    const cz = (c.z1 + c.z2) / 2;
    const cd = c.z2 - c.z1;
    const hit = { kind: 'counter' };

    this._box(cw, 0.96, cd, '#2a9d8f', cx, 0.48, cz, { hit, receive: true });
    this._box(cw + 0.22, 0.12, cd + 0.2, '#fff8e7', cx, 1.01, cz, { hit });
    this._box(cw - 1.3, 0.04, cd - 0.42, '#68727e', cx, 1.08, cz, { hit, cast: false });
    this._box(cw - 0.3, 0.22, 0.05, '#ffd23f', cx, 0.34, c.z2 + 0.03, { cast: false });
    this._box(cw - 0.3, 0.1, 0.05, '#ffffff', cx, 0.62, c.z2 + 0.03, { cast: false });

    // registers
    for (const lane of L.lanes) {
      this._box(0.52, 0.36, 0.44, '#3a4a5a', lane.x + 0.95, 1.25, cz - 0.2);
      this._box(0.1, 0.42, 0.1, '#3a4a5a', lane.x + 0.95, 1.5, cz - 0.34, { cast: false });
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.44, 0.3),
        this._basic('#8ef0ff'),
      );
      screen.position.set(lane.x + 0.95, 1.72, cz - 0.36);
      screen.rotation.set(0.3, Math.PI, 0);
      this.scene.add(screen);
      this._box(0.5, 0.36, 0.05, '#26323f', lane.x + 0.95, 1.72, cz - 0.34).rotation.x = 0.3;
      // small "Lane" marker
      const sign = this._sprite('', { bg: '#2a9d8f', fg: '#ffffff', height: 0.4, border: '#ffffff' });
      sign.position.set(lane.x - 1.35, 1.5, cz + 0.25);
      this.scene.add(sign);
      sign.visible = false;
    }

    // queue marks
    for (const lane of L.lanes) {
      for (let k = 0; k < 4; k++) {
        const mark = new THREE.Mesh(
          new THREE.CircleGeometry(0.3, 14),
          new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false }),
        );
        mark.rotation.x = -Math.PI / 2;
        mark.position.set(lane.x, 0.012, L.serviceZ + k * L.queueGap);
        this.scene.add(mark);
      }
    }

    // closed barrier for lane 2
    const bar = new THREE.Group();
    bar.position.set(L.lanes[1].x, 0, L.serviceZ + 0.25);
    this._box(0.14, 1.1, 0.14, '#ff5a5a', -0.95, 0.55, 0, { parent: bar });
    this._box(0.14, 1.1, 0.14, '#ff5a5a', 0.95, 0.55, 0, { parent: bar });
    this._box(1.9, 0.16, 0.16, '#ff5a5a', 0, 0.95, 0, { parent: bar });
    for (const sx of [-0.55, 0.55]) this._box(0.3, 0.17, 0.17, '#ffffff', sx, 0.95, 0, { parent: bar, cast: false });
    const closed = this._sprite('CLOSED', { bg: '#ff5a5a', fg: '#ffffff', height: 0.46, border: '#ffffff' });
    closed.position.set(0, 1.5, 0);
    bar.add(closed);
    bar.visible = false;
    this.scene.add(bar);
    this.laneClosed = bar;

    // active-lane highlight frames are drawn as floor signs at each lane
    this.laneFloors = [];
    for (const lane of L.lanes) {
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(1.05, 1.25, 24),
        new THREE.MeshBasicMaterial({ color: '#2fb3a3', transparent: true, opacity: 0.35, depthWrite: false }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(lane.x, 0.01, 7.45);
      this.scene.add(ring);
      this.laneFloors.push(ring);
    }
  }

  // ---------------------------------------------------------------- crates
  _buildCrates() {
    for (const c of L.crates) {
      const g = new THREE.Group();
      g.position.set(c.x, 0, c.z);
      this.scene.add(g);
      const hit = { kind: 'crate', id: c.id };
      this._box(1.34, 0.16, 1.34, '#b98b5e', 0, 0.08, 0, { parent: g, hit, receive: true });
      const boxes = [];
      for (let i = 0; i < 3; i++) {
        const y = 0.16 + 0.3 + i * 0.6;
        const grp = new THREE.Group();
        this._box(0.86, 0.56, 0.86, '#e2ab6e', 0, y, 0, { parent: grp, hit });
        this._box(0.88, 0.05, 0.2, '#5b8def', 0, y + 0.29, 0, { parent: grp, hit, cast: false });
        this._box(0.2, 0.05, 0.88, '#5b8def', 0, y + 0.295, 0, { parent: grp, hit, cast: false });
        this._box(0.3, 0.18, 0.03, '#fff7e6', 0.24, y, 0.435, { parent: grp, hit, cast: false });
        g.add(grp);
        boxes.push(grp);
      }
      this.crateViews[c.id] = { group: g, boxes };
    }
  }

  // ---------------------------------------------------------------- entrance
  _buildEntrance() {
    const ez = 13.15;
    const ex = L.entrance.x;
    this._box(0.34, 2.4, 0.34, '#2fb3a3', ex - 1.4, 1.2, ez);
    this._box(0.34, 2.4, 0.34, '#2fb3a3', ex + 1.4, 1.2, ez);
    this._box(3.3, 0.34, 0.4, '#2fb3a3', ex, 2.44, ez);

    const sign = this._sprite('ENTRANCE', { bg: '#ffd23f', fg: '#3a2c00', height: 0.52, border: '#3a2c00' });
    sign.position.set(ex, 2.95, ez + 0.1);
    this.scene.add(sign);

    // welcome mat
    this._box(2.5, 0.05, 1.15, '#e76f51', ex, 0.03, 12.55, { cast: false, receive: true });
    this._box(2.1, 0.06, 0.8, '#f4a261', ex, 0.035, 12.55, { cast: false, receive: true });

    // open glass doors
    const glass = new THREE.MeshLambertMaterial({ color: '#cdefff', transparent: true, opacity: 0.45, depthWrite: false });
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(this._geoBox(0.07, 2.1, 0.9), glass);
      panel.position.set(ex + side * 1.2, 1.1, ez - 0.55);
      this.scene.add(panel);
    }

    // a few decorative carts
    for (const [x, z, rot] of [[-1.6, 11.9, 0.4], [7.6, 11.9, -0.5]]) {
      const cart = new THREE.Group();
      cart.position.set(x, 0, z);
      cart.rotation.y = rot;
      this._box(0.72, 0.42, 0.95, '#4dabf7', 0, 0.62, 0, { parent: cart });
      this._box(0.72, 0.06, 0.95, '#d0e8ff', 0, 0.86, 0, { parent: cart, cast: false });
      this._box(0.62, 0.06, 0.06, '#8d99ae', 0, 0.98, -0.55, { parent: cart });
      for (const [wx, wz] of [[-0.3, -0.36], [0.3, -0.36], [-0.3, 0.36], [0.3, 0.36]]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.06, 8), this._mat('#3d3d55'));
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, 0.09, wz);
        cart.add(wheel);
      }
      this.scene.add(cart);
    }
  }

  // ---------------------------------------------------------------- decor
  _buildDecor() {
    // decorative wall shelves (flat against the walls, outside the walkable area)
    for (const [x, z, len, rot] of [[-13.74, -3, 7, 1], [13.74, 0, 8, -1]]) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = rot > 0 ? Math.PI / 2 : -Math.PI / 2;
      this._box(2.4, 1.7, 0.3, '#fff1d9', 0, 0.9, 0, { parent: g, cast: false });
      const palette = ['#ff7d7d', '#ffc94d', '#6fc3ff', '#69e2a4', '#b79bff', '#ff922b'];
      for (let b = 0; b < 3; b++) {
        for (let k = 0; k < 8; k++) {
          const c = palette[(k + b * 2 + (rot > 0 ? 0 : 3)) % palette.length];
          this._box(0.22, 0.26, 0.14, c, -1.0 + k * 0.28, 0.38 + b * 0.46, 0.2, { parent: g, cast: false });
        }
        this._box(2.36, 0.05, 0.34, '#e8d7b8', 0, 0.24 + b * 0.46, 0.06, { parent: g, cast: false });
      }
      this.scene.add(g);
    }

    // promo pallets in the front corners (pure decoration, out of the walking lanes)
    for (const [x, z, cols] of [[-12.5, 11.4, ['#ff922b', '#ffd43b', '#ff6b6b']], [12.5, 11.4, ['#4dabf7', '#69e2a4', '#b79bff']]]) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      this._box(1.6, 0.14, 1.6, '#b98b5e', 0, 0.07, 0, { parent: g, cast: false });
      for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
          const h = 0.34 + ((i + j) % 2) * 0.16;
          this._box(0.44, h, 0.44, cols[(i + j) % 3], -0.52 + i * 0.52, 0.14 + h / 2, -0.52 + j * 0.52, { parent: g });
        }
      }
      this.scene.add(g);
    }
  }

  // ---------------------------------------------------------------- characters
  _geoSphere(r, wSeg = 10, hSeg = 8, ...rest) {
    const key = `s|${r}|${wSeg}|${hSeg}|${rest.join(',')}`;
    let g = this._geo.get(key);
    if (!g) {
      g = new THREE.SphereGeometry(r, wSeg, hSeg, ...rest);
      this._geo.set(key, g);
    }
    return g;
  }

  _makePerson({ shirt, pants, skin, hair, hat = null, apron = null, hit = null, shadow = true, heights = {} }) {
    const group = new THREE.Group();
    const rig = new THREE.Group();
    group.add(rig);

    const legGeo = this._geoBox(0.21, 0.52, 0.25);
    const armGeo = this._geoBox(0.15, 0.46, 0.17);
    const addMesh = (geo, color, parent, x, y, z) => {
      const m = new THREE.Mesh(geo, this._mat(color));
      m.position.set(x, y, z);
      m.castShadow = shadow;
      parent.add(m);
      return m;
    };

    const legL = new THREE.Group();
    legL.position.set(-0.16, 0.52, 0);
    addMesh(legGeo, pants, legL, 0, -0.26, 0);
    const legR = new THREE.Group();
    legR.position.set(0.16, 0.52, 0);
    addMesh(legGeo, pants, legR, 0, -0.26, 0);
    rig.add(legL, legR);

    const torso = new THREE.Mesh(this._geoBox(0.58, 0.62, 0.36), this._mat(shirt));
    torso.position.set(0, 0.83, 0);
    torso.castShadow = shadow;
    rig.add(torso);

    if (apron) {
      const ap = new THREE.Mesh(this._geoBox(0.5, 0.46, 0.06), this._mat(apron));
      ap.position.set(0, 0.76, 0.2);
      ap.castShadow = false;
      rig.add(ap);
      const collar = new THREE.Mesh(this._geoBox(0.52, 0.1, 0.4), this._mat(apron));
      collar.position.set(0, 1.1, 0);
      collar.castShadow = false;
      rig.add(collar);
    }

    const armL = new THREE.Group();
    armL.position.set(-0.38, 1.1, 0);
    addMesh(armGeo, shirt, armL, 0, -0.24, 0);
    addMesh(this._geoSphere(0.08, 6, 5), skin, armL, 0, -0.5, 0);
    const armR = new THREE.Group();
    armR.position.set(0.38, 1.1, 0);
    addMesh(armGeo, shirt, armR, 0, -0.24, 0);
    addMesh(this._geoSphere(0.08, 6, 5), skin, armR, 0, -0.5, 0);
    rig.add(armL, armR);

    const head = new THREE.Mesh(this._geoSphere(0.27, 10, 8), this._mat(skin));
    head.position.set(0, heights.head ?? 1.44, 0);
    head.castShadow = shadow;
    rig.add(head);
    if (hit) {
      torso.userData.hit = hit;
      head.userData.hit = hit;
      this.pickables.add(torso);
      this.pickables.add(head);
    }

    const hairMesh = new THREE.Mesh(
      this._geoSphere(0.288, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.52),
      this._mat(hair),
    );
    hairMesh.position.set(0, head.position.y + 0.02, -0.02);
    hairMesh.castShadow = shadow;
    rig.add(hairMesh);

    const eyeGeo = this._geoSphere(0.05, 6, 5);
    for (const ex of [-0.1, 0.1]) {
      const eye = new THREE.Mesh(eyeGeo, this._basic('#242a36'));
      eye.position.set(ex, head.position.y + 0.03, 0.245);
      rig.add(eye);
    }

    if (hat) {
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.16, 12), this._mat(hat));
      cap.position.set(0, head.position.y + 0.31, 0);
      cap.castShadow = shadow;
      rig.add(cap);
      const brim = new THREE.Mesh(this._geoBox(0.42, 0.05, 0.3), this._mat(hat));
      brim.position.set(0, head.position.y + 0.25, 0.26);
      brim.castShadow = false;
      rig.add(brim);
    }

    return { group, rig, legL, legR, armL, armR, torso, head, pickMeshes: hit ? [torso, head] : [], phase: 0 };
  }

  _makeBar(width = 1.15, height = 0.16) {
    const group = new THREE.Group();
    const bg = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.whiteTex, color: '#1b2230', transparent: true, opacity: 0.8, depthWrite: false, depthTest: false }),
    );
    bg.scale.set(width, height, 1);
    bg.renderOrder = 6;
    const fg = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.whiteTex, color: '#3ddc84', transparent: true, depthWrite: false, depthTest: false }),
    );
    fg.center.set(0, 0.5);
    fg.scale.set(width - 0.06, height - 0.055, 1);
    fg.position.set(-(width - 0.06) / 2, 0, 0);
    fg.renderOrder = 7;
    group.add(bg, fg);
    group.visible = false;
    return { group, bg, fg, width, height };
  }

  _setBar(bar, ratio, hue) {
    const r = Math.max(0, Math.min(1, ratio));
    bar.group.visible = true;
    bar.fg.scale.x = Math.max(0.001, (bar.width - 0.06) * r);
    if (hue !== undefined) {
      bar.fg.material.color.setHSL(hue, 0.85, 0.5);
    }
  }

  _walk(view, dt, moving, speed = 1) {
    if (moving) {
      view.phase += dt * 10.5 * speed;
      const a = Math.sin(view.phase) * 0.75;
      view.legL.rotation.x = a;
      view.legR.rotation.x = -a;
      view.armL.rotation.x = -a * 0.7;
      view.armR.rotation.x = a * 0.7;
      view.rig.position.y = Math.abs(Math.sin(view.phase)) * 0.06;
    } else {
      const k = Math.min(1, dt * 12);
      view.legL.rotation.x += (0 - view.legL.rotation.x) * k;
      view.legR.rotation.x += (0 - view.legR.rotation.x) * k;
      view.armL.rotation.x += (0 - view.armL.rotation.x) * k;
      view.armR.rotation.x += (0 - view.armR.rotation.x) * k;
      view.rig.position.y += (0 - view.rig.position.y) * k;
      view.rig.rotation.z = 0;
    }
  }

  _badge(letter, color, height = 0.44) {
    const c = makeCanvas(128, 128);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 128, 128);
    ctx.beginPath();
    ctx.arc(64, 64, 56, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 74px "Trebuchet MS", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, 64, 70);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    spr.scale.set(height, height, 1);
    spr.renderOrder = 8;
    return spr;
  }

  _buildActors() {
    // player (store manager)
    const pv = this._makePerson({
      shirt: '#ffffff',
      pants: '#2b415c',
      skin: SKINS[0],
      hair: HAIRS[0],
      hat: '#2fb3a3',
      apron: '#2fb3a3',
    });
    pv.group.scale.setScalar(1.06);
    this.scene.add(pv.group);
    pv.carry = new THREE.Group();
    const carryBox = new THREE.Mesh(this._geoBox(0.6, 0.42, 0.46), this._mat('#e2ab6e'));
    carryBox.position.set(0, 0.92, 0.44);
    carryBox.castShadow = true;
    const carryTape = new THREE.Mesh(this._geoBox(0.62, 0.06, 0.14), this._mat('#5b8def'));
    carryTape.position.set(0, 1.14, 0.44);
    pv.carry.add(carryBox, carryTape);
    pv.carry.visible = false;
    pv.rig.add(pv.carry);
    this.playerView = pv;

    const marker = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.36, 4), this._basic('#ffd23f'));
    marker.rotation.x = Math.PI;
    marker.position.y = 2.42;
    pv.group.add(marker);
    this.playerMarker = marker;

    this.playerBar = this._makeBar(1.0, 0.14);
    this.scene.add(this.playerBar.group);

    // staff helper (only shown on levels with staff)
    const sv = this._makePerson({
      shirt: '#fff4e6',
      pants: '#5a4636',
      skin: SKINS[1],
      hair: HAIRS[1],
      hat: '#ff922b',
      apron: '#ff922b',
    });
    sv.group.scale.setScalar(1.02);
    sv.group.visible = false;
    this.scene.add(sv.group);
    sv.badge = this._badge('Z', TASK_BADGE.idle.color);
    sv.badge.position.set(0, 2.25, 0);
    sv.group.add(sv.badge);
    this.staffView = sv;
    this.staffBadgeTask = null;

    // two lane item pools live on the counter
    for (let li = 0; li < 2; li++) {
      const pool = this.laneItems[li];
      for (let i = 0; i < 8; i++) {
        const g = new THREE.Group();
        const box = new THREE.Mesh(this._geoBox(0.34, 0.32, 0.34), new THREE.MeshLambertMaterial({ color: '#ffffff' }));
        box.castShadow = true;
        const band = new THREE.Mesh(this._geoBox(0.36, 0.1, 0.36), this._basic('#ffffff'));
        band.position.y = 0.04;
        g.add(box, band);
        g.visible = false;
        this.scene.add(g);
        pool.items.push({ group: g, box, band, customerId: null, index: i, scanned: false, pop: 0, x: 0, z: 6.1, tx: 0, tz: 6.1, ty: 1.2, color: '' });
      }
    }
  }

  // ---------------------------------------------------------------- level setup
  setupLevel(level) {
    for (const s of L.shelves) {
      const v = this.shelfViews[s.id];
      if (!v) continue;
      const label = `$${Math.round(s.price * (level.priceMul ?? 1))}`;
      v.priceLabel.material.map.dispose();
      v.priceLabel.material.dispose();
      const { tex, aspect } = labelTexture(label, { bg: '#ffffff', fg: '#26323f', border: s.color });
      v.priceLabel.material = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
      v.priceLabel.scale.set(0.52 * aspect, 0.52, 1);
      v.priceLabel.renderOrder = 4;
      v.exp.visible = false;
    }
    this.setDim(!!level.dim);
    this.laneClosed.visible = level.lanes < 2;
    this.laneFloors[1].visible = level.lanes > 1;

    // clear leftovers from a previous run
    for (const spawn of [...this.customerViews.values()]) this._removeCustomerView(spawn.id);
    for (const [id] of this.spillViews) this._removeSpillView(id);
    this.customerViews.clear();
    this.spillViews.clear();

    this.camTarget.set(0, 0, 1.1);
    this.focus.set(0, 0, 1.1);
    this.playerBar.group.visible = false;
  }

  // ---------------------------------------------------------------- customer views
  _createCustomerView(c) {
    const look = c.look ?? 0;
    const view = this._makePerson({
      shirt: SHIRTS[look % SHIRTS.length],
      pants: PANTS[look % PANTS.length],
      skin: SKINS[look % SKINS.length],
      hair: HAIRS[(look + 2) % HAIRS.length],
      hat: look % 3 === 0 ? SHIRTS[(look + 3) % SHIRTS.length] : null,
      hit: { kind: 'customer', id: c.id },
    });
    view.id = c.id;
    view.bar = this._makeBar(1.1, 0.15);
    view.group.position.set(c.x, 0, c.z);
    this.scene.add(view.group);
    this.scene.add(view.bar.group);
    this.customerViews.set(c.id, view);
    return view;
  }

  _removeCustomerView(id) {
    const v = this.customerViews.get(id);
    if (!v) return;
    this.scene.remove(v.group);
    this.scene.remove(v.bar.group);
    v.bar.fg.material.dispose();
    v.bar.bg.material.dispose();
    for (const m of v.pickMeshes) this.pickables.delete(m);
    this.customerViews.delete(id);
  }

  // ---------------------------------------------------------------- spills
  _createSpillView(sp) {
    const g = new THREE.Group();
    g.position.set(sp.x, 0.02, sp.z);
    const mat = new THREE.MeshLambertMaterial({ color: '#ffb703', transparent: true, opacity: 0.88 });
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(0.95, 18), mat);
    puddle.rotation.x = -Math.PI / 2;
    puddle.userData.hit = { kind: 'spill', id: sp.id };
    g.add(puddle);
    for (const [dx, dz, r] of [[0.62, 0.42, 0.34], [-0.55, -0.4, 0.3], [0.2, -0.72, 0.26]]) {
      const blob = new THREE.Mesh(new THREE.CircleGeometry(r, 12), mat);
      blob.rotation.x = -Math.PI / 2;
      blob.position.set(dx, 0.005, dz);
      blob.userData.hit = { kind: 'spill', id: sp.id };
      g.add(blob);
    }
    const warn = this._badge('!', '#ff8f1f', 0.5);
    warn.position.set(0, 1.05, 0);
    g.add(warn);
    this.scene.add(g);
    this.pickables.add(puddle);
    this.spillViews.set(sp.id, { group: g, puddle, mat, warn });
  }

  _removeSpillView(id) {
    const v = this.spillViews.get(id);
    if (!v) return;
    this.scene.remove(v.group);
    this.pickables.delete(v.puddle);
    v.mat.dispose();
    this.spillViews.delete(id);
  }

  // ---------------------------------------------------------------- floating texts
  tapMarker(x, z) {
    const mesh = new THREE.Mesh(this.tapGeo, this.tapMat.clone());
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.06, z);
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    this.taps.push({ mesh, life: 0.5, max: 0.5 });
    while (this.taps.length > 6) {
      const old = this.taps.shift();
      this.scene.remove(old.mesh);
      old.mesh.material.dispose();
    }
  }

  float(text, x, y, z, color = '#ffe066') {
    const { tex, aspect } = labelTexture(text, { fg: color, stroke: '#1f2430', size: 64, pad: 16 });
    const spr = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }),
    );
    const h = 0.62;
    spr.scale.set(h * aspect, h, 1);
    spr.position.set(x, y, z);
    spr.renderOrder = 9;
    this.scene.add(spr);
    this.floats.push({ spr, life: 1.15, max: 1.15 });
    while (this.floats.length > 16) this._killFloat(this.floats[0]);
  }

  _killFloat(f) {
    this.scene.remove(f.spr);
    f.spr.material.map.dispose();
    f.spr.material.dispose();
    const i = this.floats.indexOf(f);
    if (i >= 0) this.floats.splice(i, 1);
  }

  // ---------------------------------------------------------------- frame sync
  sync(world, dt) {
    this.time += dt;
    const t = this.time;
    const p = world.player;

    // ----- player
    const pv = this.playerView;
    pv.group.position.set(p.x, 0, p.z);
    pv.group.rotation.y = p.facing;
    this._walk(pv, dt, p.moving);
    pv.carry.visible = !!p.carry;
    if (p.carry) {
      pv.armL.rotation.x = -0.95;
      pv.armR.rotation.x = -0.95;
    }
    this.playerMarker.rotation.y = t * 2.4;
    this.playerMarker.position.y = 2.42 + Math.sin(t * 3.2) * 0.08;

    const pa = p.pending;
    if (pa && pa.time > 0 && pa.elapsed >= pa.range - 0.05 && p.channel > 0) {
      this.playerBar.group.position.set(p.x, 2.02, p.z);
      this._setBar(this.playerBar, p.channel / pa.time, 0.13);
    } else {
      this.playerBar.group.visible = false;
    }
    this.playerLamp.position.set(p.x, 2.4, p.z);

    // ----- staff
    const sv = this.staffView;
    if (world.staff) {
      const s = world.staff;
      sv.group.visible = true;
      sv.group.position.set(s.x, 0, s.z);
      sv.group.rotation.y = s.facing;
      const sMoving = (s.path && s.path.length > 0) || Math.abs(s.vx || 0) > 0.001;
      this._walk(sv, dt, sMoving);
      if (s.carry) {
        sv.armL.rotation.x = -0.9;
        sv.armR.rotation.x = -0.9;
      }
      if (this.staffBadgeTask !== s.task) {
        this.staffBadgeTask = s.task;
        const badge = TASK_BADGE[s.task] || TASK_BADGE.idle;
        sv.group.remove(sv.badge);
        sv.badge.material.map.dispose();
        sv.badge.material.dispose();
        sv.badge = this._badge(badge.letter, badge.color);
        sv.badge.position.set(0, 2.28, 0);
        sv.group.add(sv.badge);
      }
      sv.badge.position.y = 2.28 + Math.sin(t * 3) * 0.04;
    } else {
      sv.group.visible = false;
    }

    // ----- customers
    const seen = new Set();
    for (const c of world.customers) {
      seen.add(c.id);
      const v = this.customerViews.get(c.id) || this._createCustomerView(c);
      v.group.position.set(c.x, 0, c.z);
      v.group.rotation.y = c.facing ?? 0;
      const leaving = c.state === 'leaving' || c.state === 'leavingAngry';
      const moving =
        c.state === 'toShelf' || c.state === 'toQueue' || c.state === 'toCounter' || leaving;
      this._walk(v, dt, moving, 1.05);
      if (leaving) {
        v.bar.group.visible = false;
      } else {
        const r = c.patienceMax > 0 ? c.patience / c.patienceMax : 0;
        const hue = 0.34 * Math.max(0, Math.min(1, (r - 0.08) / 0.72));
        v.bar.group.position.set(c.x, 2.12, c.z);
        this._setBar(v.bar, r, hue);
        if (c.state === 'atCounter') {
          v.group.position.y = Math.abs(Math.sin(t * 4 + c.id)) * 0.04;
        } else {
          v.group.position.y = 0;
        }
      }
      // idle shoppers bounce slightly while picking
      if (c.state === 'picking') {
        v.rig.rotation.z = Math.sin(t * 6 + c.id) * 0.05;
        v.armR.rotation.x = -0.9 + Math.sin(t * 8 + c.id) * 0.35;
      } else {
        v.rig.rotation.z = 0;
      }
    }
    for (const id of [...this.customerViews.keys()]) {
      if (!seen.has(id)) this._removeCustomerView(id);
    }

    // ----- spills
    for (const sp of world.spills) {
      if (!this.spillViews.has(sp.id)) this._createSpillView(sp);
      const v = this.spillViews.get(sp.id);
      const s = 1 + Math.sin(t * 3 + sp.id) * 0.06;
      v.group.scale.set(s, 1, s);
      v.warn.position.y = 1.05 + Math.sin(t * 4 + sp.id) * 0.07;
    }
    for (const id of [...this.spillViews.keys()]) {
      if (!world.spills.some((s) => s.id === id)) this._removeSpillView(id);
    }

    // ----- shelves
    for (const s of world.shelves) {
      const v = this.shelfViews[s.id];
      if (!v) continue;
      const frac = Math.max(0, Math.min(1, s.stock / v.capacity));
      const n = Math.round(frac * v.total);
      if (v.inst.count !== n) v.inst.count = n;
      const hasExp = s.expired > 0;
      if (v.exp.visible !== hasExp) v.exp.visible = hasExp;
      if (hasExp) {
        v.cube.rotation.y = t * 2.2;
        v.cube.position.y = 2.4 + Math.sin(t * 3.5) * 0.1;
        v.warn.position.y = 2.98 + Math.sin(t * 3.5 + 1) * 0.07;
      }
    }

    // ----- crates
    const boxesLeft = world.crates.boxesLeft;
    for (let i = 0; i < this.crateViews.length; i++) {
      const cv = this.crateViews[i];
      const shown = boxesLeft === Infinity ? 3 : Math.max(0, Math.min(3, boxesLeft - i * 3));
      for (let b = 0; b < cv.boxes.length; b++) cv.boxes[b].visible = b < shown;
    }

    // ----- lanes / counter items
    this.laneClosed.visible = !world.lanes[1].active;
    this.laneFloors[1].visible = world.lanes[1].active;
    for (let li = 0; li < 2; li++) {
      const lane = world.lanes[li];
      const pool = this.laneItems[li];
      const cust = lane && lane.customerId != null ? world.getCustomer(lane.customerId) : null;
      for (let i = 0; i < pool.items.length; i++) {
        const it = pool.items[i];
        if (!cust || cust.state !== 'atCounter' || i >= cust.items.length) {
          it.group.visible = false;
          it.customerId = null;
          continue;
        }
        const item = cust.items[i];
        const scanned = !!item.scanned;
        const tx = scanned ? lane.x + 1.55 + (i % 2) * 0.04 : lane.x - 1.35 + i * 0.62;
        const tz = scanned ? 6.18 : 6.1;
        if (it.customerId !== cust.id || it.index !== i) {
          it.customerId = cust.id;
          it.index = i;
          it.x = tx;
          it.tz = tz;
          it.pop = 0;
          it.color = item.color;
          it.box.material.color.set(item.color);
          it.band.material.color.set('#ffffff');
        }
        if (scanned && !it.scanned) it.pop = 1;
        it.scanned = scanned;
        it.pop = Math.max(0, it.pop - dt * 4);
        it.x += (tx - it.x) * Math.min(1, dt * 14);
        it.tz += (tz - it.tz) * Math.min(1, dt * 14);
        it.group.visible = true;
        it.group.position.set(it.x, 1.2, it.tz);
        const sc = 1 + it.pop * 0.35 + (scanned ? 0 : Math.abs(Math.sin(t * 2.5 + i)) * 0.04);
        it.group.scale.setScalar(sc);
        it.group.rotation.y = scanned ? 0.5 : 0;
        it.box.userData.hit = scanned
          ? null
          : { kind: 'item', customerId: cust.id, index: i, laneId: li };
        if (!scanned) this.pickables.add(it.box);
        else this.pickables.delete(it.box);
      }
    }

    // ----- floating texts
    for (const f of [...this.floats]) {
      f.life -= dt;
      if (f.life <= 0) {
        this._killFloat(f);
        continue;
      }
      const k = 1 - f.life / f.max;
      f.spr.position.y += dt * 1.1;
      f.spr.material.opacity = Math.min(1, f.life / 0.35);
      const s = 0.9 + k * 0.25;
      const base = f.base || (f.base = f.spr.scale.y);
      f.spr.scale.set(s * (base * (f.aspect || 1)), base * s, 1);
    }

    // ----- tap markers
    for (let i = this.taps.length - 1; i >= 0; i--) {
      const tp = this.taps[i];
      tp.life -= dt;
      if (tp.life <= 0) {
        this.scene.remove(tp.mesh);
        tp.mesh.material.dispose();
        this.taps.splice(i, 1);
        continue;
      }
      const k = 1 - tp.life / tp.max;
      const s = 0.6 + k * 1.6;
      tp.mesh.scale.set(s, s, 1);
      tp.mesh.material.opacity = 0.85 * (1 - k);
    }

    // ----- camera
    if (this.portrait) {
      const want = Math.max(-7, Math.min(7, p.x * 0.9));
      this.camTarget.x += (want - this.camTarget.x) * Math.min(1, dt * 6);
    }
  }

  updateCamera(showcase = false) {
    const portrait = this.camera.aspect < 1.05;
    let targetX = 0;
    let targetZ = 1.1;
    if (portrait) {
      targetX = this.camTarget.x + (showcase ? Math.sin(this.time * 0.5) * 3 : 0);
      targetZ = 0.6;
    }
    this.focus.set(targetX, 0, targetZ);
    this.camera.position.copy(this.focus).addScaledVector(this.dir, this.camDist);
    this.camera.lookAt(this.focus);
  }

  render(showcase = false) {
    this.updateCamera(showcase);
    this.renderer.render(this.scene, this.camera);
  }

  // ---------------------------------------------------------------- camera fit / resize
  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    const aspect = Math.max(0.3, w / Math.max(1, h));
    this.camera.aspect = aspect;
    this.portrait = aspect < 1.05;
    this.camDist = this._fitDistance(aspect);
    this.camera.updateProjectionMatrix();
  }

  _fitDistance(aspect) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    if (this.portrait) {
      const vTan = Math.tan((this.camera.fov * DEG) / 2);
      return (PORTRAIT_WIDTH / 2) / (vTan * aspect);
    }
    const corners = [];
    for (const x of [-15.2, 15.2]) {
      for (const z of [-15.0, 17.0]) {
        for (const y of [0, 2.8]) corners.push(new THREE.Vector3(x, y, z));
      }
    }
    const probeTarget = new THREE.Vector3(0, 0, 1.1);
    const v = new THREE.Vector3();
    let lo = 14;
    let hi = 160;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      this.camera.position.copy(probeTarget).addScaledVector(this.dir, mid);
      this.camera.lookAt(probeTarget);
      this.camera.updateMatrixWorld();
      let maxX = 0;
      let maxY = 0;
      for (const c of corners) {
        v.copy(c).project(this.camera);
        maxX = Math.max(maxX, Math.abs(v.x));
        maxY = Math.max(maxY, Math.abs(v.y));
      }
      if (maxX > 0.95 || maxY > 0.93) lo = mid;
      else hi = mid;
    }
    return hi;
  }

  // ---------------------------------------------------------------- picking
  _isShown(obj) {
    let o = obj;
    while (o) {
      if (!o.visible) return false;
      o = o.parent;
    }
    return true;
  }

  pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const list = [];
    for (const p of this.pickables) {
      if (p.userData.hit && this._isShown(p)) list.push(p);
    }
    const hits = ray.intersectObjects(list, false);
    if (!hits.length) return null;
    const hit = hits[0];
    const kind = hit.object.userData.hit.kind;
    if (kind === 'floor') {
      return { kind: 'floor', x: hit.point.x, z: hit.point.z, point: hit.point };
    }
    if (kind === 'counter') {
      const laneId = hit.point.x < 9.3 ? 0 : 1;
      return { kind: 'lane', laneId, point: hit.point };
    }
    return { ...hit.object.userData.hit, point: hit.point };
  }

  dispose() {
    this.renderer.dispose();
  }
}
