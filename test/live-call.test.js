import assert from 'node:assert/strict';
import test from 'node:test';
import { captionCandidates } from '../src/recognition.js';
import { confirmedFinish } from '../src/finish-calls.js';
import { commentaryChance } from '../src/chances.js';
import { annotateGraphicPresence } from '../src/graphic-presence.js';
import { buildShortlist } from '../src/shortlist.js';

const cue = (start, body) => ({ start, end: start + 4, body });

test('a finish can be reported by the scoreline or across a penalty call', () => {
  for (const text of ['They fire City in front.', 'The striker scores a fourth.', "Through the middle, it's in and it's 2-1."]) {
    const hits = captionCandidates([cue(10, text)]);
    const goal = hits.find(e => e.kind === 'possible-goal');
    assert.ok(goal?.evidence.finishCall);
    assert.equal(buildShortlist(hits, 60)[0].primaryType, 'goal');
  }
  const penalty = [cue(10, 'The captain steps up and sends'), cue(14, 'the keeper the wrong way and they are back in it.')];
  assert(confirmedFinish(penalty, 0).time < 14);
  assert.equal(confirmedFinish([cue(10, 'Can he send the keeper the wrong way?')], 0), undefined);
});

test('a later confirmation times the goal to the preceding contact on a delivery', () => {
  const attack = cue(80, 'The winger crosses, the striker is there!');
  const followup = cue(88, 'That sends them into a two-goal lead.');
  const hits = captionCandidates([attack,followup]);
  assert(hits.some(e => e.time < 84 && e.evidence.finishCall?.confirmation.start === 88));
  assert.equal(confirmedFinish([attack,cue(84,'The header went wide.'),followup],0),undefined);
  assert.equal(confirmedFinish([attack,cue(120,followup.body)],0),undefined);
  assert.equal(confirmedFinish([cue(80,'If the winger fires Town ahead.'),followup],0),undefined);
});

test('lineup, conditional and historical goal discussion produces no new goal', () => {
  for (const text of [
    'The captain starts in goal for the visitors.',
    'He scored his first goal for his country in March.',
    'That might well be the winning goal for the visitors if this lasts.',
    'He has scored a goal here before.',
  ]) assert(!captionCandidates([cue(0,text)]).some(e=>e.kind==='possible-goal'),text);
  assert.equal(commentaryChance(cue(15, 'They have just over hit that pass.')),undefined);
  assert.equal(commentaryChance(cue(15, 'The forward flashes one past the far post.'))?.outcome,'near-miss');
});

test('sustained graphic presence supports review order without excluding early or uncalibrated clips', () => {
  const graphic = Array.from({length:25}, (_,i) => ({time:300+6*i,visible:true}));
  const event = time => ({ time,kind:'chance',outcome:'save',evidence:{ caption:cue(time,'What a save!'), trigger:'what a save'} });
  const events = [event(15),event(360),event(480)];
  assert.equal(annotateGraphicPresence(events,graphic.slice(0,2)),events);
  const rows=annotateGraphicPresence(events,graphic);
  assert.deepEqual(rows.map(e=>e.evidence.scoreGraphicNearby),[false,true,true]);
  assert.deepEqual(buildShortlist(rows,550).map(c=>c.time),[360,480,15]);
  assert.equal(events[0].evidence.scoreGraphicNearby,undefined);
});

test('a career tally alone creates no goal and an independent finish in the same cue survives', () => {
  for (const text of ['Another landmark, 41st goal for Town.', 'She scores six goals in nine appearances for City.']) {
    assert.equal(captionCandidates([cue(90, text)]).filter(e => e.kind === 'possible-goal').length, 0);
  }
  for (const text of ['She scores! Her 41st goal for Town.', 'Town makes it 2-1. He scores six goals in nine appearances.']) {
    assert.equal(captionCandidates([cue(90, text)]).filter(e => e.kind === 'possible-goal').length, 1);
  }
});
