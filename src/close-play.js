// Resolve separate actions in a short passage using the live call and its
// adjacent commentary. The times locate the action in the video for review.
const LIVE_SHOT = /\b(?:trying to (?:curl|shoot|score)|(?:shoots|fires|strikes|volleys|curls|heads|hits) (?:it|one|a|the|for goal)|(?:takes?|gets?) (?:the |a )?shot|(?:stabbed|poked|nudged|knocked|played) forward|(?:shot|header|effort|volley) (?:from|by|comes)|has a go)\b/gi;
const SINGLE_SAVE = /\b(?:(?:it's |it is |what )?(?:a |the )?(?:brilliant|great|good|terrific|fine|smart|wonderful|excellent|superb|big|sharp) save|(?:makes?|made|has to make) (?:a|the) save|saved by|parr(?:ies|ied)|keeps? (?:it|that) out)\b/i;
const FOLLOW_UP_SAVE = /\b(?:(?:has to make|makes?|made) another (?:one|save)|(?:and |then |there's )another save|(?:stops?|saves?|blocks?|parr(?:ies|ied)) (?:the |that )?(?:follow[- ]up|second (?:shot|effort|attempt)))\b/i;
const FOLLOW_UP_CONTEXT = /\b(?:deflect(?:s|ed|ion)|rebound|bounces? back|ball (?:comes?|came) back|(?:got|gets?) down|parr(?:ies|ied)|palms?|follows? up|fires? again|second (?:shot|effort|attempt|save))\b/i;
const DOUBLE_SAVE = /\b(?:(?:it(?:'s| is) |that(?:'s| is) |what )?(?:a |the )?(?:brilliant |great |good |terrific |fine |wonderful |superb |excellent )?double save)\b/i;
const ORDINAL = /\b(?:the )?second (?:one )?(?:from\b|save\b|stop\b|(?:was|is) (?:even|from|brilliant|better|crucial))\b/i;
const REPLAY_TALK = /\b(?:(?:on|in|from) (?:the|this|that) replay|(?:watch|see|look at) (?:it|that|this) again|another look at|looking back at|earlier (?:today|in the (?:game|match|half))|last (?:match|game|season)|after the final whistle|at full[- ]time)\b/i;
const RESTART = /\b(?:(?:kick[ -]?off|restart)(?:s|ed)?|(?:are|we're|it's) back (?:in play|under ?way)|(?:corner|goal kick|free kick|throw-in) (?:taken|played|delivered)|(?:flag is up|given offside))\b/i;
const PREVIEW_SAVE = /\b(?:due (?:for )?(?:a|one) save|(?:can|could|will|might|may|would) (?:he|she|they|the (?:goal)?keeper) (?:[\w'-]+ ){0,2}(?:save(?: it)?|(?:make|produce|pull off) (?:[\w'-]+ ){0,3}(?:save|one))|(?:will|might|may|would) (?:[\w'-]+ ){0,2}(?:make|need|produce) (?:[\w'-]+ ){0,3}save|(?:hasn't|has not|hadn't|had not) had (?:a |any )?shot to save|if (?:[\w'-]+ ){0,4}(?:saves? (?:it|that|the (?:shot|penalty))|makes? (?:a|the) save))\b/i;
const DOUBT = /\b(?:perhaps|maybe|not sure|might have|may have|could have|did (?:he|she|they|the (?:goal)?keeper) (?:stop|touch|save|get))\b/i;

const FAILED_FINISH = /\b(?:can't|cannot|couldn't|could not|unable to|fails? to) (?:quite )?(?:turn|steer|divert|poke|bundle|flick|guide|tap|force) (?:it|that|the ball)(?! (?:round|around|back|over|clear|forward|upfield|to safety|out of danger)\b)\b/i;
const ATTACKING_RUN = /\b(?:still going|wriggl(?:es|ing)|dribbl(?:e|es|ing)|gets? (?:to|past|beyond)|(?:burst|break)(?:s|ing)? through|cut(?:s|ting)? (?:it )?back|pull(?:s|ing)? it back|cross(?:es|ing)?)\b/i;
const NEAR_POST = /\b(?:near|front) post\b/i;
const DELIVERY = /\b(?:cross(?:es|ed|ing)?|cut[ -]?back|pull(?:s|ed|ing)? (?:it|the ball) back|squar(?:es|ed|ing) it)\b/i;
const NEAR_POST_CONTEXT = /\b(?:(?:get(?:s|ting)?|arriv(?:es|ing)|run(?:s|ning)?|dart(?:s|ing)?) (?:in |up )?(?:to|at|across) (?:the |that )?(?:near|front) post|(?:near|front) post (?:run|finish|chance|effort|attempt)|(?:nearly|almost) (?:gets?|got|reaches?|makes?|turns?|touches?))\b/i;
const ATTACKS_DEFENDER = /\b(?:trying|tries) to take on\b/gi;

function caption(cue) {
  return { start: cue.start, end: cue.end, text: cue.body };
}

function takeFollowing(cues, index, seconds, maxGap = 3.5) {
  const run = [cues[index]];
  for (const cue of cues.slice(index + 1, index + 7)) {
    if (cue.start > cues[index].end + seconds || cue.start - run.at(-1).end > maxGap) break;
    run.push(cue);
  }
  return run;
}

function captionSpan(cues) {
  let text = '';
  const parts = cues.map(cue => {
    const start = text.length;
    text += cue.body.replace(/[‘’]/g, "'") + ' ';
    return { start, end: text.length, cue };
  });
  return {
    text,
    cueAt: offset => parts.find(part => offset < part.end)?.cue ?? parts.at(-1).cue,
    timeAt(offset) {
      const { start, end, cue } = parts.find(part => offset < part.end) ?? parts.at(-1);
      const fraction = Math.min(1, (offset - start) / Math.max(1, end - start - 1));
      return Number((cue.start + fraction * (cue.end - cue.start)).toFixed(3));
    },
    between: (from, to) => parts.filter(part => part.end > from && part.start < to).map(part => caption(part.cue)),
  };
}

function inReplay(time, replays) {
  return replays.some(({ startedAt, endedAt }) => time >= startedAt && time < endedAt);
}

function hasRecentReplayTalk(cues, index) {
  for (let at = index - 1; at >= 0 && cues[at].end >= cues[index].start - 7; at--) {
    const text = cues[at].body;
    if (RESTART.test(text)) return false;
    if (REPLAY_TALK.test(text)) return true;
  }
  return false;
}

function keeperSequence(cues, index, replays) {
  const live = cues[index];
  if (!SINGLE_SAVE.test(live.body) || hasRecentReplayTalk(cues, index)) return;
  const previous = cues[index - 1];
  const lead = previous && live.start - previous.end <= 2.5 && live.start - previous.start <= 10 ? [previous] : [];
  const span = captionSpan([...lead, ...takeFollowing(cues, index, 12)]);
  const leadSize = lead.length ? previous.body.length + 1 : 0;
  const first = SINGLE_SAVE.exec(span.text.slice(leadSize));
  const firstAt = leadSize + first.index;
  const afterFirst = firstAt + first[0].length;
  const setup = span.text.slice(0, firstAt);
  const shot = Array.from(setup.matchAll(LIVE_SHOT)).at(-1) ?? Array.from(setup.matchAll(ATTACKS_DEFENDER)).at(-1);
  if (!shot || REPLAY_TALK.test(setup) || RESTART.test(setup.slice(shot.index))
    || PREVIEW_SAVE.test(setup) || DOUBT.test(setup.slice(shot.index))) return;

  const next = span.text.slice(afterFirst);
  const followUp = FOLLOW_UP_SAVE.exec(next);
  const double = DOUBLE_SAVE.exec(next);
  // An aggregate call needs separate wording identifying the second stop.
  const ordinal = double && ORDINAL.exec(next.slice(double.index + double[0].length));
  const identifiesFollowUp = followUp && (!/\bone$/i.test(followUp[0]) || FOLLOW_UP_CONTEXT.test(next.slice(0, followUp.index + 130)));
  const second = identifiesFollowUp && (!ordinal || followUp.index < double.index) ? followUp : (ordinal && double);
  if (!second) return;
  const secondAt = afterFirst + second.index;
  const secondEnd = secondAt + second[0].length;
  const throughSecond = span.text.slice(firstAt, secondEnd);
  if (RESTART.test(throughSecond) || REPLAY_TALK.test(throughSecond)
    || PREVIEW_SAVE.test(throughSecond) || DOUBT.test(throughSecond)) return;

  const firstTime = span.timeAt(shot.index + shot[0].length / 2);
  const firstSaveCall = span.timeAt(firstAt);
  const secondTime = span.timeAt(secondAt);
  if (firstSaveCall - firstTime > 7 || secondTime - firstSaveCall > 6
    || secondTime - firstTime < 0.4 || secondTime - firstTime > 10
    || [firstTime, firstSaveCall, secondTime].some(time => inReplay(time, replays))) return;

  const ordinalAt = second === double ? secondEnd + ordinal.index : null;
  if (ordinalAt !== null) {
    const ordinalContext = span.text.slice(secondEnd, ordinalAt + ordinal[0].length);
    if (span.timeAt(ordinalAt) - secondTime > 8 || RESTART.test(ordinalContext)
      || REPLAY_TALK.test(ordinalContext) || PREVIEW_SAVE.test(ordinalContext) || DOUBT.test(ordinalContext)) return;
  }
  const supportEnd = ordinalAt === null ? secondEnd : ordinalAt + ordinal[0].length;
  const sequenceId = `save-${firstTime}`;
  const supportingCaptions = span.between(shot.index, supportEnd);
  return [
    { time: firstTime, callAt: firstAt, from: shot.index, to: afterFirst, trigger: first[0],
      reason: 'The live commentary describes an attacking ball and the first goalkeeper stop.' },
    { time: secondTime, callAt: secondAt, from: secondAt, to: supportEnd, trigger: second[0],
      reason: second === double
        ? 'Immediately after the first stop, the live commentary calls a double save and separately describes the second stop.'
        : 'After the first save, the live commentary calls another goalkeeper stop in the same passage.' },
  ].map(({ time, callAt, from, to, trigger, reason }, index) => ({
    time, outcome: 'save', trigger, reason,
    caption: caption(span.cueAt(callAt)), supportingCaptions,
    keeperSequence: {
      id: sequenceId, ordinal: index + 1,
      captions: span.between(from, to), actionWindow: [time, span.timeAt(index === 0 ? firstAt : secondEnd)],
    },
  }));
}

function nearPostFinish(cues, index, replays) {
  const live = cues[index];
  const failed = FAILED_FINISH.exec(live.body);
  if (!failed || hasRecentReplayTalk(cues, index)) return;
  const lead = live.body.slice(0, failed.index);
  if (!ATTACKING_RUN.test(lead) || REPLAY_TALK.test(lead) || DOUBT.test(lead)) return;

  const span = captionSpan(takeFollowing(cues, index, 22, 5));
  const time = span.timeAt(failed.index);
  if (inReplay(time, replays)) return;
  const nearPost = NEAR_POST.exec(span.text);
  const delivery = DELIVERY.exec(span.text);
  if (!nearPost || !delivery || Math.abs(span.timeAt(delivery.index) - span.timeAt(nearPost.index)) > 9
    || RESTART.test(span.text.slice(failed.index, Math.max(nearPost.index, delivery.index)))
    || !NEAR_POST_CONTEXT.test(span.text.slice(failed.index))) return;

  const explanation = span.between(Math.min(nearPost.index, delivery.index),
    Math.max(nearPost.index + nearPost[0].length, delivery.index + delivery[0].length));
  const replay = replays.find(({ startedAt, endedAt }) => time < startedAt && startedAt - time <= 14
    && explanation.some(cue => cue.end >= startedAt && cue.start < endedAt));
  return {
    time, outcome: 'near-miss', trigger: failed[0], caption: caption(live),
    reason: 'The live commentary describes a failed finish. The follow-up explains the near-post delivery and the attempt to reach it.',
    supportingCaptions: [caption(live), ...explanation],
    nearPostFinish: { explanation }, replay,
  };
}

function candidateFrom(signal, original) {
  const { time, outcome, caption, trigger, reason, keeperSequence, nearPostFinish, replay } = signal;
  const audio = original?.evidence?.audio;
  const knownReplay = replay ?? original?.evidence?.replay;
  return {
    time, kind: 'chance', outcome, score: Math.max(12, original?.score ?? 0),
    source: `${audio ? 'audio+' : ''}caption${knownReplay ? '+replay' : ''}`,
    confidence: audio || knownReplay ? 'stronger' : 'moderate', reason,
    evidence: {
      caption, trigger, timing: 'Estimated from live commentary',
      ...(keeperSequence && { keeperSequence }), ...(nearPostFinish && { nearPostFinish }),
      ...(audio && { audio }), ...(knownReplay && { replay: knownReplay }),
    },
  };
}

function speculative(event, spoken) {
  if (!spoken || !['attempt', 'save'].includes(event.outcome)) return;
  const text = spoken.text.replace(/[‘’]/g, "'");
  const forecast = PREVIEW_SAVE.exec(text);
  if (!forecast || SINGLE_SAVE.test(text.slice(forecast.index + forecast[0].length))) return;
  return { caption: spoken, trigger: forecast[0], reason: 'The commentator discusses a possible save before an outcome is called.' };
}

export function mergeClosePlayCandidates(events, cues, replays = []) {
  const replaySpans = [...replays, ...events].map(event => event.evidence?.replay).filter(Boolean);
  const signals = [];
  for (const [index, cue] of cues.entries()) {
    if (inReplay(cue.start, replaySpans)) continue;
    signals.push(...(keeperSequence(cues, index, replaySpans) ?? []));
    const nearMiss = nearPostFinish(cues, index, replaySpans);
    if (nearMiss) signals.push(nearMiss);
  }

  const supporting = new Map();
  const others = [];
  for (const event of events) {
    const { caption: spoken, keeper, saveConfirmation } = event.evidence ?? {};
    if (event.kind === 'chance' && !keeper && !saveConfirmation) {
      const samePassage = signals.filter(item => (item.outcome === event.outcome
        || (item.nearPostFinish && event.outcome === 'attempt'))
        && (item.supportingCaptions.some(cue => cue.start === spoken?.start)
          || (item.replay && item.replay.startedAt === event.evidence?.replay?.startedAt)));
      if (samePassage.length) {
        const matches = item => Number(item.caption.start === spoken?.start) + Number(item.trigger === event.evidence?.trigger);
        const closest = samePassage.sort((a, b) => matches(b) - matches(a)
          || Math.abs(a.time - event.time) - Math.abs(b.time - event.time))[0];
        const previous = supporting.get(closest);
        if (!previous || (previous.score ?? 0) < (event.score ?? 0)) supporting.set(closest, event);
        continue;
      }
      const speculation = speculative(event, spoken);
      if (speculation) {
        others.push({ ...event, evidence: { ...event.evidence, speculative: speculation } });
        continue;
      }
    }
    others.push(event);
  }
  return [...others, ...signals.map(signal => candidateFrom(signal, supporting.get(signal)))].sort((a, b) => a.time - b.time);
}
