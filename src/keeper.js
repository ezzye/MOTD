// Fluorescent-yellow-kit observations on the live wide camera. The small
// ball and the larger kit are tracked separately until they converge.
import { ALL_FORMATS, BlobSource, CanvasSink, Input } from 'mediabunny';

const WIDTH = 960;
const STEP = 0.08;

function isGrass(red, green, blue) {
  return green >= 58 && green > red + 8 && green > blue + 20;
}

function isYellow(red, green, blue) {
  return red >= 145 && green >= 145 && red > blue + 63
    && green > blue + 68 && red >= green * 0.77 && red <= green * 1.2;
}

export function observeKeeperFrame(pixels, width, height, stride = 4) {
  const mask = new Uint8Array(width * height);
  const top = Math.floor(height * 0.22), bottom = Math.floor(height * 0.82);
  for (let i = top * width; i < bottom * width; i++) {
    const offset = i * stride;
    if (isYellow(pixels[offset], pixels[offset + 1], pixels[offset + 2])) mask[i] = 1;
  }
  const components = [];
  const queue = [];
  for (let i = top * width; i < bottom * width; i++) {
    if (!mask[i]) continue;
    mask[i] = 0;
    queue.length = 0;
    queue.push(i);
    let left = width, right = 0, upper = height, lower = 0;
    let sumX = 0, sumY = 0;
    for (let j = 0; j < queue.length; j++) {
      const point = queue[j];
      const x = point % width, y = (point - x) / width;
      left = Math.min(left, x);
      right = Math.max(right, x);
      upper = Math.min(upper, y);
      lower = Math.max(lower, y);
      sumX += x;
      sumY += y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (x + dx < 0 || x + dx >= width) continue;
          const next = point + dy * width + dx;
          if (mask[next]) {
            mask[next] = 0;
            queue.push(next);
          }
        }
      }
    }
    const w = right - left + 1, h = lower - upper + 1;
    const area = queue.length;
    if (area < 3 || area > 800 || w > 58 || h > 56) continue;
    const x = sumX / area, y = sumY / area;
    let grass = 0, total = 0;
    for (let dy = -6; dy <= 14; dy += 4) {
      for (let dx = -14; dx <= 14; dx += 4) {
        const gx = Math.round(x) + dx, gy = lower + dy;
        if (gx < 0 || gx >= width || gy >= height) continue;
        const index = stride * (width * gy + gx);
        grass += Number(isGrass(pixels[index], pixels[index + 1], pixels[index + 2]));
        total++;
      }
    }
    if (grass / total >= (area < 35 ? 0.24 : 0.42)) components.push({ x, y, w, h, area, left, right, upper, lower });
  }
  return components;
}

