// Build sustained spells from samples of the calibrated score graphic. A single
// misread or a brief disappearance is insufficient to mark commentary as studio talk.
export function annotateGraphicPresence(events, samples) {
  const spans = [];
  let span;
  for (const sample of samples) {
    if (!sample.visible) continue;
    if (!span || sample.time - span.end > 24) {
      span = { start: sample.time, end: sample.time, count: 0 };
      spans.push(span);
    }
    span.count++;
    span.end = sample.time;
  }
  const stable = spans.filter(s => s.count >= 4 && s.end - s.start >= 18);
  // Apply this signal only when the graphic worked across sustained play.
  if (!stable.some(s => s.end - s.start >= 120)) return events;
  return events.map(event => {
    if (event.kind !== 'chance' && event.kind !== 'possible-goal') return event;
    const close = stable.some(s => event.time >= s.start - 60 && event.time <= s.end + 60);
    return { ...event, evidence: { ...event.evidence, scoreGraphicNearby: close } };
  });
}

// A goal changes the score. A goal called in the commentary is talk about a goal, and stays in the list as a
// possible goal, when the samples of the tracked score graphic show one of two things: the call comes before
// the scoreboard first appeared, or the scoreboard was on screen without a break from half a minute before
// the call to a minute and a half after and the score did not change. Where the samples cannot say, as when
// the graphic is off screen or the tracker has lost it, the call stands.
export function markUnchangedScore(events, samples = []) {
  const seen = samples.filter(sample => sample.visible).map(sample => sample.time).sort((a, b) => a - b);
  if (seen.length < 8) return events;
  const changes = events.filter(event => event.kind === 'score-change')
    .map(event => event.evidence?.firstChangedAt ?? event.time);
  const steady = (from, to) => {
    const inside = seen.filter(time => time >= from - 30 && time <= to + 30);
    if (!inside.length || inside[0] > from || inside.at(-1) < to) return false;
    return inside.every((time, i) => !i || time - inside[i - 1] <= 30);
  };
  return events.map(event => {
    if (event.kind !== 'possible-goal') return event;
    const at = event.time;
    if (changes.some(change => change >= at - 30 && change <= at + 90)) return event;
    if (at < seen[0] || steady(at - 30, at + 90)) {
      return { ...event, evidence: { ...event.evidence, scoreUnchanged: true } };
    }
    return event;
  });
}
