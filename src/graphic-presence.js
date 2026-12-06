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
