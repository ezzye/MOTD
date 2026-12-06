// Learn high-contrast edges in the graphic on either side of the selected
// digits. Team labels often survive camera cuts, score changes and layout shifts.
const SCALES = [1, 0.92, 0.84, 0.76, 1.08, 1.16];
const MIN_LANDMARKS = 10;
const SHAPE_ROWS = 6;
const SHAPE_COLUMNS = 5;

function strongestEdge(frame, geometry, left, top, radius) {
  const { width, height, x, y, w, h } = geometry;
  let best;
  for (let row = top; row < top + h * 0.16; row++) {
    for (let column = left; column < left + (w * 0.9) / 6; column++) {
      if (column < 0 || row < 0 || column + radius >= width || row + radius >= height) continue;
      for (const [dx, dy] of [
        [radius, 0],
        [0, radius],
      ]) {
        const a = frame[row * width + column];
        const b = frame[(row + dy) * width + column + dx];
        const strength = Math.abs(b - a);
        if (strength >= 35 && (!best || strength > best.strength)) {
          best = { x: column - x, y: row - y, dx, dy, a, b, strength };
        }
      }
    }
  }
  return best;
}

function landmarks(frame, geometry) {
  const { x, y, w, h } = geometry;
  const points = [];
  const radius = Math.max(1, Math.round(h / 10));
  // Select one edge per cell so that a single letter cannot dominate registration.
  for (const left of [x - w * 0.9, x + w]) {
    for (let row = 0; row < 5; row++) {
      for (let column = 0; column < 6; column++) {
        const cellLeft = Math.round(left + (column * w * 0.9) / 6);
        const cellTop = Math.round(y + (0.08 + row * 0.16) * h);
        const point = strongestEdge(frame, geometry, cellLeft, cellTop, radius);
        if (point) points.push(point);
      }
    }
  }
  return points;
}

function scaledTemplate(points, scale, geometry) {
  // Include the digit crop and every flank sample in the valid placement
  // bounds. A linear pixel index alone would wrap the right edge to the next row.
  let left = 0,
    top = 0;
  let right = Math.ceil(geometry.w * scale) - 1;
  let bottom = Math.ceil(geometry.h * scale) - 1;
  const features = points.map((point) => {
    const startX = Math.round(point.x * scale);
    const startY = Math.round(point.y * scale);
    const endX = Math.round((point.x + point.dx) * scale);
    const endY = Math.round((point.y + point.dy) * scale);
    left = Math.min(left, startX, endX);
    top = Math.min(top, startY, endY);
    right = Math.max(right, startX, endX);
    bottom = Math.max(bottom, startY, endY);
    return {
      start: startY * geometry.width + startX,
      end: endY * geometry.width + endX,
      a: point.a,
      b: point.b,
      sign: Math.sign(point.b - point.a),
      strength: point.strength,
    };
  });
  return {
    scale,
    features,
    minX: -left,
    maxX: geometry.width - 1 - right,
    minY: -top,
    maxY: geometry.height - 1 - bottom,
  };
}

function fit(frame, origin, features) {
  let score = 0;
  for (const point of features) {
    const a = frame[origin + point.start],
      b = frame[origin + point.end];
    const edge = (b - a) * point.sign;
    if (edge <= 0) continue;
    const strength = Math.min(1, edge / (point.strength * 0.7));
    const brightnessMatch = Math.max(0, 1 - (Math.abs(a - point.a) + Math.abs(b - point.b)) / 270);
    score += strength * (0.55 + brightnessMatch * 0.45);
  }
  return score / features.length;
}

function digitMask(frame, geometry, position, side, dark) {
  const { x, y, scale } = position;
  const left = Math.round(x + (side === 0 ? 0.01 : 0.55) * geometry.w * scale);
  const right = Math.round(x + (side === 0 ? 0.45 : 0.99) * geometry.w * scale);
  const top = Math.round(y + geometry.h * scale * 0.03);
  const bottom = Math.round(y + geometry.h * scale * 0.97);
  if (
    left < 0 ||
    top < 0 ||
    right > geometry.width ||
    bottom > geometry.height ||
    right <= left ||
    bottom <= top
  )
    return;
  const pixels = [];
  for (let row = top; row < bottom; row++) {
    for (let column = left; column < right; column++) pixels.push(frame[row * geometry.width + column]);
  }
  const sorted = [...pixels].sort((a, b) => a - b);
  const quantile = (fraction) => sorted[Math.floor(sorted.length * fraction)];
  const background = dark ? quantile(0.74) : quantile(0.26);
  const contrast = dark ? background - quantile(0.07) : quantile(0.93) - background;
  if (contrast < 40) return;
  const threshold = dark ? background - contrast * 0.53 : background + contrast * 0.53;
  return {
    ink: pixels.map((value) => (dark ? value <= threshold : value >= threshold)),
    width: right - left,
    height: bottom - top,
  };
}

