import test from 'node:test';
import assert from 'node:assert/strict';
import { createGraphicReader, glyphDifference, trackGraphicScore } from '../src/score-graphic.js';

const geometry = { width: 210, height: 84, x: 80, y: 26, w: 45, h: 23 };
const zero = ['01110', '11011', '11011', '11011', '11011', '11011', '01110'];
const three = ['11110', '00011', '00011', '01110', '00011', '00011', '11110'];
const leftLetter = ['11100', '10010', '10010', '11100', '10010', '10010', '10001'];
const rightLetter = ['01111', '10000', '10000', '10111', '10001', '10001', '01110'];

function graphic(dx = 0, dy = 0, right = zero) {
  const frame = new Uint8Array(geometry.width * geometry.height).fill(40);
  const x = geometry.x + dx,
    y = geometry.y + dy;
  for (let row = y; row < y + geometry.h; row++) {
    frame.fill(235, row * geometry.width + x - 42, row * geometry.width + x + geometry.w + 42);
  }
  function paint(shape, left) {
    shape.forEach((row, j) =>
      [...row].forEach((bit, i) => {
        if (bit === '0') return;
        const at = (y + 5 + j * 2) * geometry.width + x + left + i * 2;
        frame.fill(15, at, at + 2);
        frame.fill(15, at + geometry.width, at + geometry.width + 2);
      }),
    );
  }
  paint(leftLetter, -30);
  paint(rightLetter, -16);
  paint(zero, 6);
  paint(right, 29);
  paint(rightLetter, 48);
  paint(leftLetter, 64);
  return frame;
}

test('finds the selected score after a graphic moves and reads each digit separately', () => {
  const initial = graphic();
  const read = createGraphicReader(initial, geometry, true);
  const original = read(initial);
  const moved = read(graphic(19, 8, three));
  assert.ok(moved);
  assert.ok(Math.abs(moved.position.x - (geometry.x + 19)) < 2);
  assert.ok(Math.abs(moved.position.y - (geometry.y + 8)) < 2);
  assert.ok(glyphDifference(original.digits[0], moved.digits[0]) < 0.16);
  assert.ok(glyphDifference(original.digits[1], moved.digits[1]) > 0.22);
  assert.equal(read(new Uint8Array(initial.length).fill(96)), undefined);
});

test('only a sustained change on one side dates a goal, and earlier scores do not repeat it', () => {
  const glyph = (value) => ({ shape: Array(30).fill(value), aspect: 0.6 });
  const zero = glyph(0),
    one = glyph(0.7),
    another = glyph(0.35);
  const initial = [zero, zero],
    changed = [zero, one],
    observe = trackGraphicScore(initial, 0);
  assert.equal(observe(changed, 4), undefined);
  assert.equal(observe(initial, 8), undefined);
  assert.equal(observe(changed, 12), undefined);
  assert.equal(observe(changed, 16), undefined);
  const event = observe(changed, 20);
  assert.equal(event.time, 6);
  assert.deepEqual(event.evidence, {
    firstChangedAt: 12,
    previousSeenAt: 8,
    confirmedAt: 20,
    estimatedActionAt: 6,
    changedSide: 'right',
  });
  for (const t of [24, 28, 32]) assert.equal(observe(initial, t), undefined);
  for (const t of [36, 40, 44]) assert.equal(observe(changed, t), undefined);
  for (const t of [110, 114, 118]) assert.equal(observe([another, one], t), undefined);
});

test('a static region without usable landmarks falls back to the fixed crop reader', () => {
  const frame = new Uint8Array(geometry.width * geometry.height).fill(40);
  assert.equal(createGraphicReader(frame, geometry, true), undefined);
});

test('can calibrate at the picture edge with lettering on only the visible side', () => {
  const width = geometry.x + geometry.w;
  const edge = { ...geometry, width };
  function atRightEdge(source) {
    const frame = new Uint8Array(width * edge.height);
    for (let row = 0; row < edge.height; row++) {
      frame.set(source.subarray(row * geometry.width, row * geometry.width + width), row * width);
    }
    return frame;
  }
  const reference = atRightEdge(graphic());
  const read = createGraphicReader(reference, edge, true);
  const initial = read(reference);
  const moved = read(atRightEdge(graphic(-12, 2, three)));
  assert.ok(initial && moved);
  assert.equal(moved.position.x, edge.x - 12);
  assert.ok(glyphDifference(initial.digits[1], moved.digits[1]) > 0.22);
  assert.equal(read(reference.subarray(1)), undefined);
});

test('a cropped-away flank cannot masquerade as lettering wrapped onto the next scanline', () => {
  const reference = graphic();
  const read = createGraphicReader(reference, geometry, true);
  const movedBeyondRightEdge = new Uint8Array(reference.length).fill(40);
  const shift = 64;
  // A linear shift leaves the digit rectangle in frame but moves a flank
  // letter beyond the right border, wrapping its residual pixels to the left.
  movedBeyondRightEdge.set(reference.subarray(0, reference.length - shift), shift);
  const result = read(movedBeyondRightEdge);
  assert.ok(!result || result.position.x !== geometry.x + shift);
});
