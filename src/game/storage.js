// Progress persistence with localStorage (unlocked levels, stars, mute setting).
import { LEVEL_COUNT } from './levels.js';

export const SAVE_KEY = 'supermarket-rush-save-v1';

export function defaultProgress() {
  return { unlocked: 1, stars: {}, muted: false };
}

export function sanitizeProgress(raw) {
  const base = defaultProgress();
  if (!raw || typeof raw !== 'object') return base;
  let unlocked = Number.isFinite(raw.unlocked) ? Math.floor(raw.unlocked) : 1;
  unlocked = Math.max(1, Math.min(LEVEL_COUNT, unlocked));
  const stars = {};
  if (raw.stars && typeof raw.stars === 'object') {
    for (const [k, v] of Object.entries(raw.stars)) {
      const id = Number(k);
      const n = Math.floor(Number(v));
      if (Number.isInteger(id) && id >= 1 && id <= LEVEL_COUNT && n >= 1) stars[id] = Math.min(3, n);
    }
  }
  return { unlocked, stars, muted: !!raw.muted };
}

export function loadProgress(store = safeStore()) {
  if (!store) return defaultProgress();
  try {
    const raw = store.getItem(SAVE_KEY);
    if (!raw) return defaultProgress();
    return sanitizeProgress(JSON.parse(raw));
  } catch {
    return defaultProgress();
  }
}

export function saveProgress(progress, store = safeStore()) {
  if (!store) return false;
  try {
    store.setItem(SAVE_KEY, JSON.stringify(progress));
    return true;
  } catch {
    return false;
  }
}

/** Pure helper: returns updated progress after a finished level. */
export function recordResult(progress, levelId, stars) {
  const next = sanitizeProgress(progress);
  const id = Math.floor(Number(levelId));
  if (!Number.isInteger(id) || id < 1 || id > LEVEL_COUNT) return next;
  const earned = Math.max(0, Math.min(3, Math.floor(Number(stars) || 0)));
  if (earned > 0) {
    next.stars[id] = Math.max(next.stars[id] || 0, earned);
    next.unlocked = Math.max(next.unlocked, Math.min(LEVEL_COUNT, id + 1));
  }
  return next;
}

export function setMuted(progress, muted) {
  const next = sanitizeProgress(progress);
  next.muted = !!muted;
  return next;
}

export function isUnlocked(progress, levelId) {
  return levelId <= (progress?.unlocked || 1);
}

function safeStore() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) return globalThis.localStorage;
  } catch {
    /* localStorage can throw in private mode */
  }
  return null;
}