function connectedInk(mask, start) {
  const { ink, width } = mask;
  const pixels = [start];
  ink[start] = false;
  let left = width,
    right = 0,
    top = mask.height,
    bottom = 0;
  for (let index = 0; index < pixels.length; index++) {
    const pixel = pixels[index],
      column = pixel % width,
      row = Math.floor(pixel / width);
    left = Math.min(left, column);
    right = Math.max(right, column);
    top = Math.min(top, row);
    bottom = Math.max(bottom, row);
    const neighbours = [pixel - width, pixel + width];
    if (column > 0) neighbours.push(pixel - 1);
    if (column + 1 < width) neighbours.push(pixel + 1);
    for (const neighbour of neighbours) {
      if (neighbour < 0 || neighbour >= ink.length || !ink[neighbour]) continue;
      ink[neighbour] = false;
      pixels.push(neighbour);
    }
  }
  return { pixels, left, top, width: right - left + 1, height: bottom - top + 1 };
}

function mainDigit(mask, scoreWidth, scoreHeight) {
  let best,
    bestRank = 0;
  for (let index = 0; index < mask.ink.length; index++) {
    if (!mask.ink[index]) continue;
    const part = connectedInk(mask, index);
    if (
      part.height < scoreHeight * 0.31 ||
      part.height > scoreHeight * 0.95 ||
      part.width < 2 ||
      part.width > scoreWidth * 0.45
    )
      continue;
    const centre = (part.left + part.width / 2) / mask.width;
    const rank = part.pixels.length * (1 - Math.abs(centre - 0.5) * 0.65);
    if (rank > bestRank) {
      bestRank = rank;
      best = part;
    }
  }
  return best;
}

function cellDensity(ink, stride, digit, column, row) {
  let sum = 0;
  for (let vertical = 0; vertical < 3; vertical++) {
    const y = digit.top + Math.floor(((row + (vertical + 0.5) / 3) * digit.height) / SHAPE_ROWS);
    for (let horizontal = 0; horizontal < 3; horizontal++) {
      const x = digit.left + Math.floor(((column + (horizontal + 0.5) / 3) * digit.width) / SHAPE_COLUMNS);
      sum += ink[y * stride + x];
    }
  }
  return sum / 9;
}

function glyph(frame, geometry, position, side, dark) {
  const mask = digitMask(frame, geometry, position, side, dark);
  if (!mask) return;
  const digit = mainDigit(mask, geometry.w * position.scale, geometry.h * position.scale);
  if (!digit) return;
  // Normalise each digit on its own bounding box. Pooling ink across a cell
  // reduces the effects of compression, scale changes and translucent backgrounds.
  const ink = new Uint8Array(mask.ink.length);
  digit.pixels.forEach((index) => {
    ink[index] = 1;
  });
  const shape = [];
  for (let row = 0; row < SHAPE_ROWS; row++) {
    for (let column = 0; column < SHAPE_COLUMNS; column++) {
      shape.push(cellDensity(ink, mask.width, digit, column, row));
    }
  }
  return { shape, aspect: digit.width / digit.height };
}

export function glyphDifference(a, b) {
  const differences = a.shape.reduce((sum, value, i) => sum + Math.abs(value - b.shape[i]), 0);
  return differences / a.shape.length + Math.min(0.25, Math.abs(a.aspect - b.aspect) * 0.3);
}

