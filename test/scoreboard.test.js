import test from 'node:test';
import assert from 'node:assert/strict';
import {
  readPatch,
  createScoreTracker,
  combineCandidates,
} from '../src/scoreboard.js';

function digits(shift = 0, background = 230) {
  const pixels = new Uint8ClampedArray(40 * 20 * 4);
  for (let i = 0; i < pixels.length / 4; i++) {
    const x = i % 40,
      y = Math.floor(i / 40);
    const ink =
      y > 4 &&
      y < 15 &&
      ((x >= 8 + shift && x < 12 + shift) || (x >= 26 && x < 30));
    pixels.set(
      [
        ink ? 15 : background,
        ink ? 15 : background,
        ink ? 15 : background,
        255,
      ],
      i * 4,
    );
  }
  return readPatch(pixels);
}

test('a changed score must persist and a temporary return does not duplicate it', () => {
  const original = digits(),
    changed = digits(4),
    observe = createScoreTracker(original, 0);
  assert.equal(observe(changed, 6), undefined);
  assert.equal(observe(original, 12), undefined);
  assert.equal(observe(changed, 18), undefined);
  assert.equal(observe(changed, 24), undefined);
  assert.equal(observe(changed, 30).time, 18);
  for (const t of [36, 42, 48]) assert.equal(observe(original, t), undefined);
  for (const t of [54, 60, 66]) assert.equal(observe(changed, t), undefined);
});

test('losing the score graphic for a long passage cannot pinpoint a goal', () => {
  const original = digits(),
    observe = createScoreTracker(original, 0);
  for (const t of [6, 12, 18])
    assert.equal(observe(digits(4, 140), t), undefined);
  for (const t of [120, 126, 132])
    assert.equal(observe(digits(4), t), undefined);
});

test('plain calibration frames produce an actionable error', () => {
  assert.throws(
    () => createScoreTracker(readPatch(new Uint8ClampedArray(256)), 0),
    /contrast/,
  );
});

test('crowd evidence enriches a score change without moving its clip before the finish', () => {
  const sound = { kind: 'crowd', time: 18, reason: 'Crowd rise.' },
    score = { kind: 'score-change', time: 35, reason: 'Score changed.' };
  const merged = combineCandidates([sound], [score]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].time, 35);
  assert.equal(merged[0].evidence.corroboration.time, 18);
});
