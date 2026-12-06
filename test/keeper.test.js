import assert from 'node:assert/strict';
import test from 'node:test';
import { detectKeeperInterventions, goalFrameNear, observeKeeperFrame, scanKeeperSaves } from '../src/keeper.js';

function framesWithSmother(continuation = false) {
  return Array.from({ length: 18 }, (_, index) => {
    const components = [{ x: index * 6 + 290, y: 190, w: index < 7 ? 16 : 23, h: 20, area: 195 }];
    if (index <= 8 || continuation) {
      components.push({ x: 399 - index * 5, y: 199, w: 5, h: 4, area: 15 });
    }
    return { time: index * 0.08, components };
  });
}

test('tracks the incoming ball disappearing by a lowering keeper', () => {
  const interventions = detectKeeperInterventions(framesWithSmother());
  assert.equal(interventions.length, 1);
  assert.match(interventions[0].method, /disappears as keeper lowers/);
  assert.match(interventions[0].palette, /Fluorescent yellow/);
  assert.ok(interventions[0].ballPath.length >= 4);
});

test('a continuing ball or multiple nearby kit matches do not establish a stop', () => {
  assert.deepEqual(detectKeeperInterventions(framesWithSmother(true)), []);
  const crowded = framesWithSmother();
  for (const frame of crowded) {
    frame.components.push({ x: 490, y: 290, w: 16, h: 20, area: 195 }, { x: 90, y: 195, w: 16, h: 20, area: 195 });
  }
  assert.deepEqual(detectKeeperInterventions(crowded), []);
});

test('checks goal frame lines and uses separate small and large colour components', () => {
  const width = 350, height = 200;
  const pixels = new Uint8Array(width * height * 4);
  function paint(x, y, color) {
    pixels.set(color, 4 * (y * width + x));
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) paint(x, y, [70, 100, 35, 255]);
  }
  const body = { x: 220, y: 122 };
  assert.equal(goalFrameNear(pixels, width, height, body), undefined);
  for (let y = 58; y <= 108; y++) {
    paint(70, y, [210, 210, 210, 255]);
    if (y >= 70) paint(215, y, [210, 210, 210, 255]);
  }
  for (let x = 70; x <= 215; x++) paint(x, Math.round(58 + (x - 70) * 12 / 145), [210, 210, 210, 255]);
  const goal = goalFrameNear(pixels, width, height, body);
  assert.equal(goal.leftPost.x, 70);
  assert.equal(goal.rightPost.x, 215);
  for (let y = 115; y < 132; y++) {
    for (let x = 216; x < 225; x++) paint(x, y, [210, 220, 48, 255]);
  }
  for (let y = 133; y < 137; y++) {
    for (let x = 259; x < 263; x++) paint(x, y, [210, 220, 48, 255]);
  }
  assert.deepEqual(observeKeeperFrame(pixels, width, height).map((item) => item.area), [153, 16]);
});

test('a replay marker by itself never opens a keeper scan window', async () => {
  assert.deepEqual(await scanKeeperSaves(undefined, [{ kind: 'replay', time: 52 }]), []);
});
