// Supermarket Rush — DOM screens and HUD.
import { LEVELS, LEVEL_COUNT, computeStars } from './game/levels.js';

const starRow = (n, cls = '') =>
  [1, 2, 3].map((i) => `<span class="${i <= n ? 'on' : ''}">★</span>`).join('');

const fmtTime = (sec) => {
  const s = Math.max(0, Math.ceil(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const FEATURE_LABELS = [
  ['restock', '📦 Restocking'],
  ['spills', '🧹 Spills'],
  ['expiry', '⏳ Expiry dates'],
  ['staff', '🧑‍🍳 Helper'],
];

export class UI {
  constructor({ overlay, toast, hud }, handlers) {
    this.overlay = overlay;
    this.toastEl = toast;
    this.hud = hud;
    this.handlers = handlers;
    this.screen = '';
    this.toastTimer = null;

    this.el = {
      levelNum: hud.querySelector('#hud-level-num'),
      levelName: hud.querySelector('#hud-level-name'),
      time: hud.querySelector('#hud-time'),
      timerChip: hud.querySelector('#hud-timer-chip'),
      money: hud.querySelector('#hud-money'),
      happy: hud.querySelector('#hud-happy'),
      happyFill: hud.querySelector('#hud-happy-fill'),
      stars: hud.querySelector('#hud-stars'),
      goals: hud.querySelector('#hud-goals'),
      staffBar: hud.querySelector('#staff-bar'),
    };
    this._cache = {};
    this._staffLevel = null;

    document.getElementById('app').addEventListener('click', (ev) => {
      const btn = ev.target.closest?.('[data-action]');
      if (!btn || btn.disabled) return;
      const fn = this.handlers[btn.dataset.action];
      if (fn) fn(btn);
    });
  }

  // ---------------------------------------------------------------- helpers
  _render(html, screenName) {
    this.screen = screenName;
    this.overlay.innerHTML = html;
    this.overlay.classList.add('active');
    const first = this.overlay.querySelector('.btn');
    if (first) first.focus({ preventScroll: true });
  }

  hideOverlay() {
    this.screen = '';
    this.overlay.classList.remove('active');
    this.overlay.innerHTML = '';
  }

  showHud(show) {
    this.hud.classList.toggle('hidden', !show);
  }

  toast(msg, ms = 2300) {
    const el = this.toastEl;
    el.textContent = msg;
    el.classList.remove('hidden', 'leaving');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      el.classList.add('leaving');
      setTimeout(() => el.classList.add('hidden'), 320);
    }, ms);
  }

  setMuted(muted) {
    const icon = muted ? '🔇' : '🔊';
    document.querySelectorAll('[data-action="mute"]').forEach((b) => {
      if (b.classList.contains('icon-btn')) b.textContent = icon;
      else b.textContent = `${icon} Sound: ${muted ? 'Off' : 'On'}`;
    });
  }

  // ---------------------------------------------------------------- start screen
  showStart(progress) {
    const highest = progress.unlocked;
    this._render(
      `<div class="screen start no-scrim">
        <div class="logo">
          <div class="logo-badge">🛒</div>
          <h1>Supermarket <span>Rush</span></h1>
          <p class="tagline">Short queues. Full shelves. Happy customers.</p>
        </div>
        <div class="menu-buttons">
          <button class="btn btn-primary btn-xl" data-action="play">▶ ${highest > 1 ? 'Continue' : 'Play'}</button>
          <button class="btn btn-secondary" data-action="howto">❓ How to Play</button>
          <button class="btn btn-ghost" data-action="mute">${progress.muted ? '🔇' : '🔊'} Sound: ${progress.muted ? 'Off' : 'On'}</button>
        </div>
        <p class="foot">No login · Progress saved on this device</p>
      </div>`,
      'start',
    );
  }

  // ---------------------------------------------------------------- how to play
  showHowTo() {
    this._render(
      `<div class="screen howto">
        <div class="screen-head">
          <h2>How to Play</h2>
          <button class="btn btn-ghost" data-action="back">← Back</button>
        </div>
        <div class="howto-grid">
          <div class="howto-card"><span class="ico">🕹️</span><div><h3>Move</h3><p>Use <b>WASD</b> or the <b>arrow keys</b>. On a phone or tablet, just <b>tap the floor</b> to walk there.</p></div></div>
          <div class="howto-card"><span class="ico">💳</span><div><h3>Bill customers</h3><p>Tap the <b>items on the counter</b> (or the customer) to scan every product. The customer pays when all items are scanned.</p></div></div>
          <div class="howto-card"><span class="ico">📦</span><div><h3>Restock shelves</h3><p>Pick up a <b>box in the store room</b>, then tap an empty shelf to fill it. Customers leave if shelves stay empty.</p></div></div>
          <div class="howto-card"><span class="ico">🧹</span><div><h3>Clean spills</h3><p>Tap a spill to clean it. Customers who slip lose patience and happiness drops.</p></div></div>
          <div class="howto-card"><span class="ico">⏳</span><div><h3>Check expiry dates</h3><p>Tap the <b>red expired items</b> on shelves to throw them away before shoppers get upset.</p></div></div>
          <div class="howto-card"><span class="ico">🧑‍🍳</span><div><h3>Hire help</h3><p>On helper levels, assign your staff member to <b>billing, restocking, cleaning or expiry checks</b> with the buttons at the bottom.</p></div></div>
          <div class="howto-card"><span class="ico">😊</span><div><h3>Patience &amp; happiness</h3><p>Every customer has a patience bar. Angry customers and wasted items lower store happiness.</p></div></div>
          <div class="howto-card"><span class="ico">⭐</span><div><h3>Stars</h3><p>Serve enough customers for <b>1 star</b>, hit the money target for <b>2</b>, and keep customers happy for <b>3</b>.</p></div></div>
        </div>
        <button class="btn btn-teal" data-action="back">Got it!</button>
      </div>`,
      'howto',
    );
  }

  // ---------------------------------------------------------------- level select
  showLevelSelect(progress) {
    const cards = LEVELS.map((lv) => {
      const unlocked = lv.id <= progress.unlocked;
      const stars = progress.stars[lv.id] || 0;
      const meta = unlocked
        ? `${lv.duration}s · ⭐ ${stars}/3`
        : '🔒 Finish the level before';
      return `<button class="level-card ${unlocked ? '' : 'locked'}" data-action="level" data-id="${lv.id}" ${unlocked ? '' : 'disabled'} aria-label="Level ${lv.id}: ${lv.name}">
        <div class="lc-top"><span class="lc-num">${lv.id}</span><span class="lc-stars">${starRow(stars)}</span></div>
        <div class="lc-name">${lv.name}</div>
        <div class="lc-tag">${lv.tagline}</div>
        <div class="lc-meta">${meta}</div>
      </button>`;
    }).join('');

    this._render(
      `<div class="screen levels">
        <div class="screen-head">
          <h2>Level Select</h2>
          <button class="btn btn-ghost" data-action="menu">🏠 Menu</button>
        </div>
        <div class="level-grid">${cards}</div>
      </div>`,
      'levels',
    );
  }

  // ---------------------------------------------------------------- intro card
  showIntro(level) {
    const t = level.target;
    const features = FEATURE_LABELS.filter(([k]) => level.features[k]).map(
      ([, label]) => `<li>${label}</li>`,
    );
    if (level.dim) features.push('<li>💡 Power cut: one counter, dim lights</li>');
    if (level.features.restock && Number.isFinite(level.boxes)) {
      features.push(`<li>🚚 Limited stock: ${level.boxes} boxes</li>`);
    }

    this._render(
      `<div class="screen intro">
        <div class="card intro-card">
          <h2>Level ${level.id} · ${level.name}</h2>
          <p class="intro-sub">${level.tagline}</p>
          <div class="intro-box">${level.instruction}</div>
          <ul class="target-list">
            <li>🎯 Serve ${t.served}+ customers</li>
            <li>💵 Earn $${t.money}+</li>
            <li>😊 Happiness ${t.happiness}%+</li>
            <li>⏱ ${level.duration}s</li>
          </ul>
          ${features.length ? `<ul class="feature-list">${features.join('')}</ul>` : ''}
          <button class="btn btn-teal btn-xl" data-action="start">▶ Start</button>
          <button class="btn btn-ghost" data-action="menu">🏠 Main menu</button>
        </div>
      </div>`,
      'intro',
    );
  }

  // ---------------------------------------------------------------- pause
  showPause(level, progress) {
    this._render(
      `<div class="screen modal pause">
        <div class="card">
          <h2>Paused</h2>
          <p class="sub">Level ${level.id} · ${level.name}</p>
          <div class="modal-actions">
            <button class="btn btn-teal btn-xl" data-action="resume">▶ Resume</button>
            <button class="btn btn-secondary" data-action="restart">↻ Restart level</button>
            <button class="btn btn-secondary" data-action="howto">❓ How to Play</button>
            <button class="btn btn-ghost" data-action="mute">${progress.muted ? '🔇' : '🔊'} Sound: ${progress.muted ? 'Off' : 'On'}</button>
            <button class="btn btn-ghost" data-action="menu">🏠 Main menu</button>
          </div>
        </div>
      </div>`,
      'pause',
    );
  }

  // ---------------------------------------------------------------- report
  showReport(summary, progress, hasNext) {
    const { stars, passed } = summary;
    this._render(
      `<div class="screen modal report ${passed ? 'win' : 'lose'}">
        <div class="card">
          <div class="report-stars">${starRow(stars)}</div>
          <h2>${passed ? (stars === 3 ? 'Perfect Shift!' : 'Level Complete!') : "Time's Up!"}</h2>
          <p class="sub">Level ${summary.levelId} · ${summary.levelName}</p>
          <div class="report-grid">
            <div><span>Served</span><b class="good">${summary.served}</b></div>
            <div><span>Lost</span><b class="${summary.lost ? 'bad' : ''}">${summary.lost}</b></div>
            <div><span>Wasted items</span><b class="${summary.wasted ? 'bad' : ''}">${summary.wasted}</b></div>
            <div><span>Money</span><b>$${summary.money}</b></div>
            <div><span>Happiness</span><b>${summary.happiness}%</b></div>
            <div><span>Spills cleaned</span><b>${summary.cleaned}</b></div>
          </div>
          <div class="tip-box"><span class="tip-icon">💡</span><p>${summary.tip}</p></div>
          <div class="report-actions">
            ${
              passed && hasNext
                ? `<button class="btn btn-teal btn-xl" data-action="next">Next Level ▶</button>`
                : ''
            }
            <button class="btn ${passed ? 'btn-secondary' : 'btn-primary btn-xl'}" data-action="replay">↻ ${passed ? 'Play Again' : 'Try Again'}</button>
            ${
              !passed && summary.levelId < LEVEL_COUNT
                ? `<button class="btn btn-ghost" data-action="levels">☰ Choose another level</button>`
                : `<button class="btn btn-ghost" data-action="levels">☰ Level Select</button>`
            }
          </div>
        </div>
      </div>`,
      'report',
    );
  }

  // ---------------------------------------------------------------- HUD
  setupStaffBar(level) {
    this._staffLevel = level.features.staff ? level : null;
    const bar = this.el.staffBar;
    if (!level.features.staff) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }
    const tasks = [];
    tasks.push(['billing', '💳 Bill']);
    if (level.features.restock) tasks.push(['restock', '📦 Restock']);
    if (level.features.spills) tasks.push(['clean', '🧹 Clean']);
    if (level.features.expiry) tasks.push(['expiry', '⏳ Expiry']);
    tasks.push(['idle', '✋ Idle']);

    bar.innerHTML =
      `<span class="staff-title">🧑‍🍳 Helper:</span>` +
      tasks
        .map(
          ([task, label]) =>
            `<button class="staff-btn" data-action="staff" data-task="${task}">${label}</button>`,
        )
        .join('');
    bar.classList.remove('hidden');
    this._cache.staffTask = null;
  }

  updateHud(world, level, muted) {
    const c = this._cache;
    const stats = world.stats;
    const timeLeft = Math.max(0, world.timeLeft);
    const timeStr = fmtTime(timeLeft);
    if (c.time !== timeStr) {
      c.time = timeStr;
      this.el.time.textContent = timeStr;
      this.el.timerChip.classList.toggle('low', timeLeft <= 15 && world.running);
    }
    if (c.money !== stats.money) {
      c.money = stats.money;
      this.el.money.textContent = `$${stats.money}`;
    }
    const happy = Math.round(world.happiness);
    if (c.happy !== happy) {
      c.happy = happy;
      this.el.happy.textContent = `${happy}%`;
      this.el.happyFill.style.width = `${Math.max(0, Math.min(100, happy))}%`;
      this.el.happyFill.style.background =
        happy >= 70 ? '#3ddc84' : happy >= 40 ? '#ffc53d' : '#ff5a5a';
    }
    const stars = computeStars(level, {
      served: stats.served,
      money: stats.money,
      happiness: world.happiness,
    });
    if (c.stars !== stars) {
      c.stars = stars;
      this.el.stars.innerHTML = starRow(stars);
    }

    // goals line
    const t = level.target;
    const s = stats.served;
    const okServe = s >= t.served;
    const okMoney = stats.money >= t.money;
    const okHappy = world.happiness >= t.happiness;
    const bits = [
      `<span class="${okServe ? 'goal-ok' : 'goal-no'}">Served ${s}/${t.served}</span>`,
      `<span class="${okMoney ? 'goal-ok' : 'goal-no'}">Goal $${t.money}</span>`,
      `<span class="${okHappy ? 'goal-ok' : 'goal-no'}">Happy ${t.happiness}%</span>`,
    ];
    if (level.features.restock) {
      const left = world.crates.boxesLeft;
      bits.push(`📦 ${Number.isFinite(left) ? left : '∞'} boxes`);
    }
    if (world.player.carry) bits.push('<span class="carry-on">Carrying a box</span>');
    const goalsHtml = bits.join(' · ');
    if (c.goals !== goalsHtml) {
      c.goals = goalsHtml;
      this.el.goals.innerHTML = goalsHtml;
    }

    // staff buttons active state
    if (this._staffLevel && world.staff) {
      const task = world.staff.task;
      if (c.staffTask !== task) {
        c.staffTask = task;
        this.el.staffBar.querySelectorAll('.staff-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.task === task);
        });
      }
    }
    void muted;
  }
}
