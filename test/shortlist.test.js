import assert from 'node:assert/strict';
import test from 'node:test';
import { clipWindow } from '../src/clips.js';
import { buildShortlist } from '../src/shortlist.js';

const shot = (time, text = 'The keeper makes a fine save!', evidence = {}) => ({
  time,
  kind: 'chance',
  outcome: 'save',
  source: 'caption',
  evidence: { caption: { start: time, end: time + 2, text }, trigger: 'a fine save', ...evidence },
});

test('keeps weak audio and untyped replays outside the shortlist', () => {
  const save = shot(108);
  const review = [
    { time: 10, kind: 'replay', evidence: { replay: { startedAt: 18, endedAt: 30 } } },
    { time: 60, kind: 'crowd', score: 99 },
    { time: 90, kind: 'chance', outcome: 'attempt', evidence: { trigger: 'Alvarez' } },
    { time: 140, kind: 'possible-goal', evidence: { caption: { text: 'After the check the goal stands.' } } },
    { time: 160, kind: 'possible-goal', evidence: { caption: { text: 'He missed the opportunity to make it 2–0.' } } },
    shot(170, 'The keeper made a fine save earlier in the game.'),
    save,
  ];
  const clips = buildShortlist(review, 200);
  assert.deepEqual(clips.map((clip) => clip.events), [[save]]);
  assert.equal(clips[0].events[0], save);
  assert.equal(review.length, 7);
});

test('bundles separately reviewable actions into the actual export window', () => {
  const save = shot(101);
  const goal = { time: 111, kind: 'score-change', source: 'scoreboard', evidence: { firstChangedAt: 111 } };
  const other = shot(158);
  const clips = buildShortlist([other, goal, save], 220);
  assert.equal(clips.length, 2);
  const [combined] = clips;
  assert.equal(combined.kind, 'score-change');
  assert.deepEqual(combined.events, [save, goal]);
  assert.equal(combined.clip.end - combined.clip.start, 30);
  assert.ok(combined.clip.start <= save.time - 6);
  assert.ok(combined.clip.end >= goal.time + 3);
  assert.deepEqual(clipWindow(combined.time, 220, { lead: combined.lead }), combined.clip);
  assert.deepEqual(clips, buildShortlist([save, other, goal], 220));
});

test('keeps supported attacking calls and ranks film-derived keeper evidence above captions', () => {
  const captionSave = shot(20);
  const attack = {
    time: 60,
    kind: 'chance',
    outcome: 'attempt',
    source: 'audio+caption',
    evidence: { trigger: 'Okafor', previousCue: 'The midfielder slides it to Okafor.', audio: { peakTime: 60 } },
  };
  const filmSave = {
    time: 180,
    kind: 'chance',
    outcome: 'save',
    evidence: { keeper: { stoppedAt: 180 } },
  };
  assert.deepEqual(buildShortlist([attack, captionSave, filmSave], 250).flatMap((clip) => clip.events),
    [filmSave, captionSave, attack]);
});

test('caps clips at source boundaries and accepts manually marked moments', () => {
  const mark = { time: 12, kind: 'manual' };
  const clips = buildShortlist([shot(0), mark, shot(13)], 12);
  assert.equal(clips.length, 1);
  assert.deepEqual(clips[0].clip, { start: 0, end: 12 });
  assert.deepEqual(clips[0].events, [shot(0), mark]);
  assert.deepEqual(buildShortlist([mark], 0), []);
});

test('distinguishes a live cue leading into analysis from a retrospective call', () => {
  const continuing = shot(65, 'comfortably for the keeper based on what we have seen so far.', {
    trigger: 'the deflection makes it comfortably for',
    previousCue: 'the deflection makes it',
  });
  const retrospective = shot(115, 'Earlier in the game the keeper made a fine save.');
  assert.deepEqual(buildShortlist([continuing, retrospective], 150).flatMap((clip) => clip.events), [continuing]);
});
test('at equal evidence strength a specific save precedes an unclassified replayed chance', () => {
  const vague = { time: 20, kind: 'chance', outcome: 'attempt',
    evidence: { caption: {text:'What a chance!'}, trigger:'what a chance', replay: {startedAt:29,endedAt:39} } };
  const save = shot(85);
  const ranked = buildShortlist([vague, save], 150);
  assert.equal(ranked[0].rankScore, ranked[1].rankScore);
  assert.deepEqual(ranked.map(clip => clip.outcome), ['save', 'attempt']);
});
