import { clipWindow } from './clips.js';

const GOAL_REVIEW = /\b(?:goal stands|goal (?:has been |was )?(?:checked|confirmed)|(?:wait|waiting|check|checking) for (?:a |the )?(?:var|decision))\b/i;
const GOAL_TALK = /\b(?:miss(?:es|ed)? (?:the |a |an )?(?:chance|opportunity)|try (?:and|to) (?:get|find|score)|(?:want|need|hope|looking) to (?:get|find|score)|the (?:day|time|moment) that .{1,24} scor(?:es|ed)|(?:scored|conceded) \d+ .{0,24}(?:scored|conceded) \d+)\b/i;
const RETROSPECTIVE = /\b(?:earlier (?:today|this (?:match|game)|in the (?:match|game|half))|last (?:season|match|game|week|night)|looking back at|as we saw(?: earlier)?|what (?:a|an) (?:chance|opportunity) (?:that|it) was|(?:have|has|'ve|'s) (?:also )?hit the (?:post|bar) (?:as well|earlier)|as well .{0,24}(?:have|has|'ve|'s) hit the (?:post|bar)|based on what (?:we|they)(?:'ve| have) seen|should have scored that as well)\b/i;
const CLEAR_CHANCE = /\b(?:(?:what a|big|great|huge|clear|golden|glorious) (?:chance|opportunity)|how .+ (?:didn't|did not) score|somehow stays out|should (?:really )?have (?:buried|finished))\b/i;
const DIRECT_GOAL = /\b(?:scores|goal for|what a goal|it's in|(?:the|an? own) goal|(?:takes?|has|have) the lead|back of the net)\b/i;
const ATTACK = /\b(?:cross(?:es|ed)?|flicks?|slips?|plays?|threads?|slides?|squares?|cuts?|pulls?|through ball|here'?s|here is)\b/i;
const UNCERTAIN_OUTCOME = /\b(?:maybe|perhaps|possibly|(?:not|aren't|isn't) sure|i think|looks? like|(?:might|may|could) have|did (?:he|she|they) (?:get|save|stop|tip|touch)|did (?:it|that) (?:hit|strike|clip|take))\b/i;

function signalWeight(event) {
  if (event.kind === 'manual' || event.source === 'manual') return 30;
  if (event.kind === 'score-change') return 26;
  if (event.evidence?.retrospective || event.evidence?.speculative || (event.kind !== 'chance' && event.kind !== 'possible-goal')) return 0;

  const { caption, trigger, keeper, replay, previousCue, audio } = event.evidence ?? {};
  if (event.evidence?.keeperSequence || event.evidence?.nearPostFinish) return 21;
  if (event.kind === 'chance' && event.outcome === 'save' && keeper) return 21;
  const text = caption?.text?.replace(/[‘’]/g, "'") ?? '';
  const retrospective = RETROSPECTIVE.exec(text);
  // Allow a live phrase begun in the previous cue to finish before the subsequent analysis.
  const crossesCue = trigger && previousCue && !text.toLowerCase().includes(trigger.toLowerCase());
  if (retrospective && !crossesCue) return 0;
  if (event.kind === 'possible-goal') {
    if (GOAL_REVIEW.test(text) || GOAL_TALK.test(text)) return 0;
    if (event.evidence?.finishCall) return audio ? 24 : 22;
    return DIRECT_GOAL.test(text) ? (audio ? 17 : 12) : 0;
  }

  if (event.outcome === 'save' || event.outcome === 'near-miss') {
    if (!trigger) return 0;
    return 12 + (replay ? 3 : 0) + (audio ? 2 : 0);
  }
  if (event.outcome === 'attempt') {
    if (CLEAR_CHANCE.test(trigger ?? '')) return 9 + (replay ? 3 : 0) + (audio ? 1 : 0);
    // A repeated player call after an attacking delivery needs a contemporaneous rise in audio.
    if (audio && ATTACK.test(previousCue ?? '') && /^[\p{L}'-]+$/u.test(trigger ?? '')) return 8;
  }
  return 0;
}

function eventWeight(event) {
  const weight = signalWeight(event);
  // Graphics disappear during replays and close-ups. Missing graphic evidence
  // lowers review priority but leaves a football call available in the queue.
  if (event.evidence?.scoreGraphicNearby === false && event.kind !== 'manual' && event.kind !== 'score-change') {
    return weight * 0.45;
  }
  // A goal call the tracked score did not bear out is reviewed after the supported moments.
  if (event.evidence?.scoreUnchanged) return weight * 0.45;
  return weight;
}

function compareEvents(first, second) {
  return first.event.time - second.event.time
    || second.weight - first.weight
    || (first.event.kind ?? '').localeCompare(second.event.kind ?? '')
    || (first.event.outcome ?? '').localeCompare(second.event.outcome ?? '')
    || (first.event.reason ?? '').localeCompare(second.event.reason ?? '');
}

function compareEvidence(first, second) {
  return second.weight - first.weight || compareEvents(first, second);
}

function rankGroup(group) {
  const signals = [];
  for (const entry of [...group].sort(compareEvidence)) {
    const { event } = entry;
    if (signals.some(({ event: other }) => (
      Math.abs(other.time - event.time) < 5
      || (event.evidence?.replay && event.evidence.replay.startedAt === other.evidence?.replay?.startedAt)
      || (event.evidence?.audio && event.evidence.audio.peakTime === other.evidence?.audio?.peakTime)
    ))) continue;
    signals.push(entry);
  }
  const [primary, ...others] = signals;
  return {
    primary: primary.event,
    score: primary.weight + others.reduce((total, entry, index) => total + entry.weight / (4 * (index + 1)), 0),
  };
}

function classifyEvent(event, weight, clip) {
  if (!weight) return null;
  const { evidence, kind, outcome } = event;
  const caption = evidence?.caption;
  let type;
  let status = 'supported';
  let time = event.time;
  let source = event.source ?? (evidence?.keeper ? 'video' : 'caption');
  let reason = event.reason;
  if (kind === 'score-change') {
    type = 'goal';
    const call = evidence?.corroboration;
    const estimate = evidence?.estimatedActionAt;
    const hasEstimate = Number.isFinite(estimate);
    if (call?.kind === 'possible-goal' && eventWeight(call) && call.time >= clip.start && call.time < clip.end
      && (!hasEstimate || Math.abs(call.time - estimate) <= 6)) {
      time = call.time;
      source = `scoreboard+${call.source ?? 'caption'}`;
      reason = 'A live goal call accompanies a sustained change in the score graphic.';
    } else {
      source = 'scoreboard';
      reason = hasEstimate
        ? 'The score graphic changed and stayed changed. The goal time is estimated separately from the first changed reading.'
        : 'The selected score graphic changed and stayed changed. The time is the first changed reading.';
    }
  } else if (kind === 'possible-goal') {
    type = 'goal';
  } else if (kind === 'chance' && (outcome === 'save' || outcome === 'near-miss')) {
    type = outcome;
  } else {
    return null;
  }

  if (!evidence?.keeper && !evidence?.saveConfirmation && UNCERTAIN_OUTCOME.test(caption?.text ?? '')) {
    status = 'uncertain';
    reason = 'The commentary suggests this outcome but expresses doubt.';
  }
  if (kind === 'possible-goal' && evidence?.scoreUnchanged) {
    status = 'uncertain';
    reason = 'The commentary may call a goal, but the tracked score did not change.';
  }
  const sequence = evidence?.keeperSequence;
  return {
    type, status, time, eventTime: event.time, source,
    ...(type === 'save' && sequence && { contact: { sequenceId: sequence.id, ordinal: sequence.ordinal } }),
    reason: reason ?? 'The recogniser detected evidence of this outcome.',
  };
}

function sameShot(first, second) {
  if (first.prediction.type === 'goal' || second.prediction.type === 'goal') return false;
  const firstContact = first.prediction.contact;
  const secondContact = second.prediction.contact;
  if (firstContact && firstContact.sequenceId === secondContact?.sequenceId) return firstContact.ordinal === secondContact.ordinal;
  const a = first.event.evidence;
  const b = second.event.evidence;
  const near = Math.abs(first.event.time - second.event.time) < 2;
  const sameCue = a?.caption && a.caption.start === b?.caption?.start;
  const sameReplay = a?.replay && a.replay.startedAt === b?.replay?.startedAt;
  return near && (sameCue || sameReplay);
}

function clipTypes(group, clip, primary) {
  const predictions = [...group].sort(compareEvidence).flatMap(entry => {
    const prediction = classifyEvent(entry.event, entry.weight, clip);
    return prediction ? [{ ...entry, prediction }] : [];
  });
  const supported = [];
  for (const entry of predictions) {
    if (entry.prediction.status === 'supported' && !supported.some(other => sameShot(other, entry))) supported.push(entry);
  }

  const first = supported[0]?.prediction ?? predictions[0]?.prediction ?? (primary?.outcome === 'attempt' ? {
    type: 'near-miss',
    status: 'uncertain',
    time: primary.time,
    eventTime: primary.time,
    source: primary.source ?? 'caption',
    reason: 'The recogniser found an attacking passage without identifying the outcome.',
  } : null);

  const types = new Set();
  const secondary = supported.slice(1).sort((a, b) => a.prediction.time - b.prediction.time).flatMap(({ prediction }) => {
    const alreadyListed = prediction.type === first?.type || types.has(prediction.type);
    if (alreadyListed && !prediction.contact) return [];
    if (prediction.type !== first?.type) types.add(prediction.type);
    return [prediction];
  });
  return {
    primaryType: first?.type ?? null,
    primaryTypeStatus: first?.status ?? null,
    secondaryTypes: [...types],
    typeEvidence: first ? [first, ...secondary] : [],
  };
}

export function classifySuggestion(event, clip) {
  return clipTypes([{ event, weight: eventWeight(event) }], clip);
}

export function buildShortlist(events, duration) {
  if (!Number.isFinite(duration) || duration <= 0) return [];
  const length = clipWindow(0, duration).end;
  const maxStart = duration - length;
  const candidates = [];
  for (const event of events) {
    if (!Number.isFinite(event.time) || event.time < 0 || event.time > duration) continue;
    const weight = eventWeight(event);
    if (!weight) continue;
    // Scoreboards can update well after the finish. Preserve more build-up for those clips.
    const before = event.kind === 'score-change' ? 18 : 6;
    const after = event.kind === 'score-change' ? 3 : 4;
    candidates.push({
      event,
      weight,
      earliest: Math.max(0, Math.min(duration, event.time + after) - length),
      latest: Math.min(maxStart, Math.max(0, event.time - before)),
    });
  }
  candidates.sort((first, second) => first.latest - second.latest || compareEvents(first, second));

  const clips = [];
  const assigned = new Set();
  for (const entry of candidates) {
    if (assigned.has(entry)) continue;
    // Using the earliest deadline covers the maximum compatible interval set. Each member
    // receives its reserved time before and after the action inside the exported window.
    const group = candidates.filter((item) => !assigned.has(item) && item.earliest <= entry.latest)
      .sort(compareEvents);
    group.forEach((item) => assigned.add(item));
    const start = Math.max(...group.map((item) => item.earliest), Math.min(entry.latest, group[0].event.time - 18));
    const { primary, score } = rankGroup(group);
    const lead = primary.time - start;
    const clip = clipWindow(primary.time, duration, { lead });
    clips.push({
      id: `clip-${group[0].event.time}`,
      time: primary.time,
      lead,
      clip,
      kind: primary.kind,
      outcome: primary.outcome,
      reason: primary.reason,
      events: group.map((item) => item.event),
      rankScore: score,
      ...clipTypes(group, clip, primary),
    });
  }
  function specificOutcome(clip) {
    return Number(clip.events.some(event => event.kind === 'score-change'
      || event.outcome === 'save' || event.outcome === 'near-miss'));
  }
  // Prefer a concrete outcome to a generic attack when their evidence scores tie.
  return clips.sort((a, b) => b.rankScore - a.rankScore || specificOutcome(b) - specificOutcome(a)
    || a.clip.start - b.clip.start);

}
