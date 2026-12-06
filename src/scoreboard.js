// Track the user-selected pair of digits locally, with a fixed-patch fallback
// for graphics without nearby stable lettering.
import { BlobSource, Input, MP4, QTFF, MATROSKA, WEBM, CanvasSink } from 'mediabunny';

import { createGraphicReader, trackGraphicScore } from './score-graphic.js';
import { chooseScoreBox, scoreboardsIn } from './auto-score.js';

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

// Preserve the native detail of a normal user crop, bounding the working
// canvas on high-resolution media and unusually large selections.
function graphicWindow(picture, selection) {
  const x = Math.round(selection.x * picture.width);
  const y = Math.round(selection.y * picture.height);
  const w = Math.max(1, Math.round(selection.w * picture.width));
  const h = Math.max(1, Math.round(selection.h * picture.height));
  const sw = Math.min(picture.width, w * 5);
  const sh = Math.min(picture.height, h * 4);
  const sx = Math.max(0, Math.min(x - w * 2, picture.width - sw));
  const sy = Math.max(0, Math.min(y - h * 1.5, picture.height - sh));
  const scale = Math.min(1, 72 / w, 36 / h);
  const width = Math.max(1, Math.round(sw * scale));
  const height = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const frame = new Uint8Array(width * height);
  return {
    geometry: { width, height, x: (x-sx)*width/sw, y: (y-sy)*height/sh,
      w: w*width/sw, h: h*height/sh },
    read(source) {
      context.drawImage(source, sx, sy, sw, sh, 0, 0, width, height);
      const rgba = context.getImageData(0, 0, width, height).data;
      for (let i = 0; i < frame.length; i++) frame[i] = luminance(rgba, i * 4);
      return frame;
    },
  };
}

// Look for the scoreboard without a drawn box: sixty frames across the recording, then a closer look for the
// first frame that shows it in the chosen place. Resolves to a calibration, or undefined when no place is
// seen often enough.
export async function findScoreBox(file, { signal, onProgress = () => {} } = {}) {
  const input = new Input({ source: new BlobSource(file), formats: [MP4, QTFF, MATROSKA, WEBM] });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return;
    const duration = await track.computeDuration();
    const sink = new CanvasSink(track, { poolSize: 1 });
    const work = document.createElement('canvas');
    const context = work.getContext('2d', { willReadFrequently: true });
    let picture;
    const look = (frame) => {
      const source = frame.canvas;
      const scale = Math.min(1, 1280 / source.width);
      work.width = Math.round(source.width * scale);
      work.height = Math.round(source.height * scale);
      context.drawImage(source, 0, 0, work.width, work.height);
      picture = { width: work.width, height: work.height };
      return scoreboardsIn(context.getImageData(0, 0, work.width, work.height));
    };
    const count = 60, step = duration / count;
    const times = Array.from({ length: count }, (_, i) => (i + 0.5) * step);
    const samples = [];
    let i = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      signal?.throwIfAborted();
      const time = times[i++];
      if (frame) samples.push({ time, boards: look(frame) });
      onProgress(0.85 * i / count);
    }
    if (!picture) return;
    const chosen = chooseScoreBox(samples, picture);
    if (!chosen) return;
    // The tracker starts at the calibration frame, so find the earliest sighting between the samples.
    const earlier = [];
    for (let time = Math.max(0, chosen.time - step) + 8; time < chosen.time; time += 8) earlier.push(time);
    let first = chosen.time, j = 0;
    const inPlace = (boards) => boards.some(({ digits }) =>
      Math.abs(digits.x - chosen.pixels.x) <= chosen.pixels.width * 0.3 && Math.abs(digits.y - chosen.pixels.y) <= chosen.pixels.height * 0.5);
    for await (const frame of sink.canvasesAtTimestamps(earlier)) {
      signal?.throwIfAborted();
      const time = earlier[j++];
      if (frame && time < first && inPlace(look(frame))) { first = time; break; }
      onProgress(0.85 + 0.15 * j / earlier.length);
    }
    onProgress(1);
    return { x: chosen.x, y: chosen.y, w: chosen.w, h: chosen.h, time: first, auto: true };
  } finally {
    input.dispose();
  }
}

export async function scanScoreboard(
  file,
  calibration,
  { signal, onProgress = () => {}, onPresence = () => {} } = {},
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
    const interval = 4;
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
    const fixedUpdate = createScoreTracker(reference, start);
    const window = graphicWindow(first.canvas, calibration);
    const initial = window.read(first.canvas);
    const locate = createGraphicReader(initial, window.geometry, reference.dark);
    const initialDigits = locate?.(initial)?.digits;
    const update = initialDigits ? trackGraphicScore(initialDigits, start) : undefined;
    const times = [];
    for (let second = 0; second < duration; second += interval) times.push(second);
    const tracked = [];
    const fixed = [];
    let i = 0, visibleAfterCalibration = 0;
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      signal?.throwIfAborted();
      const t = times[i++];
      if (frame) {
        const observation = locate?.(window.read(frame.canvas));
        if (locate) onPresence(t, !!observation);
        if (t > start) {
          if (observation && update) {
            visibleAfterCalibration++;
            const moment = update(observation.digits, t);
            if (moment) tracked.push(moment);
          }
          const fallback = fixedUpdate(read(frame, reference), t);
          if (fallback) fixed.push(fallback);
        }
      }
      onProgress(i / times.length);
    }
    onProgress(1);
    // A crop with unreliable surrounding landmarks can still be read using
    // the original sustained fixed-patch detector.
    return visibleAfterCalibration >= 8 ? tracked : fixed;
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
