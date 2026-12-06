import { confirmedFinish } from './finish-calls.js';
import { commentaryChance } from './chances.js';
import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';

const WINDOW_SECONDS = 0.5;
const MAX_CANDIDATES = 36;
const MAX_CROWD_CANDIDATES = 18;
const PRIORITY = { 'possible-goal': 3, chance: 2, crowd: 1 };
const TIMESTAMP = '(?:\\d{2,}:)?[0-5]\\d:[0-5]\\d[.,]\\d{3}';
const TIMING_LINE = new RegExp(`^(${TIMESTAMP})[ \\t]+-->[ \\t]+(${TIMESTAMP})(?:[ \\t]+.*)?$`);
const SCORE_NUMBER = '(?:\\d{1,2}|nil|nought|nothing|zero|one|two|three|four|five|six|seven|eight|nine|ten)';
const SCORELINE = `${SCORE_NUMBER}(?:\\s*[-–—]\\s*|\\s+)${SCORE_NUMBER}`;
const GOAL_CALLS = [
  /(?:^goal[!.]?$|\bgoal!|\b(?:goal for|goal stands|what a goal)\b)/i,
  /\b(?:it's|it is|that's|that is|there's|there is) (?:a|the|an own) goal\b/i,
  /\b(?:(?:he|she) scores|they score|(?:he|she|they)(?:'s|'ve| has| have) scored)\b/i,
  /\b(?:scores!|scores (?:for|the opener|the winner|again|to (?:put|make|draw))\b|it(?:'s| is) in(?:[!.]| the net\b|$))/i,
  /\b(?:opens? the scoring|(?:takes?|has|have) the lead|puts? .{1,30} (?:ahead|in front))\b/i,
  /\b(?:finds?|hits?) the back of the net\b|\bequali[sz]er(?:!|[.]?$)/i,
  /\bshot(?:\s*[,.;:–—]\s*|\s+and\s+)(?:it's a )?goal(?=[!.,;:]|\s+for\b|$)/i,
  /\b(?:knocks?|tucks?|slots?|turns?|pokes?|taps?|heads?) it in(?:[!.]?$|\s+the net\b|\s+(?:from\s+)?\d+\s*(?:yards?|yds?|met(?:er|re)s?)\b)/i,
  new RegExp(`\\b(?:(?:takes?|grabs?) an? ${SCORELINE} lead|makes? it ${SCORELINE}|(?:go|goes) ${SCORELINE} up)\\b`, 'i'),
];
const GOAL_KICK_OR_PREVIEW = /\b(?:goal kick|(?:can|could|may|might|should|would) (?:he |she |they )?(?:have )?scor(?:e|ed)|(?:looking|needs?|hopes?) to score|(?:look(?:ing)? for|needs?|search(?:es|ing)? for) (?:a|the|an) (?:goal|equali[sz]er)|if (?:he|she|they) scores?)\b/i;
const HISTORICAL_CALL = /\b(?:remember (?:when|how)|(?:last|previous) (?:match|game|season)|last (?:night|week|month|year)|yesterday|earlier (?:today|this (?:match|game)|in the (?:match|game)))\b/i;
// A goalkeeper's lineup role, career tally or prediction about a winner can
// contain the same words as a live goal call.
const NON_LIVE_GOAL = /\b(?:starts? in goal|in goal (?:today|tonight)|(?:his|her|their|the) \d+(?:st|nd|rd|th) goal for|(?:scored|got) (?:his|her|their) (?:first|second|third|debut) goal for|(?:might|could|would|may) (?:well )?be (?:the|a) winning goal|goal of the (?:week|month|season|night)|scored a goal here before)\b/i;
const TALLY_NUMBER = '(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[a-z]+teen|twenty)';
const CAREER_TALLY = new RegExp(
  `\\b(?:scor(?:es?|ed) ${TALLY_NUMBER} goals? (?:in|across|from) (?:the last )?${TALLY_NUMBER} (?:games?|matches|appearances?|starts?)|\\d+(?:st|nd|rd|th) goal for)\\b`, 'gi',
);
const HYPOTHETICAL_FINISH = /\b(?:(?:if|unless|suppose)(?: [\w'-]+){0,5} (?:takes?|grabs?|makes?|goes|scores?|knocks?|tucks?|slots?|turns?|pokes?|taps?|heads?|shot)|(?:didn't|did not|doesn't|does not|don't|do not|couldn't|could not|never) (?:actually )?(?:knock|tuck|slot|turn|poke|tap|head) it in)\b/i;
const DISALLOWED = /\b(?:no goal|(?:it|that)(?:'s| is) not a goal|not (?:going to be )?a goal|disallowed|(?:ruled|chalked|waved|rules|chalks|waves) (?:it |the goal )?(?:out|off)|(?:the flag|flag) (?:is|'s) up|given offside)\b/i;
const REPLAY = /\b(?:replay(?:s|ing|ed)?|see (?:that|it|the goal) again|(?:look|looking|watch) (?:back )?at (?:that|it|the goal) again|another look at|scored (?:earlier|in the first half|last week)|(?:earlier|opening|first|second) goal again)\b/i;

function seconds(timestamp) {
  return timestamp.replace(',', '.').split(':').reduce((value, part) => value * 60 + Number(part), 0);
}

function cleanCueText(value) {
  return value.replace(/<br\s*\/?\s*>/gi, ' ').replace(/<[^>]*>/g, '')
    .replace(/&(amp|apos|quot|nbsp|lt|gt);/g, (entity) => ({
      '&amp;': '&', '&apos;': "'", '&quot;': '"', '&nbsp;': ' ', '&lt;': '<', '&gt;': '>',
    })[entity])
    .replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
}

export function parseCaptions(text) {
  const cues = [];
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  for (const block of normalized.split(/\n[ \t]*\n/)) {
    const lines = block.split('\n');
    if (/^(?:NOTE(?:\s|$)|STYLE\s*$|REGION\s*$)/.test(lines[0])) continue;
    const timingIndex = lines.findIndex((line) => TIMING_LINE.test(line.trim()));
    if (timingIndex < 0) continue;
    const [, start, end] = TIMING_LINE.exec(lines[timingIndex].trim());
    const body = cleanCueText(lines.slice(timingIndex + 1).join(' '));
    if (seconds(end) > seconds(start) && body) cues.push({ start: seconds(start), end: seconds(end), body });
  }
  return cues.sort((first, second) => first.start - second.start || first.end - second.end);
}

export function captionCandidates(cues) {
  const candidates = [];
  // Blank the statistical phrase while retaining the offsets of any live call
  // in the same cue. "She scores! Her 20th goal for City" still has a finish.
  const goalCues = cues.map(cue => {
    const body = cue.body.replace(CAREER_TALLY, tally => ' '.repeat(tally.length));
    return body === cue.body ? cue : { ...cue, body };
  });
  let replayUntil = -1;
  for (const [index, cue] of cues.entries()) {
    if (REPLAY.test(cue.body)) replayUntil = cue.end + 5;
    if (cue.start <= replayUntil) continue;

    const liveText = goalCues[index].body;
    const finish = confirmedFinish(goalCues, index);
    const goalCall = (finish || GOAL_CALLS.some(pattern => pattern.test(liveText)))
      && !GOAL_KICK_OR_PREVIEW.test(cue.body) && !DISALLOWED.test(cue.body)
      && !HISTORICAL_CALL.test(cue.body) && !HYPOTHETICAL_FINISH.test(cue.body)
      && (finish || !NON_LIVE_GOAL.test(liveText));
    let cancelled = false;
    if (goalCall) {
      for (let later = index + 1; later < cues.length && cues[later].start <= cue.end + 6; later += 1) {
        if (DISALLOWED.test(cues[later].body) && !REPLAY.test(cues[later].body)) {
          cancelled = true;
          break;
        }
      }
    }

    const caption = { start: cue.start, end: cue.end, text: cue.body.slice(0, 180) };
    const candidate = { time: cue.start, source: 'caption', confidence: 'moderate', evidence: { caption } };
    if (goalCall && !cancelled) {
      candidates.push({ ...candidate, time: finish?.time ?? candidate.time, kind: 'possible-goal', score: finish ? 17 : 12,
        evidence: finish ? { caption, finishCall: finish } : { caption },
        reason: `Commentary may call a goal: “${caption.text}”` });
    }
    const typed = commentaryChance(cue, cues[index - 1]);
    if (typed || cancelled) {
      const outcome = typed?.outcome || 'attempt';
      const description = cancelled ? 'A possible goal is called back' : typed?.description ? typed.description :
        outcome === 'save' ? 'Possible save in commentary' :
        outcome === 'near-miss' ? 'Possible near miss in commentary' : 'Possible chance in commentary';
      candidates.push({ ...candidate, time: typed?.time ?? cue.start, kind: 'chance', outcome,
        score: cancelled ? 10 : outcome === 'attempt' ? 8 : 12,
        evidence: { caption, ...(typed ? { trigger: typed.trigger, ...(typed.previousCue ? { previousCue: typed.previousCue } : {}) } : {}) },
        reason: `${description}: “${caption.text}”` });
    }
  }
  return candidates;
}

function percentile(values, proportion) {
  const ordered = [...values].sort((first, second) => first - second);
  return ordered[Math.floor((ordered.length - 1) * proportion)];
}

export function audioCandidates(frames) {
  const audibleLevels = frames.map(({ db }) => db).filter((db) => db >= -65);
  if (!audibleLevels.length) return [];
  const fallback = percentile(audibleLevels, 0.35);
  const candidates = [];
  let active = [];

  function finishEvent() {
    if (!active.length) return;
    const start = active[0].time;
    const end = active.at(-1).time + WINDOW_SECONDS;
    const peak = active.reduce((highest, frame) => frame.rise > highest.rise ? frame : highest);
    const duration = active.length * WINDOW_SECONDS;
    const strong = active.filter(({ rise }) => rise >= 5).length;
    const sustained = duration >= 2 && strong >= 3 && peak.rise >= 6;
    const sharp = duration >= 1 && peak.rise >= 9 && end - start <= 2.5;
    if (sustained || sharp) {
      const peakRiseDb = Math.round(peak.rise * 10) / 10;
      const averageRise = active.reduce((sum, frame) => sum + frame.rise, 0) / active.length;
      const profile = sustained ? 'sustained' : 'sharp';
      candidates.push({
        time: peak.time,
        kind: 'crowd',
        reason: `${sustained ? 'Sustained' : 'Sharp'} rise in match audio, peaking ${peakRiseDb} dB above its recent level`,
        score: 12 * Math.log1p(peak.rise / 6) + 12 * Math.log1p(averageRise / 6) + 5 * Math.log1p(duration / 2),
        confidence: 'low',
        source: 'audio',
        evidence: { audio: { start, end, peakTime: peak.time, peakRiseDb, profile } },
      });
    }
    active = [];
  }

  for (const [index, frame] of frames.entries()) {
    const history = [];
    for (let previous = index - 1; previous >= 0 && frames[previous].time >= frame.time - 18; previous -= 1) {
      if (frames[previous].time <= frame.time - 2 && frames[previous].db >= -65) history.push(frames[previous].db);
    }
    const localBaseline = history.length >= 8 ? percentile(history, 0.35) : fallback;
    const rise = frame.db - Math.max(localBaseline, fallback - 10);
    if (active.length && frame.time - active.at(-1).time > 2 * WINDOW_SECONDS) finishEvent();
    if (frame.db >= -58 && rise >= 3.5) active.push({ ...frame, rise });
  }
  finishEvent();
  return candidates;
}

function compareCandidates(first, second) {
  return PRIORITY[second.kind] - PRIORITY[first.kind] || second.score - first.score || first.time - second.time;
}

export function rankCandidates(audio, commentary) {
  const usedAudio = new Set();
  const combined = commentary.map((candidate) => {
    const { start, end } = candidate.evidence.caption;
    const nearest = audio.filter(({ evidence }) => evidence.audio.end >= start - 6 && evidence.audio.start <= end + 3)
      .sort((first, second) => Math.abs(first.time - start) - Math.abs(second.time - start) || second.score - first.score)[0];
    if (!nearest) return candidate;
    usedAudio.add(nearest);
    return { ...candidate, source: 'audio+caption', confidence: 'stronger', score: candidate.score + 4,
      reason: `${candidate.reason} Nearby match audio also rose.`,
      evidence: { ...candidate.evidence, ...nearest.evidence } };
  });
  const ranked = [];

  function add(candidate) {
    const separation = candidate.kind === 'crowd' ? 5 : candidate.kind === 'chance' ? 7 : 3;
    if (ranked.length >= MAX_CANDIDATES
      || ranked.some((other) => other.kind === candidate.kind && other.outcome === candidate.outcome && Math.abs(other.time - candidate.time) < separation)) return false;
    ranked.push(candidate);
    return true;
  }

  for (const candidate of combined.sort(compareCandidates)) add(candidate);

  const crowd = audio.filter((candidate) => !usedAudio.has(candidate)).sort(compareCandidates);
  const crowdSlots = Math.min(MAX_CROWD_CANDIDATES, MAX_CANDIDATES - ranked.length);
  const periods = Math.ceil(crowdSlots / 2);
  const latest = crowd.reduce((time, candidate) => Math.max(time, candidate.time), 1);
  const representedPeriods = new Set();
  let crowdCount = 0;
  for (const candidate of crowd) {
    if (crowdCount >= periods) break;
    const period = Math.min(periods - 1, Math.floor(candidate.time / latest * periods));
    if (representedPeriods.has(period) || !add(candidate)) continue;
    representedPeriods.add(period);
    crowdCount += 1;
  }
  for (const candidate of crowd) {
    if (crowdCount >= crowdSlots) break;
    if (add(candidate)) crowdCount += 1;
  }
  return ranked.sort((first, second) => first.time - second.time || compareCandidates(first, second));
}

async function scanAudio(file, signal, onProgress, durationHint) {
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const stop = () => input.dispose();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    signal?.throwIfAborted();
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error('This recording has no audio track. You can scan it with local SRT or VTT captions.');
    if (!(await track.canDecode())) throw new Error('This browser cannot decode the recording’s audio. Try a compatible recording or add local SRT or VTT captions.');
    const duration = Number.isFinite(durationHint) && durationHint > 0
      ? durationHint : await track.getDurationFromMetadata();
    const sink = new AudioSampleSink(track);
    const levels = [];
    let scratch = new Float32Array(0);
    let current = { index: -1, energy: 0, count: 0 };
    let lastUpdate = performance.now();

    function finishWindow() {
      if (current.count) {
        const db = 10 * Math.log10(Math.max(1e-9, current.energy / current.count));
        levels.push({ time: current.index * WINDOW_SECONDS, db });
      }
    }

    for await (const sample of sink.samples(0)) {
      const end = sample.timestamp + sample.duration;
      try {
        signal?.throwIfAborted();
        const { numberOfChannels, numberOfFrames, sampleRate, timestamp } = sample;
        if (scratch.length < numberOfChannels * numberOfFrames) {
          scratch = new Float32Array(numberOfChannels * numberOfFrames);
        }
        for (let channel = 0; channel < numberOfChannels; channel += 1) {
          const offset = channel * numberOfFrames;
          sample.copyTo(scratch.subarray(offset, offset + numberOfFrames), { planeIndex: channel, format: 'f32-planar' });
        }
        let from = Math.max(0, Math.ceil(-timestamp * sampleRate));
        while (from < numberOfFrames) {
          const windowIndex = Math.floor((timestamp + from / sampleRate) / WINDOW_SECONDS + 1e-8);
          const nextBoundary = ((windowIndex + 1) * WINDOW_SECONDS - timestamp) * sampleRate;
          const to = Math.min(numberOfFrames, Math.max(from + 1, Math.ceil(nextBoundary - 1e-6)));
          if (windowIndex < current.index) {
            from = to;
            continue;
          }
          if (current.index !== windowIndex) {
            finishWindow();
            current = { index: windowIndex, energy: 0, count: 0 };
          }
          for (let channel = 0; channel < numberOfChannels; channel += 1) {
            const offset = channel * numberOfFrames;
            for (let index = offset + from; index < offset + to; index += 1) {
              const value = scratch[index];
              current.energy += value * value;
            }
          }
          current.count += (to - from) * numberOfChannels;
          from = to;
        }
      } finally {
        sample.close();
      }
      if (performance.now() - lastUpdate >= 75) {
        if (duration > 0) onProgress?.(Math.min(0.99, end / duration));
        await new Promise((resolve) => setTimeout(resolve, 0));
        lastUpdate = performance.now();
      }
    }
    finishWindow();
    signal?.throwIfAborted();
    return levels;
  } finally {
    signal?.removeEventListener('abort', stop);
    input.dispose();
  }
}

export async function analyzeMatch(file, { captionText = '', signal, onProgress, duration } = {}) {
  signal?.throwIfAborted();
  onProgress?.(0);
  const cues = parseCaptions(captionText);
  if (captionText.trim() && !cues.length) throw new Error('No timed cues were found. Choose a valid local SRT or VTT caption file.');
  const commentary = captionCandidates(cues);
  let levels;
  try {
    levels = await scanAudio(file, signal, onProgress, duration);
  } catch (error) {
    signal?.throwIfAborted();
    if (!cues.length) throw error;
  }
  const candidates = rankCandidates(levels ? audioCandidates(levels) : [], commentary);
  onProgress?.(1, { audioScanned: Boolean(levels) });
  return candidates;
}
