import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeClosePlayCandidates } from '../src/close-play.js';
import { captionCandidates } from '../src/recognition.js';
import { buildShortlist, classifySuggestion } from '../src/shortlist.js';

const cue = (start, end, body) => ({ start, end, body });
const replay = (startedAt, endedAt) => ({ kind: 'replay', evidence: { replay: { startedAt, endedAt } } });
const contacts = (events) => events.filter(event => event.evidence?.keeperSequence);

test('preserves a second save through a split cue about the follow-up', () => {
  const cues = [
    cue(60, 62.2, 'Mira shoots for goal. Deen has to make the save, and the rebound falls to Rusk. Deen has'),
    cue(62.2, 65, 'to make another one after the deflection.'),
  ];
  const existing = captionCandidates(cues);
  assert.equal(existing.length, 1);
  const merged = mergeClosePlayCandidates(existing, cues);
  const saves = contacts(merged);
  assert.equal(merged.length, 2);
  assert.deepEqual(saves.map(event => event.evidence.keeperSequence.ordinal), [1, 2]);
  assert.ok(saves[1].time > saves[0].time && saves[1].time - saves[0].time < 2);
  assert.equal(saves[0].evidence.caption.start, saves[1].evidence.caption.start);
  assert.deepEqual(saves[1].evidence.keeperSequence.captions.map(item => item.start), [60, 62.2]);
  const [clip] = buildShortlist(merged, 130);
  assert.deepEqual(clip.events, saves);
  assert.equal(clip.primaryType, 'save');
  assert.deepEqual(clip.secondaryTypes, []);
  assert.deepEqual(clip.typeEvidence.map(item => [item.type, item.contact.ordinal]), [['save', 1], ['save', 2]]);
  for (const save of saves) assert.ok(clip.clip.start < save.time && save.time < clip.clip.end);
});

test('requires a separately described second stop after a double-save call', () => {
  const first = cue(90, 92, "It's poked forward. It's a brilliant save!");
  const double = cue(92, 95, "It's a terrific double save by Deen.");
  const second = cue(95, 98, 'The second from Park was even better.');
  const say = (cues, replays) => contacts(mergeClosePlayCandidates(captionCandidates(cues), cues, replays));
  assert.equal(say([first, double, second]).length, 2);
  assert.equal(say([first, double]).length, 0);
  assert.equal(say([double, second]).length, 0);
  assert.equal(say([first, double, cue(95, 96, 'Corner taken.'), { ...second, start: 96 }]).length, 0);
  assert.equal(say([first, double, { ...second, body: 'On the replay, the second from Park was even better.' }]).length, 0);
  assert.equal(say([cue(85, 89, 'Watch it again.'), first, double, second]).length, 0);
  assert.equal(say([first, double, second], [replay(89, 106)]).length, 0);
});

test('keeps one prediction per contact when the same contact is repeated', () => {
  const cues = [
    cue(100, 103, 'Mira shoots for goal. Deen makes the save, and then another save.'),
  ];
  const saves = contacts(mergeClosePlayCandidates([], cues));
  assert.equal(saves.length, 2);
  const duplicate = { ...saves[0], time: saves[0].time + 2.2 };
  const goal = { time: 108, kind: 'score-change' };
  const [clip] = buildShortlist([goal, ...saves, duplicate], 140);
  assert.deepEqual(clip.secondaryTypes, ['save']);
  assert.deepEqual(clip.typeEvidence.map(item => [item.type, item.contact?.ordinal]),
    [['goal', undefined], ['save', 1], ['save', 2]]);
});

test('keeps a speculative penalty save in raw review without a Save label', () => {
  const cues = [
    cue(90, 95, "She hasn't had a shot to save."),
    cue(95, 98, "I'd say she's due a save. Ortiz steps up now."),
  ];
  const saves = mergeClosePlayCandidates([{
    time: 96, kind: 'chance', outcome: 'save',
    evidence: { caption: { start: 95, end: 98, text: cues[1].body }, trigger: 'save' },
  }], cues);
  assert.equal(saves[0].evidence.speculative.trigger, 'due a save');
  const [clip] = buildShortlist([{ time: 99, kind: 'score-change' }, ...saves], 120);
  assert.deepEqual(clip.typeEvidence.map(item => item.type), ['goal']);
});

test('uses the original close-range attempt when the near-post delivery is described later', () => {
  const live = cue(40, 44, "Ortiz is still going and Barnes can't quite turn it.");
  const near = cue(48, 51, 'Barnes runs to the near post.');
  const delivery = cue(51, 54, 'That is the only place Ortiz can cross it.');
  const cues = [live, near, delivery];
  const evidence = [replay(47, 65)];
  const [miss] = mergeClosePlayCandidates([], cues, evidence);
  assert.equal(miss.outcome, 'near-miss');
  assert.equal(miss.source, 'caption+replay');
  assert.deepEqual(miss.evidence.nearPostFinish.explanation.map(item => item.start), [48, 51]);
  assert.ok(miss.time > live.start && miss.time <= live.end);
  const [clip] = buildShortlist([miss], 110);
  assert.equal(clip.primaryType, 'near-miss');
  assert.equal(clip.primaryTypeStatus, 'supported');
  for (const candidate of [[near, delivery], [live, near], [live, cue(44, 47, 'Corner taken.'), near, delivery]]) {
    assert.deepEqual(mergeClosePlayCandidates([], candidate, evidence), []);
  }
  assert.deepEqual(mergeClosePlayCandidates([], cues, [replay(38, 64)]), []);
});

test('retains the score estimate when the commentary is too late, with earlier review files still supported', () => {
  const clip = { start: 85, end: 115 };
  const goal = { time: 100, kind: 'score-change' };
  const late = { time: 110, kind: 'possible-goal', source: 'caption', evidence: { caption: { text: 'Ortiz scores!' } } };
  const estimatedGoal = { ...goal, evidence: { estimatedActionAt: 100, firstChangedAt: 112, corroboration: late } };
  const [estimated] = classifySuggestion(estimatedGoal, clip).typeEvidence;
  assert.equal(estimated.time, 100);
  assert.equal(estimated.source, 'scoreboard');
  assert.match(estimated.reason, /estimated separately from the first changed reading/);

  const close = { ...estimatedGoal, evidence: { ...estimatedGoal.evidence, corroboration: { ...late, time: 104 } } };
  const [corroborated] = classifySuggestion(close, clip).typeEvidence;
  assert.equal(corroborated.time, 104);
  assert.equal(corroborated.source, 'scoreboard+caption');
  const [old] = classifySuggestion({ ...goal, evidence: { corroboration: late } }, clip).typeEvidence;
  assert.equal(old.time, 110);
});
