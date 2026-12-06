// In a rebound goal, the replay analyst can confirm a keeper touch well after
// the live shot. Anchor that evidence to a separate, earlier woodwork call.
import { commentaryChance } from './chances.js';

const restart = /\b(?:kick[ -]?off|(?:back|gets? (?:us|the game)) (?:under ?way|started)|(?:takes?|wins?|concedes?) (?:the |a )?(?:corner|free kick|throw[ -]in)|back in play)\b/i;
const replayOrTouch = /\b(?:replay|(?:look|watch|see) (?:it|that|this) again|(?:this|another) (?:angle|look)|from (?:that|this|another) angle|goalkeeper gets? a hand|keeper gets? (?:a |his |her )?(?:hand|touch)|hand on (?:the ball|it)|falls? to|rebound)\b/i;
const confirmedSave = /\b(?:what a save|(?:a |another )(?:brilliant|wonderful|fine|great|excellent|terrific|superb) save|(?:goal)?keeper (?:did |does )?(?:get|got|gets) (?:a |his |her )?(?:hand|touch) (?:to|on) it)\b/i;
const uncertain = /\b(?:might|may|whether|if|perhaps|maybe|unsure|not sure)\b/i;
const woodwork = /\b(?:post|bar|crossbar|woodwork|upright)\b/i;

export function recogniseReboundSaves(cues, scores) {
  const results = [];
  for (const score of scores) {
    const changeAt = score.evidence?.firstChangedAt ?? score.time;
    const prior = cues.filter(cue => cue.start <= changeAt && cue.end >= changeAt - 24);
    const shot = prior.map((cue, i) => ({ cue, chance: commentaryChance(cue, prior[i - 1]) }))
      .filter(({ chance }) => chance?.outcome === 'near-miss' && woodwork.test(chance.trigger)
        && chance.time <= changeAt && changeAt - chance.time <= 24).at(-1);
    if (!shot) continue;
    const after = cues.filter(cue => cue.start >= changeAt && cue.start <= changeAt + 80);
    let context;
    let confirmation;
    for (const cue of after) {
      if (restart.test(cue.body)) break;
      if (replayOrTouch.test(cue.body)) context = cue;
      if (context && confirmedSave.test(cue.body) && !uncertain.test(cue.body)) {
        confirmation = cue;
        break;
      }
    }
    if (!confirmation) continue;
    results.push({
      time: shot.chance.time, kind: 'chance', outcome: 'save', source: 'caption+scoreboard',
      confidence: 'moderate',
      reason: 'A shot hit the woodwork before the score changed. The following replay commentary identifies a save.',
      evidence: {
        caption: { start: shot.cue.start, end: shot.cue.end, text: shot.cue.body },
        trigger: shot.chance.trigger,
        scoreChangeTime: changeAt,
        replayContext: { start: context.start, end: context.end, text: context.body },
        saveConfirmation: { start: confirmation.start, end: confirmation.end, text: confirmation.body },
      },
    });
  }
  return results;
}

export function mergeReboundSaves(candidates, confirmed) {
  const explained = new Set(confirmed.map(save => save.evidence.saveConfirmation.start));
  const moments = candidates.filter(event => !(event.kind === 'chance' && event.outcome === 'save'
    && explained.has(event.evidence?.caption?.start)));
  for (const save of confirmed) {
    // Replace the ambiguous woodwork call; retain the goal and any separate chance.
    const original = moments.findIndex(event => event.kind === 'chance' && event.outcome === 'near-miss'
      && Math.abs(event.time - save.time) < 1);
    if (original >= 0) moments[original] = save;
    else moments.push(save);
  }
  return moments;
}
