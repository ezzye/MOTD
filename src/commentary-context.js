// A broadcaster can praise a save again while replaying a previous goal or waiting
// for a restart. Keep the raw call with its context so editors can inspect it.
const recap = /\b(?:on (?:the |that )?(?:big|stadium) screen|watch(?:ed|ing)? (?:the |that )?(?:goal|save) again|(?:look|looking) back (?:at|on)|(?:their|that|the) (?:first|second|third|fourth|earlier|opening|winning) goal\b|going to say it again)\b/i;
const pastAssessment = /\b(?:not only was (?:it|that)|that (?:was|had been)|it had been) (?:a|an) (?:[\w'-]+ ){0,3}save\b/i;
const barePraise = /^(?:(?:well|honestly|but|oh|and|yes|yeah|again)[ ,.!-]+)*(?:(?:what |that was |it's |it is )(?:a|an) (?:[\w'-]+ ){0,2}(?:save|goal)(?: (?:there|that is|that was))?)[!.?,\s]*$/i;
const freshPlay = /\b(?:(?:gets? (?:us|play) back|back under ?way)|kick[ -]?off|corner taken|(?:shoots|fires|heads|volleys|crosses|pulls it back|breaks (?:away|through)|bursts (?:away|through)))\b/i;

export function markRetrospectiveCalls(events, cues) {
  if (!cues.length) return events;
  return events.map(event => {
    const spoken = event.evidence?.caption;
    if (!spoken || event.evidence?.keeper || event.evidence?.saveConfirmation
      || event.evidence?.replay || !['chance', 'possible-goal'].includes(event.kind)) return event;
    let context;
    if (pastAssessment.test(spoken.text)) context = spoken;
    else if (barePraise.test(spoken.text)) {
      // Preserve a genuine new attack even if the analyst was discussing an earlier one.
      for (const cue of cues) {
        if (cue.start >= spoken.start) break;
        if (cue.end < spoken.start - 28) continue;
        if (freshPlay.test(cue.body)) context = undefined;
        if (recap.test(cue.body)) context = { start: cue.start, end: cue.end, text: cue.body };
      }
    }
    if (!context) return event;
    return { ...event, evidence: { ...event.evidence, retrospective: context } };
  });
}
