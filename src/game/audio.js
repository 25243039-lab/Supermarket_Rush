// Small Web Audio sound-effect engine (all effects synthesised, no asset files).
export class Sfx {
  constructor(muted = false) {
    this.ctx = null;
    this.master = null;
    this.muted = muted;
  }

  unlock() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.3;
        this.master.connect(this.ctx.destination);
      } catch {
        this.ctx = null;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.3;
  }

  tone({ freq = 440, to = null, dur = 0.15, type = 'sine', vol = 0.6, delay = 0 }) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  noise({ dur = 0.25, vol = 0.4, delay = 0, freq = 900 }) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    const gain = this.ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start(t0);
  }

  play(name) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'click':
        this.tone({ freq: 620, dur: 0.06, type: 'triangle', vol: 0.35 });
        break;
      case 'scan':
        this.tone({ freq: 1180, dur: 0.09, type: 'square', vol: 0.35 });
        break;
      case 'served':
        this.tone({ freq: 880, dur: 0.1, type: 'triangle', vol: 0.45 });
        this.tone({ freq: 1320, dur: 0.16, type: 'triangle', vol: 0.45, delay: 0.09 });
        break;
      case 'pickup':
        this.tone({ freq: 420, to: 720, dur: 0.12, type: 'sine', vol: 0.5 });
        break;
      case 'restock':
        this.tone({ freq: 260, to: 180, dur: 0.14, type: 'triangle', vol: 0.5 });
        this.tone({ freq: 660, dur: 0.1, type: 'sine', vol: 0.35, delay: 0.1 });
        break;
      case 'clean':
        this.noise({ dur: 0.28, vol: 0.35, freq: 1400 });
        this.tone({ freq: 900, to: 1500, dur: 0.14, type: 'sine', vol: 0.3, delay: 0.08 });
        break;
      case 'trash':
        this.tone({ freq: 520, to: 240, dur: 0.16, type: 'sawtooth', vol: 0.25 });
        break;
      case 'slip':
        this.tone({ freq: 700, to: 160, dur: 0.35, type: 'sine', vol: 0.45 });
        break;
      case 'lost':
        this.tone({ freq: 380, to: 140, dur: 0.4, type: 'sawtooth', vol: 0.35 });
        break;
      case 'staff':
        this.tone({ freq: 520, dur: 0.1, type: 'square', vol: 0.35 });
        this.tone({ freq: 780, dur: 0.12, type: 'square', vol: 0.35, delay: 0.1 });
        break;
      case 'target':
        [660, 880, 1100].forEach((f, i) => this.tone({ freq: f, dur: 0.16, type: 'triangle', vol: 0.4, delay: i * 0.11 }));
        break;
      case 'win':
        [523, 659, 784, 1046].forEach((f, i) => this.tone({ freq: f, dur: 0.24, type: 'triangle', vol: 0.45, delay: i * 0.13 }));
        break;
      case 'fail':
        [440, 370, 294].forEach((f, i) => this.tone({ freq: f, dur: 0.3, type: 'sine', vol: 0.4, delay: i * 0.16 }));
        break;
      case 'tick':
        this.tone({ freq: 1000, dur: 0.04, type: 'square', vol: 0.2 });
        break;
      case 'spill':
        this.tone({ freq: 500, to: 220, dur: 0.3, type: 'sine', vol: 0.4 });
        break;
      case 'expired':
        this.tone({ freq: 740, to: 620, dur: 0.12, type: 'square', vol: 0.22 });
        this.tone({ freq: 740, to: 620, dur: 0.12, type: 'square', vol: 0.22, delay: 0.16 });
        break;
      case 'complain':
        this.tone({ freq: 330, to: 240, dur: 0.2, type: 'sawtooth', vol: 0.28 });
        break;
      default:
        break;
    }
  }
}
