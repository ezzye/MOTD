import { scanReplays, mergeReplayCandidates, createReplayFrameMatcher } from './replays.js';
import { annotateGraphicPresence, markUnchangedScore } from './graphic-presence.js';
import { mergeClosePlayCandidates } from './close-play.js';
import { markRetrospectiveCalls } from './commentary-context.js';
import { buildShortlist, classifySuggestion } from './shortlist.js';
import { scanKeeperSaves } from './keeper.js';
import { MatchCapture } from './recorder.js';
import { recogniseReboundSaves, mergeReboundSaves } from './rebounds.js';
import { analyzeMatch, parseCaptions } from './recognition.js';
import { clipWindow, exportClip, supercutWindows, exportSupercut } from './clips.js';
import { scanScoreboard, combineCandidates, findScoreBox } from './scoreboard.js';

const $ = (id) => document.getElementById(id);
const pageSource = '<!doctype html>\n' + document.documentElement.outerHTML;
const player = $('reviewVideo'),
  live = $('capturePreview');
let file,
  fileURL,
  moments = [],
  shortlist = [],
  showAll = false,
  calibration,
  replayFrame,
  task,
  previewEnd,
  target,
  capture,
  capturePhase = 'idle';
let selection, pointer, cropFrame;
let inlineVideo, supercutCache;
function stopInline() {
  inlineVideo?.pause();
  inlineVideo?.parentElement.remove();
  inlineVideo = null;
}
function showInline(container, url, windows, label) {
  stopInline();
  player.pause();
  previewEnd = null;
  const panel = document.createElement('div');
  panel.className = 'inlinePreview';
  const caption = document.createElement('p');
  caption.textContent = label;
  const video = document.createElement('video');
  inlineVideo = video;
  video.controls = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.setAttribute('aria-label', label);
  let index = 0;
  video.onloadedmetadata = () => { video.currentTime = windows[0].start; void video.play().catch(e => status(alertError(e), true)); };
  video.ontimeupdate = () => {
    if (video.currentTime >= windows[index].end) {
      if (++index < windows.length) video.currentTime = windows[index].start;
      else { video.pause(); index = 0; video.currentTime = windows[0].start; }
    }
  };
  panel.append(caption, video, button('Close preview', stopInline));
  container.hidden = false;
  container.append(panel);
  video.src = url;
  panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function selectedWindows() {
  if (!usable()) return [];
  const windows = moments.filter(event => event.includeInSupercut)
    .map(event => event.supercutClip || suggestionRow(event).clip);
  return supercutWindows(windows, player.duration);
}
function syncSupercut() {
  const windows = selectedWindows();
  const seconds = windows.reduce((sum, w) => sum + w.end - w.start, 0);
  $('supercutSummary').textContent = windows.length
    ? windows.length + ' continuous passage' + (windows.length === 1 ? '' : 's') + ' · ' + seconds.toFixed(1) + ' seconds · chronological, no repeated overlap.'
    : 'No clips selected.';
  for (const id of ['previewSupercut', 'exportSupercut']) $(id).disabled = !!task || busyCapture() || !windows.length;
  for (const id of ['selectQueue', 'clearSelection']) $(id).disabled = !!task || busyCapture() || !moments.length;
}
const kinds = {
  crowd: 'Crowd reaction',
  'possible-goal': 'Possible goal',
  'score-change': 'Possible goal (score change)',
  chance: 'Possible chance',
  replay: 'Broadcast replay',
  manual: 'Marked moment',
};
const clipTypeNames = { goal: 'Goal', save: 'Save', 'near-miss': 'Near miss' };
function time(sec) {
  const s = Math.floor(Math.max(0, sec || 0));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}
function status(text, error = false, el = $('progress')) {
  el.textContent = text;
  el.dataset.error = String(error);
}
function alertError(e) {
  return e.name === 'AbortError' ? 'Cancelled.' : e.message || String(e);
}
function download(blob, filename) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function button(label, click) {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = click;
  return b;
}
function showPanel(edit) {
  $('editor').hidden = !edit;
  $('recorder').hidden = edit;
  $('editTab').setAttribute('aria-pressed', String(edit));
  $('recordTab').setAttribute('aria-pressed', String(!edit));
}
$('editTab').onclick = () => showPanel(true);
$('recordTab').onclick = () => showPanel(false);
function busyCapture() {
  return ['opening', 'recording', 'saving'].includes(capturePhase);
}
function usable() {
  return file && Number.isFinite(player.duration) && player.duration > 0;
}
function sync() {
  const busy = !!task || busyCapture(),
    ready = usable() && !busy;
  for (const id of [
    'analyze',
    'exportManual',
    'addManual',
    'useTime',
    'replayBack',
    'replayForward',
    'setReplay',
    'clearReplay',
    'setScore',
    'clearScore',
    'manualTime',
  ])
    $(id).disabled = !ready;
  $('saveReview').disabled = busy || !moments.length;
  $('sourceFile').disabled = busy;
  $('captions').disabled = busy;
  $('cancel').hidden = !task;
  $('bar').hidden = !task;
  $('clearScore').hidden = !calibration;
  $('clearReplay').hidden = !replayFrame;
  for (const el of $('candidates').querySelectorAll('select,button,input'))
    el.disabled = !ready;
  syncSupercut();
  const canRecord =
    !!window.showSaveFilePicker &&
    !!navigator.mediaDevices?.getDisplayMedia &&
    !!MatchCapture.supportedMime();
  $('chooseFile').disabled = !canRecord || busy || capturePhase === 'choosing';
  $('start').disabled =
    !canRecord || busy || !target || capturePhase === 'choosing';
  $('stop').hidden = !['recording', 'saving'].includes(capturePhase);
  $('stop').disabled = capturePhase !== 'recording';
  if (!canRecord)
    status(
      'Tab recording requires desktop Chrome with a local file picker and H.264/AAC recording support.',
      true,
      $('recordStatus'),
    );
}
function prediction(event) {
  if (event.outcome === 'save') return 'Possible save';
  if (event.outcome === 'near-miss') return 'Possible near miss';
  return kinds[event.kind] || event.kind;
}
function predictionLabels(events) {
  return [...new Set(events.map(prediction))];
}
function suggestionRow(event) {
  const clip = clipWindow(event.time, player.duration);
  return { time: event.time, clip, events: [event], ...classifySuggestion(event, clip) };
}
function typeName(row, type) {
  if (type === 'save') {
    const stops = row.typeEvidence.filter(item => item.type === 'save').length;
    if (stops === 2) return 'Double save';
    if (stops > 2) return stops + ' saves';
  }
  return clipTypeNames[type];
}
function reviewControl(item, row) {
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Review ' + prediction(item) + ' at ' + time(item.time));
  for (const [value, label] of [
    ['', 'Unreviewed'], ['goal', 'Goal'], ['chance', 'Big chance'], ['save', 'Save'],
    ['near-miss', 'Near miss'], ['other', 'Other moment'], ['false-alarm', 'False alarm'],
  ]) select.add(new Option(label, value));
  select.value = item.review || '';
  select.onchange = () => {
    item.review = select.value;
    item.includeInSupercut = !!select.value && select.value !== 'false-alarm';
    item.supercutClip = { ...row.clip };
    render();
  };
  return select;
}
function sameObservation(previous, current) {
  if (previous.kind !== current.kind) return false;
  const oldStop = previous.evidence?.keeperSequence?.ordinal;
  const newStop = current.evidence?.keeperSequence?.ordinal;
  if ((oldStop ?? 1) !== (newStop ?? 1)) return false;
  const originalTime = current.evidence?.keeper?.candidateTime;
  return Math.abs(previous.time - current.time) < 1 ||
    (originalTime != null && Math.abs(previous.time - originalTime) < 0.01);
}
function render() {
  stopInline();
  shortlist = usable() ? buildShortlist(moments, player.duration) : [];
  const rows = showAll && usable() ? moments.map(suggestionRow) : shortlist;
  $('shortMode').textContent = 'Review queue (' + shortlist.length + ')';
  $('allMode').textContent = 'All suggestions (' + moments.length + ')';
  $('shortMode').setAttribute('aria-pressed', String(!showAll));
  $('allMode').setAttribute('aria-pressed', String(showAll));
  $('resultHint').textContent = showAll
    ? 'Individual suggestions in match order, including crowd reactions and broadcast replays.'
    : !shortlist.length && moments.length
      ? 'No shortlisted clips. Open All suggestions to review lower-confidence leads.'
      : 'Review in the order shown. Nearby actions can share one clip.';
  const list = $('candidates');
  list.replaceChildren();
  for (const [index, row] of rows.entries()) {
    const li = document.createElement('li');
    const info = document.createElement('div');
    const title = document.createElement('b');
    const stamp = document.createElement('time');
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const controls = document.createElement('div');
    const typed = row.primaryType && typeName(row, row.primaryType);
    title.textContent = typed
      ? row.primaryTypeStatus === 'uncertain' ? 'Possible ' + typed.toLowerCase() : typed
      : prediction(row.events[0]);
    stamp.textContent = time(row.typeEvidence[0]?.time ?? row.time);
    summary.textContent = row.events.length === 1 ? 'Evidence and review' : 'Evidence and review (' + row.events.length + ')';
    details.append(summary);
    for (const item of row.typeEvidence) {
      const evidence = document.createElement('p');
      evidence.textContent = `${clipTypeNames[item.type]} · ${time(item.time)} · ${item.reason}`;
      details.append(evidence);
    }
    for (const item of row.events) {
      const entry = document.createElement('div');
      const detail = document.createElement('p');
      detail.textContent = time(item.time) + ' · ' + item.reason;
      if (item.evidence?.retrospective) detail.textContent += ' The commentary refers back to an earlier action.';
      if (item.evidence?.speculative) detail.textContent += ' The commentator is anticipating a possible outcome.';
      if (item.evidence?.scoreGraphicNearby === false) detail.textContent += ' The score graphic was absent around this call.';
      entry.append(detail, reviewControl(item, row));
      details.append(entry);
    }
    if (!showAll) {
      const position = document.createElement('span');
      position.className = 'queuePosition';
      position.textContent = String(index + 1);
      info.append(position);
    }
    info.append(stamp, title);
    if (row.secondaryTypes.length) {
      const secondary = document.createElement('span');
      secondary.className = 'secondaryTypes';
      secondary.textContent = 'Also in this clip ' + row.secondaryTypes.map(type => typeName(row, type)).join(' · ');
      info.append(secondary);
    }
    info.append(details);
    controls.className = 'controls';
    const choose = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = row.events.some(event => event.includeInSupercut);
    checkbox.setAttribute('aria-label', 'Include clip at ' + time(row.time) + ' in supercut');
    checkbox.onchange = () => {
      for (const event of row.events) {
        event.includeInSupercut = checkbox.checked;
        event.supercutClip = { ...row.clip };
      }
      render();
    };
    choose.append(checkbox, 'In supercut');
    controls.append(choose, button('Preview', () => previewClip(row.time, row.lead, li)),
      button('Export MP4', () => void cut(row.time, row.lead, row)));
    li.dataset.start = row.clip.start;
    li.dataset.end = row.clip.end;
    li.dataset.anchor = row.time;
    li.append(info, controls);
    list.append(li);
  }
  sync();
}
$('shortMode').onclick = () => { showAll = false; render(); };
$('allMode').onclick = () => { showAll = true; render(); };
function resetScore() {
  calibration = undefined;
  $('scoreHint').textContent =
    'Found automatically when you scan. To choose it yourself, pause early with the score visible.';
  sync();
}
function resetReplay() {
  replayFrame = undefined;
  $('replayHint').textContent = 'Pause on the full-screen graphic that introduces a replay.';
  sync();
}
$('setReplay').onclick = () => {
  player.pause();
  previewEnd = null;
  if (player.seeking || player.readyState < 2) {
    $('replayHint').textContent = 'Wait for the paused picture to appear before choosing it.';
    return;
  }
  try {
    const preview = document.createElement('canvas');
    preview.width = 64;
    preview.height = 36;
    const ctx = preview.getContext('2d');
    ctx.drawImage(player, 0, 0, 64, 36);
    createReplayFrameMatcher(ctx.getImageData(0, 0, 64, 36).data);
  } catch (error) {
    $('replayHint').textContent = alertError(error);
    return;
  }
  replayFrame = { time: player.currentTime };
  $('replayHint').textContent = 'Using the graphic at ' + time(replayFrame.time) + '.';
  sync();
};
$('clearReplay').onclick = resetReplay;
for (const [id, delta] of [['replayBack', -0.1], ['replayForward', 0.1]]) {
  $(id).onclick = () => {
    player.pause();
    previewEnd = null;
    player.currentTime = Math.max(0, Math.min(player.duration, player.currentTime + delta));
  };
}
function loadFile(next) {
  if (!next) return;
  stopInline();
  if (supercutCache) URL.revokeObjectURL(supercutCache.url);
  supercutCache = undefined;
  player.pause();
  previewEnd = null;
  player.removeAttribute('src');
  if (fileURL) URL.revokeObjectURL(fileURL);
  file = next;
  fileURL = URL.createObjectURL(next);
  moments = [];
  showAll = false;
  resetScore();
  resetReplay();
  $('manualTime').value = '0';
  $('captions').value = '';
  $('duration').textContent = '—';
  $('filename').textContent = next.name;
  $('editorEmpty').hidden = true;
  status('Reading recording…');
  player.src = fileURL;
  render();
}
$('sourceFile').onchange = (e) => {
  loadFile(e.target.files[0]);
  e.target.value = '';
};
player.onloadedmetadata = () => {
  if (usable()) {
    status('Ready to find moments or cut a clip.');
    $('duration').textContent = time(player.duration);
    $('manualTime').max = player.duration;
  } else
    status(
      'The browser could not read a finite duration. Open a seekable MP4 recording.',
      true,
    );
  sync();
};
player.onerror = () => {
  if (file) {
    status(
      'Chrome could not play this recording. Choose a playable local video with sound.',
      true,
    );
    sync();
  }
};
player.ontimeupdate = () => {
  if (previewEnd != null && player.currentTime >= previewEnd) {
    player.pause();
    previewEnd = null;
  }
};
function manualSecond() {
  const n = $('manualTime').valueAsNumber;
  if (!Number.isFinite(n) || n < 0 || n > player.duration)
    throw new Error('Enter a second within the recording.');
  return n;
}
$('useTime').onclick = () => {
  $('manualTime').value = Number(player.currentTime.toFixed(2));
};
$('addManual').onclick = () => {
  try {
    const n = manualSecond();
    moments.push({
      kind: 'manual',
      time: n,
      source: 'manual',
      reason: 'Marked during review.',
      review: '',
    });
    moments.sort((a, b) => a.time - b.time);
    render();
  } catch (e) {
    status(alertError(e), true);
  }
};
async function previewClip(second, lead, container) {
  try {
    const w = clipWindow(second, player.duration, { lead });
    showInline(container, fileURL, [w], 'Clip preview · ' + time(w.start) + ' – ' + time(w.end));
    status('Previewing ' + time(w.start) + ' – ' + time(w.end) + '.');
  } catch (e) {
    status(alertError(e), true);
  }
}
async function run(action) {
  if (task || !usable()) return;
  task = new AbortController();
  previewEnd = null;
  player.pause();
  stopInline();
  $('bar').value = 0;
  sync();
  const progress = (value, label) => {
    if (task) {
      $('bar').value = value;
      status(label + ' · ' + Math.round(value * 100) + '%');
    }
  };
  try {
    await action(task.signal, progress);
  } catch (e) {
    status(alertError(e), e.name !== 'AbortError');
  } finally {
    task = null;
    sync();
  }
}
$('cancel').onclick = () => task?.abort();
$('analyze').onclick = () =>
  run(async (signal, show) => {
    const captions = $('captions').files[0];
    if (captions && captions.size > 10 * 1024 * 1024)
      throw new Error('Choose a captions file under 10 MB.');
    const captionText = captions ? await captions.text() : '';
    const notices = [];
    if (!calibration) {
      // No drawn box: look for the scoreboard. A drawn box always takes precedence.
      show(0, 'Finding the score graphic');
      try {
        const found = await findScoreBox(file, { signal, onProgress: (p) => show(p, 'Finding the score graphic') });
        if (found) {
          calibration = found;
          $('scoreHint').textContent = 'Score found automatically at ' + time(found.time) + '. Select score digits to replace it.';
          sync();
        } else notices.push('No scoreboard was found automatically. Select the score digits to track goals.');
      } catch (e) {
        signal.throwIfAborted();
        notices.push('Score search: ' + alertError(e));
      }
    }
    show(0, 'Scanning match audio');
    const stages = 2 + Number(!!calibration) + Number(!!replayFrame);
    let replays = [];
    let audio = [],
      visual = [],
      audioOK = false;
    const graphicSamples = [];
    try {
      audio = await analyzeMatch(file, {
        captionText,
        duration: player.duration,
        signal,
        onProgress: (p, details) => {
          show(p / stages, 'Scanning match audio');
          if (details?.audioScanned === false)
            notices.push('Audio decoding was unavailable. Used captions.');
        },
      });
      audioOK = true;
    } catch (e) {
      signal.throwIfAborted();
      if (!calibration && !replayFrame) throw e;
      notices.push('Audio scan: ' + alertError(e));
    }
    if (calibration) {
      show(1 / stages, 'Checking score graphic');
      try {
        visual = await scanScoreboard(file, calibration, {
          signal,
          onPresence: (time, visible) => graphicSamples.push({ time, visible }),
          onProgress: (p) => show((1 + p) / stages, 'Checking score graphic'),
        });
      } catch (e) {
        signal.throwIfAborted();
        if (!audioOK && !replayFrame)
          throw new Error(notices.join(' ') + ' Score scan: ' + alertError(e));
        notices.push('Score scan: ' + alertError(e));
      }
    }
    if (replayFrame) {
      try {
        replays = await scanReplays(file, replayFrame, {
          signal,
          onProgress: (p) => show((1 + Number(!!calibration) + p) / stages, 'Checking broadcast replays'),
        });
      } catch (e) {
        signal.throwIfAborted();
        notices.push('Replay scan: ' + alertError(e));
        if (!audioOK && !visual.length) throw new Error(notices.join(' '));
      }
    }
    signal.throwIfAborted();
    const prior = moments;
    const cues = parseCaptions(captionText);
    const rebounds = recogniseReboundSaves(cues, visual);
    const passages = mergeReplayCandidates(audio, replays);
    const detected = mergeReboundSaves(combineCandidates(passages, visual), rebounds);
    show((stages - 1) / stages, 'Checking goalkeeper interventions');
    let keepers = [];
    try {
      keepers = await scanKeeperSaves(file, detected, {
        cues, duration: player.duration, signal,
        onProgress: p => show((stages - 1 + p) / stages, 'Checking goalkeeper interventions'),
      });
    } catch (error) {
      signal.throwIfAborted();
      notices.push('Keeper scan: ' + alertError(error));
    }
    signal.throwIfAborted();
    const upgraded = new Set(keepers.map(hit => hit.evidence.keeper.candidateTime));
    const otherEvents = detected.filter(event => !(event.kind === 'chance' && event.outcome === 'attempt' && upgraded.has(event.time)));
    const closePlays = mergeClosePlayCandidates([...otherEvents, ...keepers], cues, replays);
    moments = markUnchangedScore(annotateGraphicPresence(markRetrospectiveCalls(closePlays, cues), graphicSamples), graphicSamples);
    for (const row of moments) {
      const old = prior.find(
        (p) => sameObservation(p, row),
      );
      row.review = old?.review || '';
    }
    for (const old of prior.filter(
      (p) =>
        p.kind === 'manual' ||
        (p.review &&
          !moments.some(
            (c) => sameObservation(p, c),
          )),
    ))
      moments.push(old);
    moments.sort((a, b) => a.time - b.time);
    showAll = false;
    render();
    const summary = moments.length
      ? 'Scan complete. ' + shortlist.length + ' clips in your review queue from ' + moments.length + ' suggestions.'
      : 'Scan complete. No candidates were found. Add captions, select the score or mark a moment in the player.';
    status([summary, ...new Set(notices)].join(' '));
  });
async function cut(second, lead, row = {}) {
  return run(async (signal, show) => {
    const w = clipWindow(second, player.duration, { lead });
    show(0, 'Encoding MP4');
    const blob = await exportClip(file, {
      time: second,
      lead,
      duration: player.duration,
      signal,
      onProgress: (p) => show(p, 'Encoding MP4'),
    });
    signal.throwIfAborted();
    const clipType = row.primaryType ? typeName(row, row.primaryType).toLowerCase().replaceAll(' ', '-') : '';
    const typeSuffix = clipType ? ' ' + (row.primaryTypeStatus === 'uncertain' ? 'possible-' : '') + clipType : '';
    const name =
      file.name.replace(/\.[^.]+$/, '') +
      ' ' +
      time(w.start).replaceAll(':', '-') +
      typeSuffix +
      '.mp4';
    download(blob, name);
    status(
      'Exported ' + name + ' · ' + (w.end - w.start).toFixed(1) + ' seconds.',
    );
  });
}
$('exportManual').onclick = () => {
  try {
    void cut(manualSecond());
  } catch (e) {
    status(alertError(e), true);
  }
};
$('selectQueue').onclick = () => {
  for (const row of shortlist) for (const event of row.events) {
    event.includeInSupercut = event.review !== 'false-alarm';
    event.supercutClip = { ...row.clip };
  }
  render();
};
$('clearSelection').onclick = () => { for (const event of moments) event.includeInSupercut = false; render(); };
async function makeSupercut(preview) {
  return run(async (signal, show) => {
    const windows = selectedWindows();
    const key = JSON.stringify(windows);
    if (!supercutCache || supercutCache.key !== key) {
      show(0, 'Encoding supercut with sound');
      const blob = await exportSupercut(file, {
        windows, duration: player.duration, signal,
        onProgress: p => show(p, 'Encoding supercut with sound'),
      });
      signal.throwIfAborted();
      if (supercutCache) URL.revokeObjectURL(supercutCache.url);
      supercutCache = { key, blob, url: URL.createObjectURL(blob) };
    }
    const seconds = windows.reduce((sum, w) => sum + w.end - w.start, 0);
    if (preview) showInline($('supercutPreview'), supercutCache.url, [{ start: 0, end: seconds }], 'Match supercut preview · ' + seconds.toFixed(1) + ' seconds');
    else download(supercutCache.blob, file.name.replace(/\.[^.]+$/, '') + ' supercut.mp4');
    status((preview ? 'Previewing' : 'Exported') + ' supercut · ' + seconds.toFixed(1) + ' seconds with sound.');
  });
}
$('previewSupercut').onclick = () => void makeSupercut(true);
$('exportSupercut').onclick = () => void makeSupercut(false);
$('saveReview').onclick = () => {
  const data = {
    version: 5,
    supercut: { windows: selectedWindows(), order: 'chronological', overlappingFootage: 'once' },
    shortlist: shortlist.map(row => ({ ...row, labels: predictionLabels(row.events) })),
    sourceFile: file.name,
    duration: player.duration,
    scoreBox: calibration || null,
    replayFrame: replayFrame || null,
    captionsFile: $('captions').files[0]?.name || null,
    events: moments.map((event) => {
      const { primaryType, primaryTypeStatus, secondaryTypes, typeEvidence, clip } = suggestionRow(event);
      return { ...event, primaryType, primaryTypeStatus, secondaryTypes, typeEvidence, clip };
    }),
  };
  download(
    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    file.name.replace(/\.[^.]+$/, '') + '-review.json',
  );
};
const canvas = $('calibrationCanvas');
function paint() {
  const ctx = canvas.getContext('2d');
  ctx.drawImage(cropFrame, 0, 0);
  if (selection) {
    ctx.strokeStyle = '#b9ff49';
    ctx.lineWidth = Math.max(2, canvas.width / 450);
    ctx.strokeRect(
      selection.x * canvas.width,
      selection.y * canvas.height,
      selection.w * canvas.width,
      selection.h * canvas.height,
    );
  }
}
function setFields() {
  for (const [key, id] of [
    ['x', 'cropX'],
    ['y', 'cropY'],
    ['w', 'cropW'],
    ['h', 'cropH'],
  ])
    $(id).value = selection ? (100 * selection[key]).toFixed(3) : '';
}
function point(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
    y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
  };
}
$('setScore').onclick = () => {
  if (player.readyState < 2 || !player.videoWidth) {
    status(
      'Play or seek to a frame where the score is visible, then pause it.',
      true,
    );
    return;
  }
  previewEnd = null;
  player.pause();
  cropFrame = document.createElement('canvas');
  cropFrame.width = canvas.width = player.videoWidth;
  cropFrame.height = canvas.height = player.videoHeight;
  cropFrame.getContext('2d').drawImage(player, 0, 0);
  selection = calibration ? { ...calibration } : undefined;
  setFields();
  paint();
  $('cropStatus').textContent = '';
  $('cropDialog').showModal();
};
canvas.onpointerdown = (e) => {
  pointer = point(e);
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove = (e) => {
  if (!pointer) return;
  const p = point(e);
  selection = {
    x: Math.min(pointer.x, p.x),
    y: Math.min(pointer.y, p.y),
    w: Math.abs(p.x - pointer.x),
    h: Math.abs(p.y - pointer.y),
  };
  setFields();
  paint();
};
canvas.onpointerup = (e) => {
  if (pointer) canvas.onpointermove(e);
  pointer = null;
};
canvas.onpointercancel = () => {
  pointer = null;
};
$('coords').oninput = () => {
  const [x, y, w, h] = ['cropX', 'cropY', 'cropW', 'cropH'].map(
    (id) => $(id).valueAsNumber / 100,
  );
  selection = { x, y, w, h };
  if ([x, y, w, h].every(Number.isFinite)) paint();
};
$('applyCrop').onclick = () => {
  if (
    !selection ||
    !['x', 'y', 'w', 'h'].every((k) => Number.isFinite(selection[k])) ||
    selection.w * canvas.width < 8 ||
    selection.h * canvas.height < 6 ||
    selection.x < 0 ||
    selection.y < 0 ||
    selection.x + selection.w > 1.00001 ||
    selection.y + selection.h > 1.00001
  ) {
    $('cropStatus').textContent =
      'Select a rectangle inside the picture that includes both digits.';
    return;
  }
  calibration = { ...selection, time: player.currentTime };
  $('scoreHint').textContent =
    'Score box selected at ' + time(calibration.time) + '.';
  $('cropDialog').close();
  sync();
};
$('cancelCrop').onclick = () => $('cropDialog').close();
$('clearScore').onclick = resetScore;
$('cropDialog').onclose = () => {
  cropFrame = null;
  pointer = null;
};

const captureStatus = (message, error = false) =>
  status(message, error, $('recordStatus'));
$('chooseFile').onclick = async () => {
  capturePhase = 'choosing';
  sync();
  try {
    const next = await window.showSaveFilePicker({
      id: 'motd-match',
      suggestedName:
        'Match ' +
        new Date().toISOString().replaceAll(':', '-').slice(0, 19) +
        '.mp4',
      types: [
        { description: 'Match video', accept: { 'video/mp4': ['.mp4'] } },
      ],
      excludeAcceptAllOption: true,
    });
    if (!next.name.toLowerCase().endsWith('.mp4'))
      throw new Error('Choose a filename ending in .mp4.');
    target = next;
    $('destination').textContent = 'Save to ' + next.name;
    captureStatus('Ready. Select the match tab and include its sound.');
  } catch (e) {
    if (e.name !== 'AbortError') captureStatus(alertError(e), true);
  } finally {
    capturePhase = 'idle';
    sync();
  }
};
$('start').onclick = async () => {
  if (!target || busyCapture()) return;
  const c = new MatchCapture({
    onLevel: (n) => {
      $('level').value = n;
    },
    onStatus: captureStatus,
    onEnded: (why) => {
      if (capturePhase === 'recording') void stop(why);
    },
  });
  capture = c;
  capturePhase = 'opening';
  sync();
  try {
    await c.start(target, live);
    capturePhase = 'recording';
    $('recordEmpty').hidden = true;
    captureStatus(
      'Recording the replay and tab sound. Stop and save when the match ends.',
    );
  } catch (e) {
    capture = null;
    capturePhase = 'idle';
    captureStatus(alertError(e), true);
  }
  sync();
};
async function stop(reason = '') {
  if (capturePhase !== 'recording') return;
  capturePhase = 'saving';
  sync();
  captureStatus('Finishing the MP4. Keep this tab open.');
  try {
    const result = await capture.stop();
    if (result.error) throw new Error(result.error);
    const saved = await target.getFile();
    if (!saved.size || saved.size !== result.bytes)
      throw new Error('The recorded file size could not be verified.');
    loadFile(saved);
    showPanel(true);
    captureStatus((reason ? reason + ' ' : '') + 'Saved ' + saved.name + '.');
    $('destination').textContent = 'Saved ' + saved.name;
  } catch (e) {
    captureStatus(alertError(e), true);
  } finally {
    capture = null;
    target = null;
    capturePhase = 'idle';
    $('recordEmpty').hidden = false;
    sync();
  }
}
$('stop').onclick = () => void stop();
setInterval(() => {
  if (capture) $('recordClock').textContent = time(capture.elapsed());
}, 300);
window.addEventListener('beforeunload', (e) => {
  if (task || busyCapture()) {
    e.preventDefault();
    e.returnValue = '';
  }
});
function appFile() {
  return new File([pageSource], 'MOTD.html', { type: 'text/html' });
}
$('saveTool').onclick = () => download(appFile(), 'MOTD.html');
$('shareTool').onclick = async () => {
  const app = appFile();
  try {
    if (navigator.canShare?.({ files: [app] })) {
      await navigator.share({ files: [app], title: 'MOTD' });
      return;
    }
  } catch (e) {
    if (e.name === 'AbortError') return;
  }
  download(app, 'MOTD.html');
  $('shareStatus').textContent =
    'Attach the downloaded HTML file to share the app.';
};
sync();
