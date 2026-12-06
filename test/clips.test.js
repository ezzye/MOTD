import assert from 'node:assert/strict';
import test from 'node:test';
import { clipWindow, exportClip, supercutWindows, exportSupercut } from '../src/clips.js';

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

test('supercut sorts footage and unions overlap, containment and touching boundaries', () => {
  const windows = [{ start: 70, end: 100 }, { start: 10, end: 40 }, { start: 25, end: 55 },
    { start: 12, end: 20 }, { start: 55, end: 60 }];
  assert.deepEqual(supercutWindows(windows, 100), [{ start: 10, end: 60 }, { start: 70, end: 100 }]);
  assert.equal(windows[0].start, 70, 'keeps caller windows unchanged');
});

test('supercut rejects invalid footage and empty selections', async () => {
  for (const window of [{ start: -1, end: 10 }, { start: 5, end: 5 }, { start: 0, end: Infinity }, { start: 0, end: 101 }])
    assert.throws(() => supercutWindows([window], 100), /inside the recording/);
  assert.deepEqual(supercutWindows([], 100), []);
  await assert.rejects(exportSupercut(new Blob(['test']), { windows: [], duration: 100 }), /Select at least one/);
  const reason = new DOMException('Cancelled by the user', 'AbortError');
  await assert.rejects(exportSupercut(null, { signal: AbortSignal.abort(reason) }), e => e === reason);
});
