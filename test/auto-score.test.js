import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseScoreBox, findRibbons, scoreDigitsBox, scoreboardsIn } from '../src/auto-score.js';

const W = 1280, H = 720;
function picture() {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([52, 118, 48, 255], i * 4);
  return { width: W, height: H, data };
}
function fill(image, x, y, w, h, [r, g, b]) {
  for (let py = y; py < y + h; py++) for (let px = x; px < x + w; px++) image.data.set([r, g, b, 255], (py * image.width + px) * 4);
}
// A light ribbon reading name, total, total, name. Glyphs are plain dark blocks; `dash` draws a short one between the totals.
function scoreboard(image, x, y, { width = 180, height = 34, dash = false, names = 3 } = {}) {
  fill(image, x, y, width, height, [226, 228, 230]);
  const top = y + 9, glyph = 16, wide = 11, gap = 4;
  const block = (gx) => fill(image, gx, top, wide, glyph, [28, 30, 34]);
  for (let i = 0; i < names; i++) block(x + 12 + i * (wide + gap));
  for (let i = 0; i < names; i++) block(x + width - 12 - wide - i * (wide + gap));
  const centre = x + width / 2, left = Math.round(centre - 8 - wide), right = Math.round(centre + 8);
  block(left); block(right);
  if (dash) fill(image, Math.round(centre - 3), top + 7, 6, 3, [28, 30, 34]);
  return { left, right, top, glyph, wide };
}

test('finds a scoreboard in the top band and boxes its two totals, not the names', () => {
  const image = picture();
  const drawn = scoreboard(image, 219, 81, { dash: true });
  const [ribbon] = findRibbons(image);
  assert.ok(ribbon, 'a ribbon is found');
  assert.ok(Math.abs(ribbon.x - 219) <= 3 && Math.abs(ribbon.y - 81) <= 3 && Math.abs(ribbon.width - 180) <= 6);
  const box = scoreDigitsBox(image, ribbon);
  assert.ok(box.x <= drawn.left && box.x >= drawn.left - drawn.wide, 'a little plain ribbon to the left of the first total');
  assert.ok(box.x + box.width >= drawn.right + drawn.wide && box.x + box.width <= drawn.right + 2 * drawn.wide);
  assert.ok(box.y <= drawn.top && box.y + box.height >= drawn.top + drawn.glyph);
  assert.ok(box.x > 219 + 12 + 3 * 15 - 4, 'the left name is outside the box');
});

test('finds it in the bottom band and at either side as well', () => {
  for (const [x, y] of [[129, 640], [40, 330], [1060, 300]]) {
    const image = picture();
    scoreboard(image, x, y);
    const boards = scoreboardsIn(image);
    assert.equal(boards.length, 1, `at ${x},${y}`);
    assert.ok(Math.abs(boards[0].ribbon.x - x) <= 3 && Math.abs(boards[0].ribbon.y - y) <= 3);
  }
});

test('a plain picture, and a light panel that does not read as names and totals, give nothing', () => {
  assert.deepEqual(scoreboardsIn(picture()), []);
  const panel = picture();
  fill(panel, 219, 81, 180, 34, [226, 228, 230]);
  assert.deepEqual(scoreboardsIn(panel), []);
  const caption = picture();
  fill(caption, 219, 81, 180, 34, [226, 228, 230]);
  for (let i = 0; i < 10; i++) fill(caption, 227 + i * 17, 90, 12, 16, [28, 30, 34]);
  assert.deepEqual(scoreboardsIn(caption).filter(found => found.digits.width > 90), [], 'a line of lettering is not boxed whole');
});

test('the place is chosen across samples: seen often enough, and the earliest when the board moves', () => {
  const at = (x, y) => ({ ribbon: {}, digits: { x, y, width: 46, height: 22 } });
  const sample = (time, ...boards) => ({ time, boards });
  const size = { width: W, height: H };
  assert.equal(chooseScoreBox([sample(10), sample(20, at(278, 85)), sample(30, at(278, 85)), sample(40)], size), undefined, 'two sightings are not enough');
  const steady = chooseScoreBox([sample(100), sample(200, at(278, 85)), sample(300, at(279, 85)), sample(400, at(278, 86)), sample(500, at(278, 85)), sample(600, at(700, 400))], size);
  assert.equal(steady.time, 200);
  assert.equal(steady.seen, 4);
  assert.ok(Math.abs(steady.x - 278 / W) < 0.002 && Math.abs(steady.w - 46 / W) < 0.001);
  const first = [200, 300, 400, 500].map(t => sample(t, at(278, 85))), second = [600, 700, 800, 900, 1000, 1100].map(t => sample(t, at(310, 120)));
  assert.equal(chooseScoreBox([...first, ...second], size).pixels.x, 278, 'the first-half position, though the second has more sightings');
});
