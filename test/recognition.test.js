import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeMatch, audioCandidates, captionCandidates, parseCaptions, rankCandidates } from '../src/recognition.js';

test('reads time-aligned SRT and VTT cues and ignores VTT notes', () => {
  assert.deepEqual(parseCaptions('\uFEFF1\r\n01:03:01,250 --> 01:03:03,000\r\n<i>It’s</i> in!\r\n'), [
    { start: 3781.25, end: 3783, body: "It's in!" },
  ]);
  assert.deepEqual(parseCaptions(`WEBVTT

NOTE Suppressed example
00:01.100 --> 00:02.100
What a chance!

second cue
02:03.050 --> 02:04.600 align:start
<v Commentator>What a<br>save &amp; reaction!

02:06.000 --> 02:05.000
Negative duration
`), [{ start: 123.05, end: 124.6, body: 'What a save & reaction!' }]);
});

test('positive commentary finds possible goals and chances while screening previews, reversals and replays', () => {
  const cues = [
    { start: 5, end: 6, body: 'He scores to make it one-nil.' },
    { start: 8, end: 9, body: 'Goal kick to the visitors.' },
    { start: 14, end: 15, body: 'What a save!' },
    { start: 19, end: 20, body: 'Could he score? No goal.' },
    { start: 30, end: 32, body: 'It’s a goal!' },
    { start: 33, end: 34, body: 'The goal has been ruled out.' },
    { start: 50, end: 51, body: 'Let’s see it again on the replay.' },
    { start: 54, end: 55, body: 'He scores!' },
    { start: 80, end: 81, body: 'Goal?' },
  ].map((cue) => ({ ...cue, body: cue.body.replaceAll('’', "'") }));
  assert.deepEqual(captionCandidates(cues).map(({ time, kind }) => [time, kind]), [
    [5, 'possible-goal'], [14, 'chance'], [30, 'chance'],
  ]);
});

test('recognises direct finishes and new scorelines in live commentary', () => {
  const calls = [
    'A cross from the left. Shot, goal.',
    'The visitors take a two-nil lead in the first half.',
    'The substitute knocks it in from 20 yards.',
    'The striker makes it 3–1.',
    'Early lead for the visitors.',
    'In the previous match the visitors took the shot, goal.',
    'If the winger knocks it in from 20 yards, the crowd will erupt.',
    'If the visitors take a two-nil lead, the shape changes.',
    'The striker did not tap it in.',
    'Shot, goal kick given.',
    'Another look at the chance on replay.',
    'Shot, goal.',
  ];
  const cues = calls.map((body, index) => ({ body, start: index * 10, end: index * 10 + 5 }));
  assert.deepEqual(captionCandidates(cues).map(({ time, kind }) => [time, kind]), [
    [0, 'possible-goal'], [10, 'possible-goal'], [20, 'possible-goal'], [30, 'possible-goal'],
  ]);
});

test('uses relative rises, leaves steady loud audio alone and reaches the end of a two-hour timeline', () => {
  const frames = Array.from({ length: 14_400 }, (_, index) => {
    const time = index * 0.5;
    const baseline = time < 3500 ? -45 : -28;
    const reaction = (time >= 30 && time < 34) || (time >= 7110 && time < 7115);
    return { time, db: reaction ? baseline + 11 : baseline };
  });
  const candidates = audioCandidates(frames);
  assert.ok(candidates.some(({ time }) => time === 30));
  assert.ok(candidates.some(({ time }) => time === 7110));
  assert.ok(candidates.every(({ kind, source }) => kind === 'crowd' && source === 'audio'));
  assert.deepEqual(audioCandidates(frames.map(({ time }) => ({ time, db: -18 }))), []);
});

test('an isolated short spike is insufficient, but a one-second sharp rise can be reviewed', () => {
  const frames = Array.from({ length: 60 }, (_, index) => ({
    time: index / 2,
    db: [20, 40, 41].includes(index) ? -15 : -35,
  }));
  assert.deepEqual(audioCandidates(frames).map(({ time, evidence }) => [time, evidence.audio.profile]), [[20, 'sharp']]);
});

