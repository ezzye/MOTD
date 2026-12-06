import { clipWindow } from './clips.js';

const GOAL_REVIEW = /\b(?:goal stands|goal (?:has been |was )?(?:checked|confirmed)|(?:wait|waiting|check|checking) for (?:a |the )?(?:var|decision))\b/i;
const GOAL_TALK = /\b(?:miss(?:es|ed)? (?:the |a |an )?(?:chance|opportunity)|try (?:and|to) (?:get|find|score)|(?:want|need|hope|looking) to (?:get|find|score)|the (?:day|time|moment) that .{1,24} scor(?:es|ed)|(?:scored|conceded) \d+ .{0,24}(?:scored|conceded) \d+)\b/i;
const RETROSPECTIVE = /\b(?:earlier (?:today|this (?:match|game)|in the (?:match|game|half))|last (?:season|match|game|week|night)|looking back at|as we saw(?: earlier)?|what (?:a|an) (?:chance|opportunity) (?:that|it) was|(?:have|has|'ve|'s) (?:also )?hit the (?:post|bar) (?:as well|earlier)|as well .{0,24}(?:have|has|'ve|'s) hit the (?:post|bar)|based on what (?:we|they)(?:'ve| have) seen|should have scored that as well)\b/i;
const CLEAR_CHANCE = /\b(?:(?:what a|big|great|huge|clear|golden|glorious) (?:chance|opportunity)|how .+ (?:didn't|did not) score|somehow stays out|should (?:really )?have (?:buried|finished))\b/i;
const DIRECT_GOAL = /\b(?:scores|goal for|what a goal|it's in|(?:the|an? own) goal|(?:takes?|has|have) the lead|back of the net)\b/i;
const ATTACK = /\b(?:cross(?:es|ed)?|flicks?|slips?|plays?|threads?|slides?|squares?|cuts?|pulls?|through ball|here'?s|here is)\b/i;

function eventWeight(event) {
  if (event.kind === 'manual' || event.source === 'manual') return 30;
  if (event.kind === 'score-change') return 26;
  if (event.evidence?.retrospective || (event.kind !== 'chance' && event.kind !== 'possible-goal')) return 0;

  const { caption, trigger, keeper, replay, previousCue, audio } = event.evidence ?? {};
  if (event.kind === 'chance' && event.outcome === 'save' && keeper) return 21;
  const text = caption?.text?.replace(/[‘’]/g, "'") ?? '';
  const retrospective = RETROSPECTIVE.exec(text);
  // Allow a live phrase begun in the previous cue to finish before the subsequent analysis.
  const crossesCue = trigger && previousCue && !text.toLowerCase().includes(trigger.toLowerCase());
  if (retrospective && !crossesCue) return 0;
  if (event.kind === 'possible-goal') {
    if (GOAL_REVIEW.test(text) || GOAL_TALK.test(text)) return 0;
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

function compareEvents(first, second) {
  return first.event.time - second.event.time
    || second.weight - first.weight
    || (first.event.kind ?? '').localeCompare(second.event.kind ?? '')
    || (first.event.outcome ?? '').localeCompare(second.event.outcome ?? '')
    || (first.event.reason ?? '').localeCompare(second.event.reason ?? '');
}

function rankGroup(group) {
  const signals = [];
  for (const entry of [...group].sort((a, b) => b.weight - a.weight || compareEvents(a, b))) {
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
