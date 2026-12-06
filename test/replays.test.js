import assert from 'node:assert/strict';
import test from 'node:test';
import { createReplayFrameMatcher, createReplayTracker, mergeReplayCandidates, pitchCoverage, scanReplays } from '../src/replays.js';

function picture(kind, brightness = 0) {
  const pixels = new Uint8ClampedArray(64 * 36 * 4);
  for (let y = 0; y < 36; y++) {
    for (let x = 0; x < 64; x++) {
      const start = kind === 'other' ? 37 : 26;
      const logo = kind !== 'blank' && x >= start && x < start + 8 && y >= 12 && y < 23;
      const colour = kind === 'pitch' ? [63, 106, 34] : logo ? [18, 11, 36] : [211, 210, 220];
      pixels.set([...colour.map((channel) => channel + brightness), 255], 4 * (y * 64 + x));
    }
  }
  return pixels;
}

function scan(samples, end, hasPitch = () => true) {
  const tracker = createReplayTracker(end);
  for (let index = 0; index <= end * 5; index++) {
    const time = index / 5;
    tracker.observe(time, samples.includes(time) ? 0.94 : null, !samples.includes(time) && hasPitch(time));
  }
  return tracker.finish();
}

test('the calibrated graphic can vary in brightness and score without matching plain or different cards', () => {
  const match = createReplayFrameMatcher(picture('logo'));
  const withChangedScore = picture('logo', 7);
  withChangedScore.fill(0, 64 * 32 * 4);
  assert.ok(match(withChangedScore) > 0.9);
  assert.equal(match(picture('blank')), null);
  assert.equal(match(picture('other')), null);
  assert.equal(match(picture('pitch')), null);
});

test('a blank or pitch frame gives actionable replay calibration feedback', () => {
  assert.throws(() => createReplayFrameMatcher(picture('blank')), /full-screen replay graphic/);
  assert.throws(() => createReplayFrameMatcher(picture('pitch')), /full-screen replay graphic/);
  assert.equal(pitchCoverage(picture('pitch')), 1);
});

test('several pictures from each transition become one review suggestion with both original times', () => {
  const [moment, duplicate] = scan([25, 25.2, 25.6, 36, 36.2, 36.4], 44);
  assert.equal(duplicate, undefined);
  assert.equal(moment.kind, 'replay');
  assert.equal(moment.time, 17);
  assert.deepEqual(moment.evidence.replay, { startedAt: 25, endedAt: 36, graphicMatch: 0.94 });
});

test('isolated, frozen, out-of-range and off-pitch transitions do not become candidates', () => {
  assert.deepEqual(scan([25], 31), []);
  assert.deepEqual(scan([25, 25.2, 25.4, 25.6, 25.8, 26, 26.2, 26.4, 26.6, 31], 34), []);
  assert.deepEqual(scan([25, 61], 64), []);
  assert.deepEqual(scan([25, 34], 36, (time) => time < 25), []);
  assert.deepEqual(scan([25, 34], 36, (time) => time >= 25), []);
});

test('the replay review list is capped across long recordings', () => {
  const samples = Array.from({ length: 39 }, (_, index) => [25 + 46 * index, 30 + 46 * index]).flat();
  const results = scan(samples, samples.at(-1) + 2);
  assert.equal(results.length, 36);
  assert.ok(results.at(-1).time > samples.at(-7));
});

function caption(time, outcome, text, trigger) {
  return {
    time, kind: 'chance', outcome, source: 'caption', reason: text,
    evidence: { trigger, caption: { start: time, end: time + 1, text } },
  };
}

test('explicit replay commentary moves to the earlier estimated action while keeping the original cue', () => {
  const replays = scan([25, 36], 44);
  const save = caption(28, 'save', 'What a save!', 'what a save');
  const [result] = mergeReplayCandidates([save], replays);
  assert.equal(result.time, 17);
  assert.equal(result.outcome, 'save');
  assert.equal(result.source, 'caption+replay');
  assert.deepEqual(result.evidence.replayCommentary, [{ time: 28, caption: save.evidence.caption, trigger: 'what a save' }]);
  assert.equal(save.time, 28);
});

test('nearby live commentary keeps its time and compound plays keep distinct outcomes', () => {
  const replays = scan([25, 36], 44);
  const live = caption(19, 'save', 'Great save!', 'great save');
  const save = caption(28, 'save', 'What a save!', 'what a save');
  const miss = caption(30, 'near-miss', 'His next effort was just wide.', 'just wide');
  const result = mergeReplayCandidates([live, save, miss], replays);
  assert.deepEqual(result.map(({ time, outcome }) => [time, outcome]), [[17, 'near-miss'], [19, 'save']]);
  assert.equal(result[1].evidence.replayCommentary[0].time, 28);
});

test('negation, weak wording and historical talk leave the replay separate from chance suggestions', () => {
  const replays = scan([25, 36], 44);
  const negated = caption(28, 'save', "He didn't make a save.", 'make a save');
  const vague = caption(30, 'attempt', 'Earlier he had a shot from distance.', 'had a shot');
  const historical = caption(32, 'near-miss', 'That was just wide last week too.', 'just wide');
  assert.deepEqual(mergeReplayCandidates([negated, vague, historical], replays), replays);
  assert.deepEqual(mergeReplayCandidates([negated, vague, historical], []), [negated, vague, historical]);
});

test('a missing calibration or cancelled scan stops before opening the video', async () => {
  await assert.rejects(scanReplays(new Blob()), /Choose a replay graphic/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(scanReplays(new Blob(), { time: 3 }, { signal: controller.signal }), { name: 'AbortError' });
});
