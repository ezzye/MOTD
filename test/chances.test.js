import assert from 'node:assert/strict';
import test from 'node:test';
import { captionCandidates, rankCandidates } from '../src/recognition.js';
import { combineCandidates } from '../src/scoreboard.js';

function calls(...text) {
  return captionCandidates(text.map((body, i) => ({ start: 20 + 3*i, end: 23 + 3*i, body })));
}

test('distinguishes a goalkeeper intervention from a shot against the frame or wide', () => {
  for (const body of ['A big save early on.', 'What a save!', 'The keeper tips it over the bar.',
    'It is held onto by the goalkeeper.', 'That deflection made it straightforward for the keeper.']) {
    assert.equal(calls(body)[0]?.outcome, 'save', body);
  }
  for (const body of ['Just wide!', 'The header goes just over.', 'That flies off the crossbar.']) {
    assert.equal(calls(body)[0]?.outcome, 'near-miss', body);
  }
});
test('attributes a split call to the responding cue and retains neighboring words', () => {
  const [saved] = calls('The winger shoots.', 'Safe by the goalkeeper.');
  assert.equal(saved.outcome, 'save');
  assert.ok(saved.time >= 23 && saved.time < 26);
  assert.match(saved.evidence.previousCue, /shoots/);
  assert.equal(calls('The forward hits it.', 'It was not a million miles away.')[0].outcome, 'near-miss');
  assert.equal(calls('Not a million miles from the stadium.').length, 0);
});
test('rejects recap, conjecture, ordinary distribution and non-football phrases', () => {
  for (const body of ['Last week the keeper made a great save.', 'He did not need to make a save.',
    'They have wide players.', 'The keeper collects the cross.', 'They should save time.']) {
    assert.equal(calls(body).length, 0, body);
  }
});
test('retains a keeper intervention immediately before a goal and keeps its evidence', () => {
  const chances = rankCandidates([], calls('What a save!', 'He scores!'));
  const rows = combineCandidates(chances, [{ time: 28, kind: 'score-change', reason: 'Score changed', evidence: {} }]);
  assert.deepEqual(rows.map(e=>e.outcome || e.kind), ['save','score-change']);
});
test('recognises a delivery followed by a short repeated name as an unclassified attacking passage', () => {
  const cues = [
    {start: 10, end: 12, body: 'She slides the ball across for Dawson.'},
    {start: 12.1, end: 13, body: 'Dawson!'},
  ];
  const result = captionCandidates(cues);
  assert.equal(result[0]?.outcome, 'attempt');
  assert.equal(result[0].evidence.previousCue, cues[0].body);
  assert.equal(captionCandidates([{...cues[0], body:'A long season for Dawson.'},cues[1]]).length,0);
  assert.equal(captionCandidates([cues[0],{...cues[1],start:28,end:29}]).length,0);
});
test('identifies a deflection against the upright despite compressed auto-captions', () => {
  assert.equal(calls('Deflection makes the post!')[0]?.outcome, 'near-miss');
});
test('recognises a tip away and avoids match summaries, hypothetical chances and clock calls', () => {
  assert.equal(calls('A header, tipped away by the keeper.')[0]?.outcome, 'save');
  assert.equal(calls('A decent save by the keeper.')[0]?.outcome,'save');
  for (const body of ["There is just over ten to go.", "Still waiting to really generate a clear chance.",
    "What a chance it was for the winger.", "They've hit the post as well, and now it is half time."]) {
    assert.equal(calls(body).length,0,body);
  }
});

test('recognises a save as smaller speech recognisers write it', async () => {
  const { commentaryChance } = await import('../src/chances.js');
  const cue = body => ({ start: 10, end: 14, body });
  assert.equal(commentaryChance(cue('Marwick shoots, save by Halloran.'))?.outcome, 'save');
  assert.equal(commentaryChance(cue('It was deflected and that made it straight forward for Halloran.'))?.outcome, 'save');
  assert.equal(commentaryChance(cue('A simple save by the bank on the mortgage.')), undefined, 'no shot, no save');
});
