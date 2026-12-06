import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny';

const WIDTH = 64;
const HEIGHT = 36;
const SAMPLES_PER_SECOND = 5;
const INTERVAL = 1 / SAMPLES_PER_SECOND;
const MAX_RESULTS = 36;
const LIVE_CONTEXT = 24;
const ESTIMATED_DELAY = 8;
const CLEAR_CHANCE = /\b(?:(?:what a|big|great|huge|clear|golden|glorious) (?:chance|opportunity)|how .+ (?:didn't|did not) score|somehow stays out)\b/i;
const NON_ACTION = /\b(?:no (?:real )?(?:save|chance|miss)|(?:was|is)(?:n't| not) (?:really )?(?:a|the) (?:(?:good|great|clear) )?(?:save|chance|miss)|(?:never|didn't|did not) (?:actually |have to |need to )?(?:make (?:a|the) save|save (?:it|that))|(?:if|would have|could have) .{0,45}(?:saved|save|missed|miss|chance)|(?:last|previous) (?:match|game|week|season)|earlier (?:in the (?:match|game)|today))\b/i;

function luma(pixels, offset) {
  return (77 * pixels[offset] + 150 * pixels[offset + 1] + 29 * pixels[offset + 2]) / 256;
}

function colourError(reference, pixels, offsets, budget) {
  const channels = offsets.length * 3;
  const limit = budget * channels;
  let error = 0;
  for (const i of offsets) {
    error += Math.abs(reference[i] - pixels[i])
      + Math.abs(reference[i + 1] - pixels[i + 1])
      + Math.abs(reference[i + 2] - pixels[i + 2]);
    if (error > limit) return null;
  }
  return error / channels;
}

export function createReplayFrameMatcher(pixels, width = WIDTH, height = HEIGHT) {
  const reference = pixels.slice();
  const centre = [];
  const surrounding = [];
  // Ignore the edges where the clock, score and watermarks can change.
  for (let y = Math.floor(height * 0.15); y < height * 0.84; y++) {
    for (let x = Math.floor(width * 0.18); x < width * 0.82; x++) {
      const i = 4 * (y * width + x);
      if ((x + y) % 2 === 0) surrounding.push(i);
      if (x >= width * 0.28 && x < width * 0.72) centre.push(i);
    }
  }
  const levels = surrounding.map((i) => luma(reference, i)).sort((a, b) => a - b);
  const median = levels[Math.floor(levels.length / 2)];
  const logo = centre.filter((i) => Math.abs(luma(reference, i) - median) >= 58);
  const isPitch = pitchCoverage(reference, width, height) >= 0.3;
  if (isPitch || logo.length < centre.length * 0.025 || logo.length > centre.length * 0.55) {
    throw new Error('Pause on the full-screen replay graphic with its logo clearly visible, then choose that frame.');
  }

  return (frame) => {
    const logoError = colourError(reference, frame, logo, 34);
    if (logoError === null) return null;
    const areaError = colourError(reference, frame, surrounding, 31);
    if (areaError === null) return null;
    return Number((1 - (logoError + areaError) / 160).toFixed(3));
  };
}

export function pitchCoverage(pixels, width = WIDTH, height = HEIGHT) {
  let green = 0;
  let total = 0;
  for (let y = Math.floor(height * 0.2); y < height * 0.9; y += 2) {
    for (let x = Math.floor(width * 0.1); x < width * 0.9; x += 2) {
      const i = 4 * (y * width + x);
      const grass = pixels[i + 1];
      if (grass >= 45 && grass > pixels[i] + 12 && grass > pixels[i + 2] + 18) green++;
      total++;
    }
  }
  return green / total;
}

function compareMatch(first, second) {
  return second.evidence.replay.graphicMatch - first.evidence.replay.graphicMatch || first.time - second.time;
}

export function createReplayTracker(duration, interval = INTERVAL) {
  const results = [];
  const periods = Array(MAX_RESULTS / 2);
  const periodDuration = duration / periods.length;
  const ring = new Uint8Array(Math.ceil(LIVE_CONTEXT / interval));
  let samples = 0;
  let totalPitch = 0;
  let recentPitch = 0;
  let cluster;
  let entry;

  function finishCluster() {
    if (!cluster) return;
    const hit = cluster;
    cluster = undefined;
    if (hit.last - hit.first > 1.5) {
      entry = undefined;
      return;
    }
    const gap = hit.first - (entry?.last ?? -Infinity);
    if (gap < 3) return;
    if (gap <= 34) {
      // Field footage on either side of the opening wipe helps reject studio and ad breaks.
      const replayPitch = (hit.pitchCount - entry.pitchCount) / (hit.sample - entry.sample);
      if (entry.livePitch >= 0.25 && replayPitch >= 0.24) {
        const confidence = Math.min(entry.confidence, hit.confidence);
        const moment = {
          time: Math.max(0, Number((entry.first - ESTIMATED_DELAY).toFixed(2))),
          kind: 'replay',
          source: 'replay',
          reason: 'The selected broadcast graphic appeared around a replay. The live action time is estimated.',
          evidence: {
            replay: {
              startedAt: entry.first,
              endedAt: hit.first,
              graphicMatch: confidence,
            },
          },
        };
        const period = Math.min(periods.length - 1, Math.floor(moment.time / periodDuration));
        if (!periods[period] || compareMatch(moment, periods[period]) < 0) periods[period] = moment;
        results.push(moment);
        if (results.length > MAX_RESULTS) {
          results.sort(compareMatch);
          results.pop();
        }
        entry = undefined;
        return;
      }
    }
    entry = hit;
  }

  return {
    observe(time, confidence, hasPitch) {
      if (cluster && time - cluster.last > 2.05 * interval) finishCluster();
      if (confidence !== null) {
        if (cluster) {
          cluster.last = time;
          cluster.confidence = Math.max(cluster.confidence, confidence);
        } else {
          cluster = {
            first: time,
            last: time,
            confidence,
            livePitch: recentPitch / Math.max(1, Math.min(samples, ring.length)),
            pitchCount: totalPitch,
            sample: samples,
          };
        }
      }
      const index = samples++ % ring.length;
      const pitch = Number(hasPitch);
      recentPitch += pitch - ring[index];
      totalPitch += pitch;
      ring[index] = pitch;
    },
    finish() {
      finishCluster();
      const selected = new Set(periods.filter(Boolean));
      for (const result of results.sort(compareMatch)) {
        if (selected.size === MAX_RESULTS) break;
        selected.add(result);
      }
      return [...selected].sort((a, b) => a.time - b.time);
    },
  };
}

function replayOutcome(candidate) {
  const { caption, trigger } = candidate.evidence;
  if (!trigger || NON_ACTION.test(caption.text)) return null;
  const { outcome } = candidate;
  if (outcome === 'near-miss' || outcome === 'save') return outcome;
  if (outcome === 'attempt' && CLEAR_CHANCE.test(trigger)) return outcome;
  return null;
}

export function mergeReplayCandidates(candidates, replays) {
  const pairs = replays.map((candidate) => ({ candidate, outcomes: new Map() }));
  const result = [];
  for (const candidate of candidates) {
    const caption = candidate.evidence?.caption;
    const pair = candidate.kind === 'chance' && caption && !candidate.evidence.replay
      && pairs.find(({ candidate: replay }) => {
        const { startedAt, endedAt } = replay.evidence.replay;
        return candidate.time >= startedAt && candidate.time < endedAt
          && caption.start >= startedAt - 0.5 && caption.end <= endedAt + 3;
      });
    if (!pair) {
      result.push(candidate);
      continue;
    }
    const outcome = replayOutcome(candidate);
    if (outcome) {
      if (!pair.outcomes.has(outcome)) pair.outcomes.set(outcome, []);
      pair.outcomes.get(outcome).push(candidate);
    }
  }

  for (const { candidate: replay, outcomes } of pairs) {
    if (!outcomes.size) result.push(replay);
    for (const [outcome, comments] of outcomes) {
      const { startedAt } = replay.evidence.replay;
      let nearby = -1;
      for (const [index, candidate] of result.entries()) {
        if (candidate.kind !== 'chance' || candidate.outcome !== outcome || candidate.evidence?.replay
          || !candidate.evidence?.caption || !replayOutcome(candidate)
          || candidate.time < startedAt - 20 || candidate.time >= startedAt) continue;
        if (nearby === -1 || candidate.time > result[nearby].time) nearby = index;
      }

      const base = nearby === -1 ? comments[0] : result[nearby];
      const matched = {
        ...base,
        time: nearby === -1 ? replay.time : base.time,
        source: `${base.source}+replay`,
        // Audio measured during the replay cannot determine the preceding live time.
        evidence: nearby === -1 ? { caption: base.evidence.caption, trigger: base.evidence.trigger } : { ...base.evidence },
      };
      if (nearby === -1 && base.evidence.previousCue) matched.evidence.previousCue = base.evidence.previousCue;
      matched.evidence.replay = replay.evidence.replay;
      matched.evidence.replayCommentary = comments.map(({ time, evidence }) => ({ time, caption: evidence.caption, trigger: evidence.trigger }));
      if (nearby === -1) {
        matched.source = 'caption+replay';
        matched.confidence = 'moderate';
        matched.reason = `${base.reason} The live time is estimated from the following replay.`;
        result.push(matched);
      } else {
        matched.reason = `${base.reason} The following replay commentary also described it.`;
        result[nearby] = matched;
      }
    }
  }
  return result.sort((a, b) => a.time - b.time);
}

export async function scanReplays(file, { time } = {}, { signal, onProgress = () => {} } = {}) {
  if (!Number.isFinite(time) || time < 0) throw new RangeError('Choose a replay graphic from the video.');
  signal?.throwIfAborted();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const stop = () => input.dispose();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) throw new Error('This browser cannot decode the video for replay detection.');
    const duration = await track.computeDuration();
    if (time >= duration) throw new RangeError('Choose a replay graphic before the end of the video.');
    const sink = new VideoSampleSink(track);
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    if (!context) throw new Error('The browser could not read video frames for replay detection.');

    function read(frame) {
      frame.drawWithFit(context, { fit: 'fill' });
      return context.getImageData(0, 0, WIDTH, HEIGHT).data;
    }

    const calibration = await sink.getSample(time);
    if (!calibration) throw new Error('The selected time has no video picture. Choose the replay graphic again.');
    let match;
    try {
      match = createReplayFrameMatcher(read(calibration));
    } finally {
      calibration.close();
    }

    function* timestamps() {
      const count = Math.ceil(duration * SAMPLES_PER_SECOND);
      for (let index = 0; index < count; index++) yield index / SAMPLES_PER_SECOND;
    }

    const tracker = createReplayTracker(duration);
    let index = 0;
    let lastUpdate = performance.now();
    for await (const frame of sink.samplesAtTimestamps(timestamps())) {
      const sampleTime = index++ / SAMPLES_PER_SECOND;
      try {
        signal?.throwIfAborted();
        const pixels = frame && read(frame);
        tracker.observe(sampleTime, pixels ? match(pixels) : null, !!pixels && pitchCoverage(pixels) >= 0.23);
      } finally {
        frame?.close();
      }
      if (performance.now() - lastUpdate >= 100) {
        onProgress(Math.min(0.99, sampleTime / duration));
        await new Promise((resolve) => setTimeout(resolve, 0));
        lastUpdate = performance.now();
      }
    }
    signal?.throwIfAborted();
    onProgress(1);
    return tracker.finish();
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener('abort', stop);
    input.dispose();
  }
}