// Find two near-vertical white posts with a shared straight crossbar. The
// endpoints move with the camera and are never tied to fixed screen regions.
export function goalFrameNear(pixels, width, height, body, stride = 4) {
  const white = (x, y) => {
    const index = stride * (y * width + x);
    const red = pixels[index], green = pixels[index + 1], blue = pixels[index + 2];
    return Math.min(red, green, blue) >= 111 && Math.max(red, green, blue) - Math.min(red, green, blue) <= 37;
  };
  const posts = [];
  const top = Math.max(8, Math.round(body.y - 100));
  const bottom = Math.min(height - 33, Math.round(body.y - 9));
  const left = Math.max(3, Math.round(body.x - 315));
  const right = Math.min(width - 3, Math.round(body.x + 315));
  for (let x = left; x <= right; x++) {
    for (let y = top; y <= bottom; y++) {
      if (!white(x, y) || !white(x, y + 3) || white(x, y - 4)) continue;
      let samples = 0;
      for (let dy = 0; dy < 30; dy++) {
        if (white(x - 1, y + dy) || white(x, y + dy) || white(x + 1, y + dy)) samples++;
      }
      if (samples >= 23) posts.push({ x, y });
    }
  }
  let best;
  let bestCoverage = 0;
  for (const first of posts) {
    for (const last of posts) {
      const span = last.x - first.x;
      if (span < 95 || span > 228 || Math.abs(last.y - first.y) > span * 0.32) continue;
      if (Math.max(first.x - body.x, body.x - last.x) > 190) continue;
      let whiteSamples = 0;
      let total = 0;
      for (let offset = 5; offset < span - 4; offset += 3) {
        const x = first.x + offset;
        const y = Math.round(first.y + offset * (last.y - first.y) / span);
        if (white(x, y) || white(x, y - 1) || white(x, y + 1)) whiteSamples++;
        total++;
      }
      const coverage = whiteSamples / total;
      const supportedSpan = span * coverage;
      if (coverage >= 0.74 && supportedSpan > bestCoverage) {
        bestCoverage = supportedSpan;
        best = { leftPost: first, rightPost: last, crossbarCoverage: round(coverage) };
      }
    }
  }
  if (best) return best;

  // With a foreshortened, shadowed or cropped post, a single corner and
  // the long run of its crossbar can still establish goalmouth context.
  let partial;
  let bestLine = 0;
  const span = 110;
  for (const post of posts) {
    if (Math.abs(post.x - body.x) > 170 || body.y - post.y < 24) continue;
    for (const direction of [-1, 1]) {
      if (post.x + direction * span < 0 || post.x + direction * span >= width) continue;
      for (const slope of [-0.24, -0.20, -0.16, -0.12, -0.08, 0.08, 0.12, 0.16, 0.20, 0.24]) {
        let supported = 0, total = 0;
        for (let offset = 5; offset < span; offset += 3) {
          const x = post.x + direction * offset, y = post.y + Math.round(offset * slope);
          if (white(x, y) || white(x, y - 1) || white(x, y + 1)) supported++;
          total++;
        }
        const coverage = supported / total;
        if (coverage >= 0.78 && coverage > bestLine) {
          bestLine = coverage;
          partial = { post, crossbarDirection: direction, crossbarCoverage: round(coverage) };
        }
      }
    }
  }
  return partial;
}

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const round = (value) => Number(value.toFixed(2));

function keeperBody({ area, h, w }) {
  return area >= 65 && h >= 10 && w >= 6;
}

function keeperTracks(frames) {
  const tracks = [];
  for (const [index, frame] of frames.entries()) {
    const bodies = frame.components.filter(keeperBody);
    const available = new Set(bodies);
    for (const track of tracks) {
      const last = track.at(-1);
      const gap = index - last.index;
      if (gap > 5) continue;
      const nearest = bodies.filter((body) => available.has(body) && distance(body, last.body) < 24 * gap
        && body.area >= last.body.area * 0.30 && body.area <= last.body.area * 3.2)
        .sort((first, second) => distance(first, last.body) - distance(second, last.body))[0];
      if (!nearest) continue;
      available.delete(nearest);
      track.push({ index, body: nearest });
    }
    for (const body of available) tracks.push([{ index, body }]);
  }
  return tracks.filter((track) => track.length >= 11);
}

function compactBall(component) {
  const { area, w, h } = component;
  return area >= 9 && area <= 37 && w >= 3 && h >= 3 && w <= 9 && h <= 7
    && area >= w * h * 0.48;
}

function ballsNear(frame, point, radius) {
  return frame.components.filter((item) => compactBall(item) && distance(item, point) <= radius);
}

function localBalls(frame, body, inner, outer) {
  return ballsNear(frame, body, outer).filter((ball) => distance(ball, body) >= inner
    && ball.y >= body.y - body.h * 0.55);
}

function nearbyTrack(lookup, frames, index, ball, direction, length, step, allowedMissing = 0) {
  const observations = [{ index, ball }];
  let last = ball;
  let missing = 0;
  for (let offset = 1; offset <= length; offset++) {
    const next = index + offset * direction;
    const body = lookup.get(next);
    if (!body) break;
    const match = localBalls(frames[next], body, step === 9 ? 7 : 18, 125)
      .filter((item) => distance(item, last) <= step * (missing + 1) && distance(item, last) >= 1.2)
      .sort((a, b) => distance(a, last) - distance(b, last))[0];
    if (!match) {
      if (++missing > allowedMissing) break;
      continue;
    }
    missing = 0;
    observations.push({ index: next, ball: match });
    last = match;
  }
  return observations;
}

