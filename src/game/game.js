// Supermarket Rush — game controller: states, input, loop, sound and screens.
import { Scene3D } from './scene3d.js';
import { World } from './world.js';
import { LEVEL_COUNT, getLevel } from './levels.js';
import { LAYOUT } from './layout.js';
import {
  isUnlocked,
  loadProgress,
  recordResult,
  saveProgress,
  setMuted,
} from './storage.js';
import { Sfx } from './audio.js';
import { UI } from '../ui.js';

const TAP_SLOP = 18; // px of finger movement still counted as a tap
const HUD_INTERVAL = 1 / 12;

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.scene = new Scene3D(canvas);
    this.progress = loadProgress();
    this.sfx = new Sfx(this.progress.muted);
    this.ui = new UI(
      {
        overlay: document.getElementById('overlay'),
        toast: document.getElementById('toast'),
        hud: document.getElementById('hud'),
      },
      {
        play: () => this.openLevelSelect(),
        howto: () => this.openHowTo(),
        back: () => this.goBack(),
        level: (btn) => this.openIntro(Number(btn.dataset.id)),
        start: () => this.beginPlay(),
        pause: () => this.pause(),
        resume: () => this.resume(),
        restart: () => this.restart(),
        menu: () => this.openMenu(),
        next: () => this.nextLevel(),
        replay: () => this.restart(),
        levels: () => this.openLevelSelect(),
        mute: () => this.toggleMute(),
        staff: (btn) => this.setStaffTask(btn.dataset.task),
      },
    );

    this.state = 'menu';
    this.returnState = 'menu';
    this.level = null;
    this.levelId = 1;
    this.world = null;
    this.showcaseWorld = null;
    this.keys = new Set();
    this.pointer = null;
    this.lastTs = 0;
    this.hudTimer = 0;

    this.bindInput();
    this.openMenu();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // ---------------------------------------------------------------- input
  bindInput() {
    const keyMap = {
      KeyW: 'up',
      ArrowUp: 'up',
      KeyS: 'down',
      ArrowDown: 'down',
      KeyA: 'left',
      ArrowLeft: 'left',
      KeyD: 'right',
      ArrowRight: 'right',
    };
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (this.state === 'playing') this.pause();
        else if (this.state === 'paused') this.resume();
        return;
      }
      const k = keyMap[e.code];
      if (!k) return;
      if (this.state === 'playing') e.preventDefault();
      this.keys.add(k);
    });
    window.addEventListener('keyup', (e) => {
      const k = keyMap[e.code];
      if (k) this.keys.delete(k);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      if (this.state === 'playing') this.pause();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pause();
    });

    const c = this.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    });
    c.addEventListener('pointerup', (e) => {
      const p = this.pointer;
      this.pointer = null;
      if (!p || p.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
      if (moved > TAP_SLOP || performance.now() - p.t > 700) return;
      if (this.state !== 'playing') return;
      this.handleTap(e.clientX, e.clientY);
    });
    c.addEventListener('pointercancel', () => {
      this.pointer = null;
    });

    window.addEventListener('resize', () => this.scene.resize());
  }

  handleTap(clientX, clientY) {
    const hit = this.scene.pick(clientX, clientY);
    if (!hit || !this.world) return;
    const w = this.world;
    switch (hit.kind) {
      case 'floor':
        w.tapObject({ kind: 'floor', x: hit.x, z: hit.z });
        this.scene.tapMarker?.(hit.x, hit.z);
        break;
      case 'lane': {
        const lane = w.lanes[hit.laneId];
        if (!lane || !lane.active) {
          this.ui.toast('That checkout is closed on this level.');
          this.sfx.play('tick');
          return;
        }
        const cust = lane.customerId != null ? w.getCustomer(lane.customerId) : null;
        if (!cust) {
          this.ui.toast('No customer at this counter yet.');
          this.sfx.play('tick');
          return;
        }
        w.tapObject({ kind: 'item', customerId: cust.id, index: -1 });
        break;
      }
      case 'item':
      case 'customer':
      case 'shelf':
      case 'expired':
      case 'crate':
      case 'spill':
        w.tapObject(hit);
        break;
      default:
        break;
    }
  }

  applyKeys() {
    if (!this.world) return;
    let x = 0;
    let z = 0;
    if (this.keys.has('up')) z -= 1;
    if (this.keys.has('down')) z += 1;
    if (this.keys.has('left')) x -= 1;
    if (this.keys.has('right')) x += 1;
    this.world.setKeys(x, z);
  }

  // ---------------------------------------------------------------- screens / states
  openMenu() {
    this.state = 'menu';
    this.ui.showHud(false);
    this.ui.showStart(this.progress);
    this.ensureShowcase();
  }

  ensureShowcase() {
    if (this.world) return;
    if (!this.showcaseWorld) {
      this.showcaseWorld = new World(getLevel(5));
      this.showcaseWorld.running = false;
      this.scene.setupLevel(this.showcaseWorld.level);
      this.scene.sync(this.showcaseWorld, 0);
    }
  }

  openLevelSelect() {
    this.sfx.unlock();
    this.sfx.play('click');
    this.state = 'levels';
    this.ui.showHud(false);
    this.ui.showLevelSelect(this.progress);
    this.ensureShowcase();
  }

  openHowTo() {
    this.sfx.unlock();
    this.sfx.play('click');
    this.returnState = this.state === 'howto' ? 'menu' : this.state;
    this.state = 'howto';
    this.ui.showHowTo();
  }

  goBack() {
    this.sfx.play('click');
    if (this.returnState === 'paused' && this.level) {
      this.state = 'paused';
      this.ui.showPause(this.level, this.progress);
      return;
    }
    if (this.returnState === 'levels') {
      this.state = 'levels';
      this.ui.showLevelSelect(this.progress);
      return;
    }
    this.openMenu();
  }

  openIntro(id) {
    this.sfx.unlock();
    this.sfx.play('click');
    if (!isUnlocked(this.progress, id)) {
      this.ui.toast('Finish the previous level to unlock this one.');
      return;
    }
    this.levelId = id;
    this.level = getLevel(id);
    this.world = new World(this.level);
    this.keys.clear();
    this.scene.setupLevel(this.level);
    this.scene.sync(this.world, 0);
    this.state = 'intro';
    this.ui.showHud(false);
    this.ui.setupStaffBar(this.level);
    this.ui.showIntro(this.level);
  }

  beginPlay() {
    if (this.state !== 'intro' || !this.world) return;
    this.sfx.unlock();
    this.sfx.play('click');
    this.state = 'playing';
    this.hudTimer = 0;
    this.ui.hideOverlay();
    this.ui.setMuted(this.progress.muted);
    this.ui.showHud(true);
    this.ui.updateHud(this.world, this.level, this.progress.muted);
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.keys.clear();
    if (this.world) this.world.setKeys(0, 0);
    this.sfx.play('click');
    this.ui.showPause(this.level, this.progress);
  }

  resume() {
    if (this.state !== 'paused') return;
    this.sfx.play('click');
    this.state = 'playing';
    this.ui.hideOverlay();
    this.ui.setMuted(this.progress.muted);
  }

  restart() {
    if (!this.level) return;
    this.sfx.play('click');
    const id = this.levelId;
    this.openIntro(id);
  }

  nextLevel() {
    if (this.levelId < LEVEL_COUNT) {
      this.openIntro(this.levelId + 1);
    } else {
      this.openLevelSelect();
    }
  }

  toggleMute() {
    this.progress = setMuted(this.progress, !this.progress.muted);
    saveProgress(this.progress);
    this.sfx.unlock();
    this.sfx.setMuted(this.progress.muted);
    this.ui.setMuted(this.progress.muted);
    this.sfx.play('click');
  }

  setStaffTask(task) {
    if (this.state !== 'playing' || !this.world || !this.world.staff) return;
    this.world.assignStaff(task);
    this.sfx.play('click');
    this.ui.updateHud(this.world, this.level, this.progress.muted);
  }

  // ---------------------------------------------------------------- game events
  drainEvents() {
    const w = this.world;
    if (!w) return;
    const events = w.events;
    const sc = this.scene;
    for (const e of events) {
      switch (e.type) {
        case 'scan': {
          const lane = w.lanes[e.laneId] || w.lanes[0];
          this.sfx.play('scan');
          sc.float(`+$${e.price}`, lane.x, 2.35, 6.3, '#ffe066');
          break;
        }
        case 'served': {
          this.sfx.play('served');
          const v = sc.customerViews.get(e.id);
          if (v) sc.float('Thank you!', v.group.position.x, 2.35, v.group.position.z, '#8ef0a0');
          break;
        }
        case 'lost': {
          this.sfx.play('lost');
          const v = sc.customerViews.get(e.id);
          const msg = e.reason === 'shelf' ? 'Empty shelves!' : e.reason === 'expired' ? 'Yuck!' : 'Gave up!';
          if (v) sc.float(msg, v.group.position.x, 2.35, v.group.position.z, '#ff8f8f');
          break;
        }
        case 'slip': {
          this.sfx.play('slip');
          sc.float('Slip!', e.x, 1.9, e.z, '#ffb703');
          this.ui.toast('A customer slipped! Clean spills right away.');
          break;
        }
        case 'spill': {
          this.sfx.play('spill');
          sc.float('Spill!', e.x, 1.9, e.z, '#ffd23f');
          this.ui.toast('Spill on the floor! Tap it to clean it up.');
          break;
        }
        case 'clean': {
          this.sfx.play('clean');
          sc.float('Sparkly!', e.x, 1.7, e.z, '#8ef0ff');
          break;
        }
        case 'trash': {
          this.sfx.play('trash');
          const s = LAYOUT.shelves[e.shelfId];
          if (s) sc.float('Removed', s.x, 2.6, LAYOUT.shelfZ + 1.4, '#ffb3b3');
          break;
        }
        case 'expiredSpawn': {
          this.sfx.play('expired');
          const s = LAYOUT.shelves[e.shelfId];
          if (s) sc.float('Expired!', s.x, 2.6, LAYOUT.shelfZ + 1.4, '#ff6b6b');
          break;
        }
        case 'pickup':
          this.sfx.play('pickup');
          break;
        case 'restock': {
          this.sfx.play('restock');
          const s = LAYOUT.shelves[e.shelfId];
          if (s) sc.float(e.by === 'staff' ? 'Helper restocked' : 'Restocked!', s.x, 2.3, LAYOUT.shelfZ + 1.3, '#a7f3c0');
          break;
        }
        case 'complaint': {
          this.sfx.play('complain');
          const v = sc.customerViews.get(e.customerId);
          if (v) sc.float('Empty!', v.group.position.x, 2.25, v.group.position.z, '#ff8f8f');
          break;
        }
        case 'info':
          this.sfx.play('tick');
          this.ui.toast(e.msg);
          break;
        case 'staff':
          this.sfx.play('staff');
          break;
        case 'targetReached':
          this.sfx.play('target');
          this.ui.toast('Target reached! Keep going for more stars.');
          break;
        case 'levelEnd':
          this.finishLevel();
          break;
        default:
          break;
      }
    }
    events.length = 0;
  }

  finishLevel() {
    const w = this.world;
    if (!w) return;
    const summary = w.getSummary();
    const before = this.progress;
    this.progress = recordResult(this.progress, summary.levelId, summary.stars);
    saveProgress(this.progress);
    this.state = 'report';
    this.keys.clear();
    const hasNext = summary.passed && summary.levelId < LEVEL_COUNT;
    this.sfx.play(summary.passed ? 'win' : 'fail');
    if (summary.passed && before.unlocked <= summary.levelId && summary.levelId < LEVEL_COUNT) {
      this.ui.toast(`Level ${summary.levelId + 1} unlocked!`, 2600);
    }
    this.ui.showHud(false);
    this.ui.showReport(summary, this.progress, hasNext);
  }

  // ---------------------------------------------------------------- main loop
  loop(ts) {
    const dt = Math.min(0.05, Math.max(0, (ts - this.lastTs) / 1000) || 0.016);
    this.lastTs = ts;
    const state = this.state;

    if (state === 'playing' && this.world) {
      this.applyKeys();
      this.world.update(dt);
      this.drainEvents();
      if (this.state === 'playing') {
        this.scene.sync(this.world, dt);
        this.hudTimer += dt;
        if (this.hudTimer >= HUD_INTERVAL) {
          this.hudTimer = 0;
          this.ui.updateHud(this.world, this.level, this.progress.muted);
        }
      }
      this.scene.render(false);
    } else if (this.world && (state === 'paused' || state === 'intro' || state === 'report')) {
      this.scene.sync(this.world, state === 'report' ? dt : 0);
      this.scene.render(state === 'report');
    } else {
      this.ensureShowcase();
      const showcase = state === 'menu' || state === 'levels' || state === 'howto';
      this.scene.sync(this.showcaseWorld, dt);
      this.scene.render(showcase);
    }

    requestAnimationFrame(this.loop);
  }
}
