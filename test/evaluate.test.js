import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { evaluate } from '../scripts/evaluate.mjs';

const review = {
  duration: 120,
  events: [
    { kind: 'score-change', time: 12, clip: { start: 0, end: 30 } },
    { kind: 'chance', time: 22, clip: { start: 4, end: 34 } },
    { kind: 'crowd', time: 105, clip: { start: 90, end: 120 } },
  ],
};

const reference = [
  { time: 0, label: 'First action' },
  { time: 11, label: 'Goal' },
  { time: 30, label: 'Save' },
  { time: 34, label: 'Missed at end' },
  { time: 120, label: 'Source end' },
];

test('counts distinct reference actions and flags repeat coverage and empty clips', () => {
  assert.deepEqual(evaluate(review, reference), {
    candidateKind: null,
    totalCandidates: 3,
    clipsContainingNoReference: 1,
    referenceActionsFound: 3,
    referenceActionsTotal: 5,
    referenceActionsMissed: 2,
    duplicateCoverage: 1,
    missed: reference.slice(3),
  });
});

test('filters candidates by kind and excludes an action exactly at clip end', () => {
  assert.deepEqual(evaluate(review, reference, 'score-change'), {
    candidateKind: 'score-change',
    totalCandidates: 1,
    clipsContainingNoReference: 0,
    referenceActionsFound: 2,
    referenceActionsTotal: 5,
    referenceActionsMissed: 3,
    duplicateCoverage: 0,
    missed: reference.slice(2),
  });
});

test('handles a short source and a kind with no matching candidates', () => {
  const short = { duration: 8.5, events: [{ kind: 'manual', time: 8.5, clip: { start: 0, end: 8.5 } }] };
  const actions = [{ time: 8, label: 'Goal' }];
  assert.equal(evaluate(short, actions).referenceActionsFound, 1);
  assert.equal(evaluate(short, actions, 'chance').totalCandidates, 0);
  assert.equal(evaluate(short, [], 'manual').clipsContainingNoReference, 1);
});

test('rejects invalid ranges, numeric types, labels and candidate kind', () => {
  const malformedReview = (event) => ({ duration: 100, events: [event] });
  const malformedEvent = (fields) => ({ ...review.events[0], ...fields });
  assert.throws(() => evaluate({ duration: Infinity }, []), /positive finite duration/);
  assert.throws(() => evaluate(review, {}), /array of actions/);
  assert.throws(() => evaluate(review, [], 'unknown'), /Candidate kind/);
  assert.throws(() => evaluate(review, [{ time: '0', label: 'Goal' }]), /Reference action 1 time/);
  assert.throws(() => evaluate(review, [{ time: -1, label: 'Goal' }]), /Reference action 1 time/);
  assert.throws(() => evaluate(review, [{ time: 121, label: 'Goal' }]), /Reference action 1 time/);
  assert.throws(() => evaluate(review, [{ time: 0, label: ' ' }]), /nonempty string/);
  assert.throws(() => evaluate(malformedReview(malformedEvent({ time: 100 })), []), /inside its clip/);
  assert.throws(() => evaluate(malformedReview(malformedEvent({ clip: { start: 5, end: 3 } })), []), /30-second/);
  assert.throws(() => evaluate(malformedReview(malformedEvent({ clip: { start: 85, end: 115 } })), []), /clip end/);
  assert.throws(() => evaluate(malformedReview(malformedEvent({ clip: { start: 0, end: 20 } })), []), /30-second/);
});

test('CLI reads local JSON and reports malformed input and arguments', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'motd-evaluate-'));
  try {
    const cli = fileURLToPath(new URL('../scripts/evaluate.mjs', import.meta.url));
    const reviewPath = join(dir, 'review.json');
    const referencePath = join(dir, 'reference.json');
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    await writeFile(reviewPath, JSON.stringify(review));
    await writeFile(referencePath, JSON.stringify(reference));

    const result = run(reviewPath, referencePath, 'score-change');
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), evaluate(review, reference, 'score-change'));
    assert.match(run(reviewPath).stderr, /Usage:/);
    assert.match(run(reviewPath, referencePath, 'crowd', 'manual').stderr, /Usage:/);
    assert.match(run(reviewPath, referencePath, 'unknown').stderr, /Candidate kind/);

    await writeFile(referencePath, '{');
    const invalid = run(reviewPath, referencePath);
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /Could not read reference JSON/);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('shortlist coverage uses the actual displayed order and counts combined actions once', () => {
  const shortlist = [review.events[2], review.events[0], review.events[1]];
  const report = evaluate({ ...review, shortlist }, reference.slice(0, 2), '--shortlist');
  assert.equal(report.totalCandidates, 3);
  assert.equal(report.clipsToCoverAll, 2);
  assert.equal(evaluate({ ...review, shortlist }, reference, '--shortlist').clipsToCoverAll, null);
  assert.throws(() => evaluate(review, reference, '--shortlist'), /no exported shortlist/);
});