function locateGraphic(frame, geometry, templates, previous) {
  const { width, x, y, w, h } = geometry;
  let best = { ...previous, quality: -1 };
  function consider(column, row, index) {
    const template = templates[index];
    if (column < template.minX || column > template.maxX || row < template.minY || row > template.maxY)
      return;
    const quality = fit(frame, row * width + column, template.features);
    if (quality > best.quality) best = { x: column, y: row, index, quality };
  }
  function refine(centre, radius) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) consider(centre.x + dx, centre.y + dy, centre.index);
    }
  }
  refine(previous, 1);
  if (best.quality >= 0.57) return best;
  // Missing/faint calibration cues trigger a broader search for a shifted or
  // resized graphic. Subsequent frames use the inexpensive local search.
  best = { ...previous, quality: -1 };
  const minX = Math.max(0, Math.round(x - w * 1.45));
  const maxX = Math.min(width - w, Math.round(x + w * 1.45));
  const minY = Math.max(0, Math.round(y - h * 0.95));
  const maxY = Math.min(geometry.height - h, Math.round(y + h * 0.95));
  for (let index = 0; index < templates.length; index++) {
    for (let row = minY; row <= maxY; row += 2) {
      for (let column = minX; column <= maxX; column += 2) consider(column, row, index);
    }
  }
  refine(best, 2);
  return best;
}

export function createGraphicReader(reference, geometry, dark) {
  const points = landmarks(reference, geometry);
  if (points.length < MIN_LANDMARKS) return;
  const templates = SCALES.map((scale) => scaledTemplate(points, scale, geometry));
  let previous = { x: Math.round(geometry.x), y: Math.round(geometry.y), index: 0 };
  return (frame) => {
    if (frame.length !== geometry.width * geometry.height) return;
    const hit = locateGraphic(frame, geometry, templates, previous);
    if (hit.quality < 0.5) return;
    previous = hit;
    const position = { ...hit, scale: templates[hit.index].scale };
    const digits = [glyph(frame, geometry, position, 0, dark), glyph(frame, geometry, position, 1, dark)];
    return digits.every(Boolean) ? { digits, position } : undefined;
  };
}
function distances(banks, digits) {
  return digits.map((digit, side) =>
    Math.min(...banks[side].map((previous) => glyphDifference(digit, previous))),
  );
}

export function trackGraphicScore(initial, start) {
  let current = initial.map((digit) => [digit]);
  const history = [current];
  let lastSeen = start;
  let pending;

  return function observe(digits, time) {
    const differences = distances(current, digits);
    const side = differences[0] > differences[1] ? 0 : 1;
    if (differences[side] < 0.22) {
      lastSeen = time;
      pending = undefined;
      // Learn only variations that still closely resemble the established digit.
      digits.forEach((digit, i) => {
        if (differences[i] > 0.07 && differences[i] < 0.18 && current[i].length < 8) current[i].push(digit);
      });
      return;
    }
    // A football goal changes exactly one team's score. Simultaneous changes
    // can establish a new baseline after an interruption but cannot date a goal.
    const bothChanged = differences[1 - side] > 0.23;
    if (bothChanged && time - lastSeen <= 30) return;
    if (!pending || pending.side !== side || time - pending.last > 18 || time - pending.first > 32) {
      pending = { first: time, last: time, side, samples: [digits] };
      return;
    }
    pending.last = time;
    const matchingSamples = pending.samples.filter(
      (sample) =>
        glyphDifference(sample[side], digits[side]) < 0.23 &&
        (!bothChanged || glyphDifference(sample[1 - side], digits[1 - side]) < 0.23),
    );
    pending.samples.push(digits);
    if (matchingSamples.length < 2) return;
    const previous = history.find((score) => Math.max(...distances(score, digits)) < 0.21);
    const first = pending.first;
    const previousSeenAt = lastSeen;
    if (previous) {
      current = previous;
    } else {
      current = current.map((bank, index) =>
        index === side || bothChanged ? [matchingSamples[0][index], digits[index]] : bank.slice(),
      );
      history.push(current);
    }
    lastSeen = time;
    pending = undefined;
    if (previous || bothChanged || first - previousSeenAt > 30) return;
    // Use the midpoint of the last old/first new observation and allow a few
    // seconds for the broadcaster to update its graphic after the finish.
    const estimatedActionAt = Math.max(0, first - Math.min(12, 4 + (first - previousSeenAt) / 2));
    return {
      time: estimatedActionAt,
      kind: 'score-change',
      source: 'scoreboard',
      reason:
        'One score digit changed across repeated readings of the same broadcast graphic. The action time allows for the graphic update.',
      evidence: {
        firstChangedAt: first,
        previousSeenAt,
        confirmedAt: time,
        estimatedActionAt,
        changedSide: side === 0 ? 'left' : 'right',
      },
    };
  };
}
