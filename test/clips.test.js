import assert from 'node:assert/strict';
import test from 'node:test';
import { clipWindow, exportClip } from '../src/clips.js';

test('keeps 18 seconds before and 12 seconds after an interior moment', () => {
  assert.deepEqual(clipWindow(52.5, 100), { start: 34.5, end: 64.5 });
});

test('keeps 30 seconds at both source boundaries', () => {
  assert.deepEqual(clipWindow(4, 100), { start: 0, end: 30 });
  assert.deepEqual(clipWindow(97, 100), { start: 70, end: 100 });
  assert.deepEqual(clipWindow(-1, 100), { start: 0, end: 30 });
  assert.deepEqual(clipWindow(102, 100), { start: 70, end: 100 });
});

test('uses all of a 30-second or shorter source', () => {
  assert.deepEqual(clipWindow(18, 30), { start: 0, end: 30 });
  assert.deepEqual(clipWindow(12, 13.75), { start: 0, end: 13.75 });
});

test('changes the event position inside the clip without changing its length', () => {
  assert.deepEqual(clipWindow(53, 100, { lead: 0 }), { start: 53, end: 83 });
  assert.deepEqual(clipWindow(53, 100, { lead: 30 }), { start: 23, end: 53 });
});

test('reports invalid times, durations and lead lengths', () => {
  assert.throws(() => clipWindow(NaN, 100), /valid moment time/);
  assert.throws(() => clipWindow(0, Infinity), /finite, positive duration/);
  assert.throws(() => clipWindow(0, 0), /finite, positive duration/);
  assert.throws(() => clipWindow(0, 100, { lead: -1 }), /lead time/);
  assert.throws(() => clipWindow(0, 100, { lead: 31 }), /lead time/);
});

test('rejects empty file selections before checking browser support', async () => {
  await assert.rejects(exportClip(null, { time: 10 }), /Choose a local video file/);
  await assert.rejects(exportClip(new Blob(), { time: 10 }), /Choose a local video file/);
});

test('preserves an abort reason before doing any work', async () => {
  const reason = new DOMException('Cancelled by the user', 'AbortError');
  await assert.rejects(exportClip(null, { signal: AbortSignal.abort(reason) }), error => error === reason);
});