function continuedPastBody(frames, index, ball, previous, body) {
  const dx = (ball.x - previous.ball.x) / (index - previous.index);
  const dy = (ball.y - previous.ball.y) / (index - previous.index);
  if (Math.hypot(dx, dy) < 3) return false;
  let visible = 0;
  for (let offset = 1; offset <= 5 && index + offset < frames.length; offset++) {
    const expected = { x: ball.x + dx * offset, y: ball.y + dy * offset };
    const through = ballsNear(frames[index + offset], expected, 4 + offset * 2)
      .some((point) => distance(point, body) > 17 && distance(point, ball) > 7);
    if (through) visible++;
  }
  return visible >= 2;
}

function evidence(frames, kind, approach, impactIndex, before, after, extra = {}) {
  return {
    time: frames[impactIndex].time,
    method: kind,
    interval: [frames[approach.at(-1).index].time, frames[after.index].time],
    palette: 'Fluorescent yellow ball and goalkeeper kit on green grass',
    coordinateWidth: WIDTH,
    ballPath: approach.slice().reverse().map(({ index, ball }) => ({ time: frames[index].time, x: round(ball.x), y: round(ball.y) })),
    keeperBefore: { time: frames[before.index].time, x: round(before.body.x), y: round(before.body.y) },
    keeperAfter: { time: frames[after.index].time, x: round(after.body.x), y: round(after.body.y) },
    ...extra,
  };
}

function smother(frames, track, lookup, before, ball) {
  const { index, body } = before;
  const approach = nearbyTrack(lookup, frames, index, ball, -1, 8, 12, 1);
  const first = approach.at(-1);
  if (approach.length < 4 || distance(first.ball, lookup.get(first.index)) - distance(ball, body) < 29) return;
  const after = track.find((item) => item.index >= index + 4 && item.index <= index + 6);
  if (!after || distance(body, after.body) > 47) return;
  // A small ball spot disappears where the body drops and stays broad through
  // the following four frames. A continuing trajectory is counted as a miss.
  const intervening = track.filter((item) => item.index > index && item.index <= after.index);
  if (intervening.filter((item) => item.body.w / item.body.h >= 1.05).length < 3) return;
  if (localBalls(frames[index + 1], lookup.get(index + 1) || body, 13, 32).length) return;
  if (continuedPastBody(frames, index, ball, approach[1], after.body)) return;
  return evidence(frames, 'ball converges and disappears as keeper lowers', approach, index + 1, before, after, {
    lastVisibleGapPixels: round(distance(ball, body)),
  });
}

