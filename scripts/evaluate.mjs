import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const candidateKinds = new Set(['score-change', 'possible-goal', 'chance', 'crowd', 'replay', 'manual']);
const usage = 'Usage: node scripts/evaluate.mjs review.json reference.json [candidate-kind | --shortlist]';

function validateKind(kind, field) {
  if (!candidateKinds.has(kind)) {
    throw new Error(`${field} must be one of ${[...candidateKinds].join(', ')}.`);
  }
}

function checkTime(time, duration, field) {
  if (!Number.isFinite(time) || time < 0 || time > duration) {
    throw new Error(`${field} must be a finite number between 0 and ${duration} seconds.`);
  }
}

export function evaluate(review, reference, candidateKind) {
  const useShortlist = candidateKind === '--shortlist';
  if (!useShortlist && candidateKind !== undefined) validateKind(candidateKind, 'Candidate kind');
  if (!Number.isFinite(review?.duration) || review.duration <= 0 || !Array.isArray(review.events)) {
    throw new Error('Review must contain a positive finite duration and an events array.');
  }
  if (!Array.isArray(reference)) throw new Error('Reference must be an array of actions.');

  const { duration } = review;
  const expectedLength = Math.min(duration, 30);
  if (useShortlist && !Array.isArray(review.shortlist)) throw new Error('This review has no exported shortlist.');
  const rows = useShortlist ? review.shortlist : review.events;
  const clips = rows.flatMap((event, index) => {
    const field = `Review event ${index + 1}`;
    if (!useShortlist) validateKind(event?.kind, `${field} kind`);
    checkTime(event.time, duration, `${field} time`);
    const { start, end } = event.clip ?? {};
    checkTime(start, duration, `${field} clip start`);
    checkTime(end, duration, `${field} clip end`);
    if (end <= start || Math.abs(end - start - expectedLength) > 0.000001) {
      throw new Error(`${field} clip must have a ${expectedLength}-second window.`);
    }
    if (event.time < start || event.time > end) {
      throw new Error(`${field} time must be inside its clip window.`);
    }
    return useShortlist || candidateKind === undefined || event.kind === candidateKind ? [{ start, end }] : [];
  });

  const actions = reference.map((action, index) => {
    const field = `Reference action ${index + 1}`;
    checkTime(action?.time, duration, `${field} time`);
    if (typeof action.label !== 'string' || !action.label.trim()) {
      throw new Error(`${field} label must be a nonempty string.`);
    }
    return { time: action.time, label: action.label };
  });

  const coverage = actions.map(() => 0);
  let clipsContainingNoReference = 0;
  let firstCompleteAt = actions.length === 0 ? 0 : null;
  for (const [clipIndex, { start, end }] of clips.entries()) {
    let containedAction = false;
    for (const [index, action] of actions.entries()) {
      if (action.time >= start && action.time < end) {
        coverage[index] += 1;
        containedAction = true;
      }
    }
    if (!containedAction) clipsContainingNoReference += 1;
    if (useShortlist && firstCompleteAt === null && coverage.every(count => count > 0)) firstCompleteAt = clipIndex + 1;
  }

  const missed = actions.filter((_, index) => coverage[index] === 0);
  return {
    candidateKind: useShortlist ? null : candidateKind ?? null,
    ...(useShortlist ? { queue: 'shortlist', clipsToCoverAll: firstCompleteAt } : {}),
    totalCandidates: clips.length,
    clipsContainingNoReference,
    referenceActionsFound: actions.length - missed.length,
    referenceActionsTotal: actions.length,
    referenceActionsMissed: missed.length,
    duplicateCoverage: coverage.reduce((total, count) => total + Math.max(0, count - 1), 0),
    missed,
  };
}

async function readJson(filename, field) {
  try {
    return JSON.parse(await readFile(filename, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read ${field} JSON from ${filename}. ${error.message}`);
  }
}

async function main(args) {
  if (args.length < 2 || args.length > 3) throw new Error(usage);
  const [reviewPath, referencePath, candidateKind] = args;
  if (candidateKind !== '--shortlist' && candidateKind !== undefined) validateKind(candidateKind, 'Candidate kind');
  const [review, reference] = await Promise.all([
    readJson(reviewPath, 'review'),
    readJson(referencePath, 'reference'),
  ]);
  console.log(JSON.stringify(evaluate(review, reference, candidateKind), null, 2));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
