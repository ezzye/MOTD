// Track a fixed pair of score digits. A static background and repeated matching
// readings reject scene cuts and temporary broadcast graphics. No OCR model is required.
import { BlobSource, Input, MP4, QTFF, MATROSKA, WEBM, CanvasSink } from 'mediabunny';

const WIDTH = 80;
const HEIGHT = 32;

function luminance(pixels, i) {
  return (pixels[i] * 77 + pixels[i + 1] * 150 + pixels[i + 2] * 29) >> 8;
}

// The patch should contain both scores, their background and a little padding.
export function readPatch(pixels, reference) {
  const length = pixels.length / 4;
  const values = new Uint8Array(length);
  for (let i = 0; i < length; i++) values[i] = luminance(pixels, i * 4);
  const sorted = values.slice().sort();
  const background = sorted[Math.floor(length / 2)];
  const low = sorted[Math.floor(length * 0.035)];
  const high = sorted[Math.floor(length * 0.965)];
  const dark = reference?.dark ?? background - low > high - background;
  const contrast = dark ? background - low : high - background;
  const threshold = Math.max(20, (reference?.contrast ?? contrast) * 0.38);
  const mask = Uint8Array.from(values, (x) =>
    Number((dark ? background - x : x - background) > threshold),
  );
  return { mask, background, dark, contrast };
}

function distance(a, b) {
  let different = 0,
    union = 0;
  for (let i = 0; i < a.length; i++) {
    different += a[i] !== b[i];
    union += a[i] | b[i];
  }
  return union ? different / union : 1;
}

export function createScoreTracker(initial, startTime) {
  if (initial.contrast < 45)
    throw new Error(
      'The score box has too little contrast. Include both digits and a little plain background.',
    );
  const ink =
    initial.mask.reduce((sum, px) => sum + px, 0) / initial.mask.length;
  if (ink < 0.035 || ink > 0.49)
    throw new Error(
      'Draw the score box closely around both digits, leaving a little space at each edge.',
    );
  const previousMasks = [initial.mask];
  let last = initial.mask,
    pending,
    lastSeen = startTime;
  return (sample, time) => {
    const count =
      sample.mask.reduce((sum, px) => sum + px, 0) / sample.mask.length;
    if (
      Math.abs(sample.background - initial.background) > 24 ||
      sample.contrast < initial.contrast * 0.55 ||
      count < ink * 0.38 ||
      count > Math.min(0.55, ink * 1.85)
    ) {
      pending = undefined;
      return;
    }
    const difference = distance(last, sample.mask);
    if (difference < 0.15) {
      lastSeen = time;
      pending = undefined;
      return;
    }
    if (!pending || distance(pending.mask, sample.mask) > 0.13) {
      pending = {
        mask: sample.mask,
        first: time,
        count: 1,
        previousSeen: lastSeen,
      };
      return;
    }
    if (++pending.count < 3) return;
    // Returning to an earlier score after a replay or a graphic interruption does
    // not announce another goal. Never give a long blind gap a precise goal time.
    const seenBefore = previousMasks.some(
      (mask) => distance(mask, sample.mask) < 0.15,
    );
    const first = pending.first,
      gap = first - pending.previousSeen;
    last = sample.mask;
    lastSeen = time;
    pending = undefined;
    if (seenBefore) return;
    previousMasks.push(sample.mask);
    if (gap > 50) return;
    return {
      time: first,
      kind: 'score-change',
      source: 'scoreboard',
      reason:
        'The selected score graphic changed and stayed changed across three checks.',
      evidence: {
        firstChangedAt: first,
        confirmedAt: time,
        previousSeenAt: first - gap,
      },
    };
  };
}

export async function scanScoreboard(
  file,
  calibration,
  { signal, onProgress = () => {} } = {},
) {
  const input = new Input({
    source: new BlobSource(file),
    formats: [MP4, QTFF, MATROSKA, WEBM],
  });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode()))
      throw new Error(
        'This browser cannot decode the picture for score checks.',
      );
    const duration = await track.computeDuration();
    const start = calibration.time;
    const interval = 6;
    const sink = new CanvasSink(track, { poolSize: 1 });
    const patch = document.createElement('canvas');
    patch.width = WIDTH;
    patch.height = HEIGHT;
    const ctx = patch.getContext('2d', { willReadFrequently: true });
    const { x, y, w, h } = calibration;
    function read(frame, reference) {
      const picture = frame.canvas;
      ctx.drawImage(
        picture,
        x * picture.width,
        y * picture.height,
        w * picture.width,
        h * picture.height,
        0,
        0,
        WIDTH,
        HEIGHT,
      );
      return readPatch(ctx.getImageData(0, 0, WIDTH, HEIGHT).data, reference);
    }
    signal?.throwIfAborted();
    const first = await sink.getCanvas(start);
    if (!first)
      throw new Error(
        'Seek to a frame with the score visible and select the digits again.',
      );
    const reference = read(first);
    const update = createScoreTracker(reference, start);
    const times = [];
    for (let second = start + interval; second < duration; second += interval)
      times.push(second);
    const results = [];
    let i = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      signal?.throwIfAborted();
      const t = times[i++];
      if (frame) {
        const moment = update(read(frame, reference), t);
        if (moment) results.push(moment);
      }
      onProgress(i / times.length);
    }
    onProgress(1);
    return results;
  } finally {
    input.dispose();
  }
}

export function combineCandidates(audio, visual) {
  const items = audio.map((c) => ({ ...c }));
  for (const change of visual) {
    // A nearby sound or caption is corroboration for one reviewable clip.
    const neighbours = items.filter(
      (item) =>
        (item.kind === 'crowd' || item.kind === 'possible-goal') && Math.abs(item.time - change.time) <= 18,
    );
    const closest = neighbours.sort(
      (a, b) => Math.abs(a.time - change.time) - Math.abs(b.time - change.time),
    )[0];
    if (closest) items.splice(items.indexOf(closest), 1);
    // Sound can swell long before the finish. Anchor the clip to the graphic
    // so an early crowd reaction cannot move the end before the actual goal.
    items.push({
      ...change,
      time: change.time,
      reason: change.reason + (closest ? ' ' + closest.reason : ''),
      evidence: {
        ...change.evidence,
        ...(closest ? { corroboration: closest } : {}),
      },
    });
  }
  return items.sort((a, b) => a.time - b.time);
}
