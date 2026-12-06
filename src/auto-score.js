// Find the score digits without a drawn box. Same End Mk2's ribbon finder locates the scoreboard in any
// edge of the picture; the two digits are the dark glyphs either side of the ribbon's centre. The result is
// the same calibration a drawn box gives, so the existing score tracker reads it unchanged.
import { inspectScoreStrips } from './ribbon.js';

const BAND = 0.28;
const SIDE = 0.3;

function crop(image, x0, y0, width, height) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const from = ((y0 + y) * image.width + x0) * 4;
    data.set(image.data.subarray(from, from + width * 4), y * width * 4);
  }
  return { width, height, data };
}

// The top and bottom bands across the full width, then the left and right edges between them in three
// overlapping tiles each, as Same End searches them.
export function findRibbons(image) {
  const { width, height } = image;
  if (!(width >= 200 && height >= 100) || image.data.length !== width * height * 4) return [];
  const band = Math.round(height * BAND);
  const regions = [[0, 0, width, band], [0, height - band, width, band]];
  const middle = height - 2 * band, tile = Math.round(middle / 2), side = Math.round(width * SIDE);
  if (tile >= 40 && side >= 200) {
    for (const x of [0, width - side]) for (const step of [0, 0.5, 1]) regions.push([x, band + Math.round((middle - tile) * step), side, tile]);
  }
  const found = [];
  for (const [x, y, w, h] of regions) {
    const ribbon = inspectScoreStrips(crop(image, x, y, w, h)).ribbon;
    if (!ribbon) continue;
    const box = { x: x + ribbon.x, y: y + ribbon.y, width: ribbon.width, height: ribbon.height };
    if (!found.some(other => overlap(other, box) > 0.6)) found.push(box);
  }
  return found;
}

function overlap(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return w * h / (a.width * a.height + b.width * b.height - w * h);
}

function luminance(data, i) {
  return (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
}

// The dark glyphs on the ribbon, left to right. A coloured stripe along one edge, a faint divider and a dash
// between the totals are not glyphs: each is too short, too pale or too thin.
function glyphs(image, ribbon) {
  const top = ribbon.y + Math.round(ribbon.height * 0.16), bottom = ribbon.y + Math.round(ribbon.height * 0.92);
  const rows = bottom - top, columns = ribbon.width;
  if (rows < 8 || columns < 40) return [];
  const values = new Uint8Array(rows * columns);
  for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) values[y * columns + x] = luminance(image.data, ((top + y) * image.width + ribbon.x + x) * 4);
  const sorted = values.slice().sort();
  const background = sorted[Math.floor(sorted.length * 0.6)], darkest = sorted[Math.floor(sorted.length * 0.03)];
  if (background - darkest < 60) return [];
  const threshold = background - (background - darkest) * 0.45;
  const ink = (x, y) => values[y * columns + x] < threshold;
  const found = [];
  // A column belongs to a glyph when more than a stray row or two of it is dark.
  const least = Math.max(3, Math.round(rows * 0.15));
  let start = -1;
  for (let x = 0; x <= columns; x++) {
    let count = 0;
    if (x < columns) for (let y = 0; y < rows; y++) count += ink(x, y);
    if (count >= least && start < 0) start = x;
    if ((count < least || x === columns) && start >= 0) {
      // The glyph is the longest unbroken run of inked rows, so a shadow along the ribbon's edge is left out.
      let first = 0, last = -1, runStart = -1;
      for (let y = 0; y <= rows; y++) {
        let inked = false;
        if (y < rows) for (let gx = start; gx < x && !inked; gx++) inked = ink(gx, y);
        if (inked && runStart < 0) runStart = y;
        if (!inked && runStart >= 0) { if (y - runStart > last - first + 1) { first = runStart; last = y - 1; } runStart = -1; }
      }
      const glyph = { x: ribbon.x + start, width: x - start, y: top + first, height: last - first + 1 };
      if (glyph.height >= rows * 0.42 && glyph.width >= 2 && glyph.width <= rows * 1.3) found.push(glyph);
      start = -1;
    }
  }
  return found;
}

// A box round the two totals with a little plain ribbon at each edge, or nothing when the ribbon does not
// read as names, two totals, names.
export function scoreDigitsBox(image, ribbon) {
  const all = glyphs(image, ribbon);
  const centre = ribbon.x + ribbon.width / 2;
  const left = all.filter(g => g.x + g.width / 2 < centre).at(-1);
  const right = all.find(g => g.x + g.width / 2 >= centre);
  if (!left || !right || all.length < 4) return;
  const li = all.indexOf(left), ri = all.indexOf(right);
  const span = right.x + right.width - left.x;
  // The totals sit in the middle third or so, alike in size, with lettering beyond them on at least one side.
  if (span > ribbon.width * 0.5 || span < ribbon.height * 0.6 || Math.abs(left.height - right.height) > ribbon.height * 0.2) return;
  if (li === 0 && ri === all.length - 1) return;
  const roomLeft = li > 0 ? left.x - (all[li - 1].x + all[li - 1].width) : left.x - ribbon.x;
  const roomRight = ri < all.length - 1 ? all[ri + 1].x - (right.x + right.width) : ribbon.x + ribbon.width - (right.x + right.width);
  const pad = Math.max(2, Math.round(Math.min(left.width, right.width) * 0.45));
  const x0 = left.x - Math.min(pad, Math.floor(roomLeft * 0.6)), x1 = right.x + right.width + Math.min(pad, Math.floor(roomRight * 0.6));
  const y0 = Math.max(ribbon.y, Math.min(left.y, right.y) - 3), y1 = Math.min(ribbon.y + ribbon.height, Math.max(left.y + left.height, right.y + right.height) + 3);
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

// One sampled frame: every ribbon in it that reads as a scoreboard, with its digits box.
export function scoreboardsIn(image) {
  return findRibbons(image).map(ribbon => ({ ribbon, digits: scoreDigitsBox(image, ribbon) })).filter(found => found.digits);
}

// From samples across the recording, the place most of them agree on. `samples` is [{ time, boards }]
// in time order. Returns the digits box as fractions of the picture and the first time it was seen there.
export function chooseScoreBox(samples, picture) {
  const groups = [];
  for (const { time, boards } of samples) for (const { digits } of boards) {
    const group = groups.find(g => overlap(g.box, digits) > 0.45);
    if (group) group.seen.push({ time, digits }); else groups.push({ box: digits, seen: [{ time, digits }] });
  }
  // A broadcast can move its scoreboard at half-time. Of the places seen often enough, take the one seen
  // first: the tracker follows the graphic from there.
  const sightings = groups.reduce((sum, g) => sum + g.seen.length, 0);
  const best = groups.filter(g => g.seen.length >= Math.max(4, sightings * 0.15)).sort((a, b) => a.seen[0].time - b.seen[0].time)[0];
  if (!best) return;
  const median = key => best.seen.map(s => s.digits[key]).sort((a, b) => a - b)[Math.floor(best.seen.length / 2)];
  const box = { x: median('x'), y: median('y'), width: median('width'), height: median('height') };
  return {
    x: box.x / picture.width, y: box.y / picture.height, w: box.width / picture.width, h: box.height / picture.height,
    time: best.seen[0].time, seen: best.seen.length, of: samples.length, pixels: box,
  };
}