test('combines overlapping evidence, deduplicates rolling captions and preserves nearby chances', () => {
  const frames = Array.from({ length: 160 }, (_, index) => ({
    time: index / 2,
    db: (index >= 60 && index < 68) || (index >= 120 && index < 127) ? -14 : -35,
  }));
  const commentary = captionCandidates([
    { start: 31, end: 32, body: 'He scores!' },
    { start: 32, end: 33, body: 'He scores!' },
    { start: 33, end: 34, body: 'What a save!' },
  ]);
  const candidates = rankCandidates(audioCandidates(frames), commentary);
  assert.deepEqual(candidates.map(({ time, kind, source }) => [time, kind, source]), [
    [31, 'possible-goal', 'audio+caption'], [33, 'chance', 'audio+caption'], [60, 'crowd', 'audio'],
  ]);
  assert.equal(candidates[0].evidence.audio.start, 30);
  assert.equal(candidates[0].evidence.caption.start, 31);
});

test('limits loud recordings to a deterministic number of review points', () => {
  const frames = Array.from({ length: 2400 }, (_, index) => ({
    time: index / 2,
    db: index % 52 < 7 ? (index < 1200 ? -15 : -23) : -35,
  }));
  const audio = audioCandidates(frames);
  assert.ok(audio.length > 18);
  const ranked = rankCandidates(audio, []);
  assert.equal(ranked.length, 18);
  assert.ok(ranked.at(-1).time >= 1050, 'earlier, louder events should leave room for late events');
  assert.deepEqual(rankCandidates([...audio].reverse(), []), ranked);
});

function localWavRecording() {
  const sampleRate = 8000;
  const frames = 25 * sampleRate;
  const wav = Buffer.alloc(44 + frames * 2);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(sampleRate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(wav.length - 44, 40);
  for (let index = 0; index < frames; index += 1) {
    const time = index / sampleRate;
    const volume = time >= 10 && time < 14 ? 7000 : 600;
    wav.writeInt16LE(Math.round(Math.sin(2 * Math.PI * 220 * time) * volume), 44 + index * 2);
  }
  return new Blob([wav], { type: 'audio/wav' });
}

test('streams and decodes a local file through Mediabunny and reports completion', async () => {
  const progress = [];
  const candidates = await analyzeMatch(localWavRecording(), { onProgress: (fraction) => progress.push(fraction) });
  assert.equal(candidates.length, 1);
  const { time, source } = candidates[0];
  assert.ok(Math.abs(time - 10) <= 0.5);
  assert.equal(source, 'audio');
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 1);
});

test('uses the player duration to report scan progress without limiting the scan', async (context) => {
  let clock = 0;
  context.mock.method(performance, 'now', () => { clock += 100; return clock; });
  const progress = [];
  const recording = localWavRecording();
  const candidates = await analyzeMatch(recording, { duration: 50, onProgress: (fraction) => progress.push(fraction) });
  assert.ok(progress.length > 2);
  assert.ok(progress.at(-2) <= 0.5);
  assert.equal(progress.at(-1), 1);
  const withShortHint = await analyzeMatch(recording, { duration: 2 });
  assert.deepEqual(withShortHint, candidates);
});

test('rejects malformed captions and aborts before touching the media', async () => {
  await assert.rejects(analyzeMatch(localWavRecording(), { captionText: 'something untimed' }), /No timed cues/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(analyzeMatch(null, { signal: controller.signal }), { name: 'AbortError' });
});

test('reports caption fallback for audio that cannot be opened', async () => {
  const captionText = 'WEBVTT\n\n00:10.000 --> 00:12.000\nWhat a chance!';
  let complete;
  const candidates = await analyzeMatch(new Blob(['unreadable audio']), {
    captionText,
    onProgress(fraction, status) { if (fraction === 1) complete = status; },
  });
  assert.deepEqual(complete, { audioScanned: false });
  assert.deepEqual(candidates.map(({ time, kind, source }) => [time, kind, source]), [[10, 'chance', 'caption']]);
});
