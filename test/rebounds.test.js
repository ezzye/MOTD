import assert from 'node:assert/strict';
import test from 'node:test';
import { recogniseReboundSaves, mergeReboundSaves } from '../src/rebounds.js';

const scoreboard = [{time: 40, kind: 'score-change'}];
const live = {start: 30,end: 33,body: 'The striker shoots off the post. The ball runs loose.'};
const angle = {start: 65,end: 68,body: 'Watch it again from this angle.'};
const save = {start: 76,end: 79,body: 'What a save with his fingertips!'};
test('links a replay-confirmed save to the original shot before a rebound goal', () => {
  const result = recogniseReboundSaves([live,angle,save], scoreboard);
  assert.equal(result.length, 1);
  assert.ok(result[0].time >= live.start && result[0].time < live.end);
  assert.equal(result[0].evidence.saveConfirmation.start, save.start);
  const merged = mergeReboundSaves([...scoreboard,{time:result[0].time,kind:'chance',outcome:'near-miss'}],result);
  assert.deepEqual(merged.map(e=>e.outcome || e.kind), ['score-change','save']);
});
test('requires live woodwork, score change, replay context and affirmative evidence before restart', () => {
  for(const [cues,score] of [[[live,save],scoreboard], [[angle,save],scoreboard], [[live,angle,save],[]],
    [[live,angle,{...save,body:'Not sure whether it was a great save.'}],scoreboard],
    [[live,angle,{start:70,end:71,body:'We are back in play.'},save],scoreboard]]) {
    assert.deepEqual(recogniseReboundSaves(cues,score),[]);
  }
});

test('anchors the rebound search to the observed score change when the estimated finish leads the shot call', () => {
  const estimated = [{ time: 29, kind: 'score-change', evidence: { firstChangedAt: 36, estimatedActionAt: 29 } }];
  const [action] = recogniseReboundSaves([live, angle, save], estimated);
  assert.equal(action.outcome, 'save');
  assert.equal(action.evidence.scoreChangeTime, 36);
  assert.ok(action.time >= live.start && action.time <= live.end);
});
