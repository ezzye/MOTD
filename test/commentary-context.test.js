import test from 'node:test';
import assert from 'node:assert/strict';
import { markRetrospectiveCalls } from '../src/commentary-context.js';
import { buildShortlist } from '../src/shortlist.js';
const event = (start,text) => ({ time:start,kind:'chance',outcome:'save',evidence:{caption:{start,end:start+1,text},trigger:'save'} });
test('repeated praise during discussion of an old goal remains in raw suggestions',()=>{
  const cues=[{start:3,end:6,body:'The crowd just watched it on the stadium screen.'}];
  const raw=[event(12,'What a save!')];
  const flagged=markRetrospectiveCalls(raw,cues);
  assert.equal(flagged[0].evidence.retrospective.start,3);
  assert.equal(buildShortlist(flagged,120).length,0);
  assert.equal(raw[0].evidence.retrospective,undefined);
});
test('reset retrospective context after a new shot or a long gap',()=>{
  const cues=[{start:3,end:6,body:'Looking back at their first goal.'},{start:7,end:9,body:'The forward breaks away and shoots!'}];
  assert.equal(markRetrospectiveCalls([event(12,'What a save!')],cues)[0].evidence.retrospective,undefined);
  assert.equal(markRetrospectiveCalls([event(90,'What a save!')],cues.slice(0,1))[0].evidence.retrospective,undefined);
  assert.ok(markRetrospectiveCalls([event(12,'Not only was that a great save by the keeper')],cues)[0].evidence.retrospective);
});