function occludedShot(frames, track, lookup, before, ball) {
  const { index, body } = before;
  const old = lookup.get(index - 1);
  if (!old) return;
  for (const previous of localBalls(frames[index - 1], old, 36, 90)) {
    const dx = ball.x - previous.x, dy = ball.y - previous.y;
    const speed = Math.hypot(dx, dy);
    if (speed < 11 || speed > 30 || distance(previous, old) - distance(ball, body) < 9) continue;
    const approach = nearbyTrack(lookup, frames, index - 1, previous, -1, 6, 9);
    if (approach.length < 4) continue;
    const pass = approach[1].ball;
    if (Math.hypot(dx - (previous.x - pass.x), dy - (previous.y - pass.y)) < 10) continue;

    // For a kick with a temporarily obscured path, the new heading must
    // intersect the tracked body. Require the later near-body ball to be
    // visible at least three times, moving toward the keeper at recovery.
    const impact = track.find(({ index: later, body: target }) => {
      const delta = later - index;
      if (delta < 1 || delta > 4) return false;
      const projected = { x: ball.x + delta * dx, y: ball.y + delta * dy };
      return Math.abs(projected.x - target.x) <= target.w * 0.55 + 5
        && Math.abs(projected.y - target.y) <= target.h * 0.55 + 5;
    });
    if (!impact || continuedPastBody(frames, index, ball, { index: index - 1, ball: previous }, impact.body)) continue;
    for (const recovery of track.filter((item) => item.index >= impact.index + 5 && item.index <= impact.index + 13)) {
      for (const recoveredBall of localBalls(frames[recovery.index], recovery.body, 15, 25)) {
        if (recoveredBall.y < recovery.body.y + 6) continue;
        const recoveryPath = nearbyTrack(lookup, frames, recovery.index, recoveredBall, 1, 5, 9);
        if (recoveryPath.length < 3) continue;
        const end = recoveryPath.at(-1);
        const endBody = lookup.get(end.index);
        const remaining = distance(end.ball, endBody);
        if (remaining > 18 || distance(recoveredBall, recovery.body) - remaining < 4) continue;
        if (recoveryPath.slice(1).some((item) => item.ball.y < lookup.get(item.index).y + 6)) continue;
        const after = { index: end.index, body: endBody };
        return evidence(frames, 'shot turns toward keeper, disappears and is recovered nearby',
          [{ index, ball }, ...approach], impact.index, before, after, {
            contactVisibility: 'Projected while the ball is obscured',
            projectedGapPixels: round(distance({
              x: ball.x + (impact.index - index) * dx, y: ball.y + (impact.index - index) * dy,
            }, impact.body)),
            recoveredBall: recoveryPath.map(({ index: at, ball: spot }) => ({ time: frames[at].time, x: round(spot.x), y: round(spot.y) })),
          });
      }
    }
  }
}

export function detectKeeperInterventions(frames) {
  const hits = [];
  for (const track of keeperTracks(frames)) {
    const lookup = new Map(track.map(({ index, body }) => [index, body]));
    for (const before of track) {
      const { index, body } = before;
      const nearbyFrames = frames.slice(Math.max(0, index - 4), index + 5);
      if (nearbyFrames.filter((frame) => frame.components.filter(keeperBody).length >= 3).length >= 4) continue;
      for (const ball of localBalls(frames[index], body, 14, 65)) {
        const hit = distance(ball, body) < 25 ? smother(frames, track, lookup, before, ball)
          : occludedShot(frames, track, lookup, before, ball);
        if (hit) hits.push(hit);
      }
    }
  }
  return hits;
}

const KEEPER_MENTION = /\b(?:goal)?keeper\b/i;
const REPLAY_MENTION = /\b(?:replay|(?:(?:watch|see)(?:ing)?|look(?:ing)? at) (?:it|that) again)\b/i;
const NON_LIVE = /\b(?:replay|(?:watch|see|look at) (?:it|that) again|last (?:match|season|week)|earlier (?:today|in the match)|would have|should have|if he had|goal kick|offside)\b/i;

function saveWindows(candidates, cues, duration) {
  const anchors = candidates.filter((item) => item.kind === 'chance' && item.outcome === 'attempt'
    && item.evidence?.caption && !NON_LIVE.test(item.evidence.caption.text))
    .map((candidate) => ({ candidate, caption: candidate.evidence.caption, time: candidate.time }));
  for (const cue of cues) {
    if (KEEPER_MENTION.test(cue.body) && !NON_LIVE.test(cue.body)) {
      anchors.push({ caption: { start: cue.start, end: cue.end, text: cue.body }, time: (cue.start + cue.end) / 2 });
    }
  }
  return anchors.map((anchor) => ({ ...anchor,
    start: Math.max(0, anchor.time - 9, anchor.caption.start - 3),
    end: Math.min(duration, anchor.time + 9, anchor.caption.end + 1.5),
  })).filter(({ start, end }) => end > start).sort((a, b) => a.start - b.start);
}

