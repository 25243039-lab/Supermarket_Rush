import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SAVE_KEY,
  defaultProgress,
  loadProgress,
  recordResult,
  sanitizeProgress,
  saveProgress,
  isUnlocked,
} from '../src/game/storage.js';

function fakeStore() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    _map: map,
  };
}

test('default progress unlocks only level 1', () => {
  const p = defaultProgress();
  assert.equal(p.unlocked, 1);
  assert.deepEqual(p.stars, {});
  assert.equal(isUnlocked(p, 1), true);
  assert.equal(isUnlocked(p, 2), false);
});

test('save and load round-trip through localStorage-style store', () => {
  const store = fakeStore();
  const p = recordResult(defaultProgress(), 1, 2);
  assert.equal(p.unlocked, 2);
  assert.equal(p.stars[1], 2);
  saveProgress(p, store);
  const loaded = loadProgress(store);
  assert.equal(loaded.unlocked, 2);
  assert.equal(loaded.stars[1], 2);
});

test('levels unlock sequentially and stars only improve', () => {
  let p = defaultProgress();
  p = recordResult(p, 1, 1);
  assert.equal(p.unlocked, 2);
  p = recordResult(p, 2, 0); // failed level does not unlock level 3
  assert.equal(p.unlocked, 2);
  assert.equal(p.stars[2], undefined);
  p = recordResult(p, 2, 3);
  assert.equal(p.unlocked, 3);
  p = recordResult(p, 2, 1);
  assert.equal(p.stars[2], 3, 'best stars kept');
  for (let id = 3; id <= 10; id++) p = recordResult(p, id, 1);
  assert.equal(p.unlocked, 10, 'capped at the last level');
});

test('corrupt or hostile save data is sanitised', () => {
  const store = fakeStore();
  store.setItem(SAVE_KEY, '{not json');
  assert.deepEqual(loadProgress(store), defaultProgress());
  const s = sanitizeProgress({ unlocked: 999, stars: { 1: 99, 2: -4, abc: 2, 11: 3, 3: 2.7 }, muted: 1 });
  assert.equal(s.unlocked, 10);
  assert.equal(s.stars[1], 3);
  assert.equal(s.stars[2], undefined);
  assert.equal(s.stars[3], 2);
  assert.equal(s.stars[11], undefined);
  assert.equal(s.muted, true);
});

test('missing storage degrades gracefully', () => {
  const p = loadProgress(null);
  assert.deepEqual(p, defaultProgress());
  assert.equal(saveProgress(defaultProgress(), null), false);
});
