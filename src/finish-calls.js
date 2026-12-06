// English commentary can announce the result in the same breath as a finish,
// or name the scorer on a delivery and explain the new lead a few cues later.
const ordinal = /\bscores (?:a|the|their|his|her) (?:first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|opener|winner|equaliser|equalizer)\b/i;
const ahead = /\b(?:fir(?:e|es)|shoots?|heads?|nods?|volley(?:s)?|blast(?:s)?) (?:[\p{L}'-]+ ){1,4}(?:ahead|in front|into (?:a|the) lead)\b/iu;
const netAndScore = /\b(?:it's|it is) in[,.!]?\s+and (?:now )?(?:it's |it is |that makes it )?\d{1,2}\s*[-–]\s*\d{1,2}\b/i;
const penaltyRun = /\b(?:steps? up|from the (?:penalty )?spot|penalty (?:taker|kick)|takes? (?:the|this) penalty)\b/i;
const wrongWay = /\b(?:sends?|sent) (?:[\p{L}'-]+ ){1,5}(?:the )?wrong way\b/iu;
const result = /\b(?:back in (?:the game|it)|(?:it's|it is|makes? it) \d{1,2}\s*[-–]\s*\d{1,2}|(?:takes?|have|has) the lead|scores?|converts?)\b/i;
const delivery = /\b(?:deliver(?:s|ing)|whips? (?:it|one) in|sends? (?:it|one) (?:in|over)|cross(?:es| comes in))\b/i;
const meetsBall = /\b(?:is there(?=[!.])|gets? there first|meets? (?:it|the (?:ball|cross))|heads? (?:it|the (?:ball|cross)))\b/i;
const leadConfirmed = /\b(?:into a (?:one|two|three|four|five|\d+)[ -]goal lead|(?:lead|leads) by (?:one|two|three|four|five|\d+) goals?|with the goal (?:and|that)|(?:heads?|nods?) (?:it |the ball )?home)\b/i;
const preview = /\b(?:if|unless|could|would|might|hopes? to|looking to|needs? to|can (?:he|she|they))\b/i;
const previousMatch = /\b(?:last (?:season|week|match)|in (?:the|their) previous (?:game|match)|goal here before|if it stays|would have|was ruled out|had scored|having scored)\b/i;
const interrupt = /\b(?:offside|disallowed|flag is up|no goal|goal kick|free kick (?:given|awarded)|back under ?way)\b/i;

function point(cue, match) {
  // Captions supply cue intervals. Interpolate a word position rather than
  // treating the end of a long analytical sentence as the instant of the shot.
  return cue.start + (cue.end - cue.start) * match.index / Math.max(cue.body.length, 1);
}
function observation(cue, match, confirmation) {
  return {
    time: point(cue, match), trigger: match[0],
    confirmation: { start: confirmation.start, end: confirmation.end, text: confirmation.body.slice(0, 220) },
  };
}

export function confirmedFinish(cues, index) {
  const cue = cues[index];
  if (previousMatch.test(cue.body) || interrupt.test(cue.body)) return;
  for (const pattern of [ordinal, ahead, netAndScore]) {
    const match = pattern.exec(cue.body);
    if (match && !preview.test(cue.body.slice(0, match.index))) return observation(cue, match, cue);
  }
  const next = cues[index + 1];
  const continuation = next && next.start - cue.end >= -1 && next.start - cue.end <= 3 ? next : null;
  const text = cue.body + (continuation ? ' ' + continuation.body : '');
  const penalty = wrongWay.exec(text);
  if (penalty && penalty.index < cue.body.length && penaltyRun.test(text.slice(0, penalty.index))
      && result.test(text.slice(penalty.index + penalty[0].length)) && !preview.test(text.slice(0, penalty.index))
      && !interrupt.test(text)) {
    return observation(cue, penalty, continuation ?? cue);
  }
  const deliveryCall = delivery.exec(cue.body);
  if (!deliveryCall) return;
  const arrival = meetsBall.exec(cue.body);
  if (!arrival || preview.test(cue.body) || arrival.index < deliveryCall.index) return;
  // A call of "is there!" alone often ends in a block or a header wide.
  for (let i = index + 1; i < cues.length && cues[i].start <= cue.end + 18; i++) {
    const following = cues[i];
    if (interrupt.test(following.body) || previousMatch.test(following.body) || /\b(?:saved|wide|misses|cleared)\b/i.test(following.body)) break;
    if (leadConfirmed.test(following.body) && !preview.test(following.body)) return observation(cue, arrival, following);
  }
}