function toCandidate(hit, anchor) {
  const original = anchor.candidate;
  return {
    ...original,
    time: hit.time,
    kind: 'chance',
    outcome: 'save',
    score: Math.max(15, original?.score || 0),
    confidence: 'stronger',
    source: 'video+caption',
    evidence: {
      caption: anchor.caption,
      ...original?.evidence,
      keeper: { ...hit, ...(original ? { candidateTime: original.time } : {}) },
    },
    reason: `Possible save on the live pitch: ${hit.method}. Commentary: “${anchor.caption.text}”`,
  };
}

/** Confirm uncertain commentary leads with local video, independently of any replay marker. */
export async function scanKeeperSaves(file, candidates, options = {}) {
  const { cues = [], signal, onProgress, duration: durationHint } = options;
  signal?.throwIfAborted();
  const windows = saveWindows(candidates, cues, durationHint || Infinity);
  if (!windows.length) return [];
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const stop = () => input.dispose();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return [];
    const duration = durationHint || await track.getDurationFromMetadata();
    const sink = new CanvasSink(track, { width: WIDTH, poolSize: 1 });
    const canvas = new OffscreenCanvas(1, 1);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    function readFrame(frame) {
      const { width, height } = frame.canvas;
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      context.drawImage(frame.canvas, 0, 0);
      return context.getImageData(0, 0, width, height);
    }
    const replayRanges = candidates.map((item) => item.evidence?.replay).filter(Boolean);
    for (const cue of cues) {
      if (REPLAY_MENTION.test(cue.body)) replayRanges.push({ startedAt: cue.start, endedAt: cue.end + 4 });
    }
    const excluded = (time) => replayRanges.some(({ startedAt, endedAt }) => time >= startedAt && time <= endedAt)
      || candidates.some((item) => (item.kind === 'possible-goal' || item.kind === 'goal'
      || (item.kind === 'chance' && item.outcome === 'near-miss')) && Math.abs(time - item.time) < 3);
    const found = [];
    for (const [index, anchor] of windows.entries()) {
      signal?.throwIfAborted();
      const frames = [];
      const start = Math.ceil(anchor.start / STEP) * STEP;
      const times = [];
      // Read both staggered phases to resolve a short contact without relying on
      // where the candidate cue happens to begin within a source frame.
      for (let i = 0; start + i * STEP / 2 < Math.min(duration, anchor.end); i++) {
        times.push(round(start + i * STEP / 2));
      }
      for await (const frame of sink.canvasesAtTimestamps(times)) {
        signal?.throwIfAborted();
        const time = times[frames.length];
        if (!frame) {
          frames.push({ time, components: [] });
          continue;
        }
        const { data, width, height } = readFrame(frame);
        frames.push({ time, components: observeKeeperFrame(data, width, height) });
      }
      const hits = [0, 1].flatMap((phase) => detectKeeperInterventions(frames.filter((_, at) => at % 2 === phase)))
        .filter(({ time, interval }) => !excluded(time) && !excluded(interval[0])
          && time >= anchor.caption.start - 2 && time <= anchor.caption.end + 0.5
          && !found.some((item) => Math.abs(time - item.time) < 3))
        .sort((a, b) => Math.abs(a.time - anchor.time) - Math.abs(b.time - anchor.time));
      for (const hit of hits) {
        for (const body of [hit.keeperBefore, hit.keeperAfter]) {
          signal?.throwIfAborted();
          const frame = await sink.getCanvas(body.time);
          if (!frame) continue;
          const { data, width, height } = readFrame(frame);
          const goal = goalFrameNear(data, width, height, body);
          if (goal) {
            hit.goalFrame = { time: body.time, ...goal };
            break;
          }
        }
        if (!hit.goalFrame) continue;
        found.push(toCandidate(hit, anchor));
        break;
      }
      onProgress?.((index + 1) / windows.length);
    }
    return found.sort((a, b) => a.time - b.time);
  } finally {
    signal?.removeEventListener('abort', stop);
    input.dispose();
  }
}
