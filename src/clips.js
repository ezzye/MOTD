import { registerAacEncoder } from '@mediabunny/aac-encoder';
import {
  BlobSource, BufferTarget, Conversion, EncodedAudioPacketSource, EncodedPacketSink,
  EncodedVideoPacketSource, Input, MATROSKA, MP4, MPEG_TS, Mp4OutputFormat, Output,
  QTFF, WEBM, canEncodeAudio,
  VideoSampleSink, AudioSampleSink, VideoSampleSource, AudioSampleSource,
} from 'mediabunny';

const CLIP_SECONDS = 30;
const DEFAULT_LEAD = 18;
const INPUT_FORMATS = [MP4, QTFF, MATROSKA, WEBM, MPEG_TS];

// Union the requested footage in source order: an overlapping passage plays once.
export function supercutWindows(windows, duration) {
  if (!Number.isFinite(duration) || duration <= 0) throw new RangeError('Choose a recording with a finite duration.');
  const sorted = windows.map(({ start, end }) => {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > duration + 0.001)
      throw new RangeError('Every supercut window must be inside the recording.');
    return { start, end: Math.min(end, duration) };
  }).sort((a, b) => a.start - b.start);
  const merged = [];
  for (const window of sorted) {
    const previous = merged.at(-1);
    if (previous && window.start <= previous.end) previous.end = Math.max(previous.end, window.end);
    else merged.push({ ...window });
  }
  return merged;
}

export async function exportSupercut(file, { windows, duration, signal, onProgress } = {}) {
  signal?.throwIfAborted();
  if (!(file instanceof Blob) || !file.size) throw new TypeError('Choose a local video file first.');
  const sections = supercutWindows(windows ?? [], duration);
  if (!sections.length) throw new RangeError('Select at least one clip for the supercut.');
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined')
    throw new Error('Open the editor in a browser with WebCodecs video support.');
  const input = new Input({ formats: INPUT_FORMATS, source: new BlobSource(file) });
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const abort = () => { input.dispose(); void output.cancel().catch(() => {}); };
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const [video, audio] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()]);
    if (!video || !audio) throw new Error('The recording must contain both video and sound.');
    const numberOfChannels = Math.min(2, await audio.getNumberOfChannels());
    if (!(await canEncodeAudio('aac', { numberOfChannels, sampleRate: 48000 }))) registerAacEncoder();
    const picture = new VideoSampleSource({ codec: 'avc', bitrate: 4_000_000 });
    const sound = new AudioSampleSource({ codec: 'aac', bitrate: 128_000, numberOfChannels, sampleRate: 48000 });
    output.addVideoTrack(picture);
    output.addAudioTrack(sound);
    await output.start();
    const videoSink = new VideoSampleSink(video), audioSink = new AudioSampleSink(audio);
    const total = sections.reduce((sum, w) => sum + w.end - w.start, 0);
    let offset = 0;
    for (const section of sections) {
      signal?.throwIfAborted();
      // One encoder per track spans every section, avoiding repeated AAC priming at joins.
      await Promise.all([
        (async () => {
          for await (const sample of videoSink.samples(section.start, section.end)) {
            try {
              signal?.throwIfAborted();
              const start = Math.max(sample.timestamp, section.start);
              const end = Math.min(sample.timestamp + sample.duration, section.end);
              if (end <= start) continue;
              sample.setTimestamp(offset + start - section.start);
              sample.setDuration(end - start);
              await picture.add(sample);
              onProgress?.(Math.min(0.98, (offset + end - section.start) / total));
            } finally { sample.close(); }
          }
        })(),
        (async () => {
          for await (const sample of audioSink.samples(section.start, section.end)) {
            let trimmed;
            try {
              signal?.throwIfAborted();
              const first = Math.max(0, Math.round((section.start - sample.timestamp) * sample.sampleRate));
              const last = Math.min(sample.numberOfFrames, Math.round((section.end - sample.timestamp) * sample.sampleRate));
              if (last <= first) continue;
              trimmed = sample.trim(first, last);
              trimmed.setTimestamp(offset + Math.max(0, trimmed.timestamp - section.start));
              await sound.add(trimmed);
            } finally { trimmed?.close(); sample.close(); }
          }
        })(),
      ]);
      offset += section.end - section.start;
    }
    picture.close(); sound.close();
    await output.finalize();
    signal?.throwIfAborted();
    const blob = await finishClip(new Blob([target.buffer], { type: 'video/mp4' }), total, signal);
    onProgress?.(1);
    return blob;
  } catch (error) { signal?.throwIfAborted(); throw error; }
  finally {
    signal?.removeEventListener('abort', abort);
    input.dispose();
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel();
  }
}

export function clipWindow(time, duration, { lead = DEFAULT_LEAD } = {}) {
  if (!Number.isFinite(time)) throw new RangeError('Choose a valid moment time.');
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new RangeError('The source video must have a finite, positive duration.');
  }
  if (!Number.isFinite(lead) || lead < 0 || lead > CLIP_SECONDS) {
    throw new RangeError('The lead time must be between 0 and 30 seconds.');
  }

  const length = Math.min(CLIP_SECONDS, duration);
  const moment = Math.min(Math.max(time, 0), duration);
  const start = Math.min(Math.max(moment - lead, 0), duration - length);
  return { start, end: start + length };
}

export async function exportClip(file, { time, duration, lead, signal, onProgress } = {}) {
  signal?.throwIfAborted();
  if (!(file instanceof Blob) || !file.size) throw new TypeError('Choose a local video file first.');
  if (!Number.isFinite(time)) throw new RangeError('Choose a valid moment time.');
  if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') {
    throw new Error('This browser cannot export H.264 video. Open the editor in a browser with WebCodecs video support.');
  }

  const input = new Input({ formats: INPUT_FORMATS, source: new BlobSource(file) });
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  let conversion;
  let cancellation;
  const abort = () => {
    cancellation = conversion?.cancel().catch(() => {});
    input.dispose();
  };
  signal?.addEventListener('abort', abort, { once: true });

  try {
    if (!(await input.canRead())) throw new Error('This video format cannot be read. Choose an MP4, MOV or WebM recording.');
    const [video, audio] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()]);
    if (!video) throw new Error('The selected file has no video track.');
    if (!audio) throw new Error('The selected video has no audio track. Choose a recording with sound.');

    const sourceDuration = duration ?? await input.computeDuration([video, audio]);
    const trim = clipWindow(time, sourceDuration, { lead });
    const numberOfChannels = Math.min(2, await audio.getNumberOfChannels());
    const sampleRate = 48_000;
    if (!(await canEncodeAudio('aac', { numberOfChannels, sampleRate }))) registerAacEncoder();
    signal?.throwIfAborted();

    conversion = await Conversion.init({
      input,
      output,
      tracks: 'primary',
      trim,
      copy: false,
      tags: {},
      video: { codec: 'avc' },
      audio: { codec: 'aac', numberOfChannels, sampleRate },
      showWarnings: false,
    });
    signal?.throwIfAborted();

    if (!conversion.utilizedTracks.includes(video)) {
      throw new Error('This browser cannot decode the source video or encode it as H.264.');
    }
    if (!conversion.utilizedTracks.includes(audio)) {
      throw new Error('This browser cannot decode the source audio or encode it as AAC.');
    }
    if (onProgress) conversion.onProgress = (fraction) => onProgress(Math.min(0.99, fraction));
    await conversion.execute();
    signal?.throwIfAborted();

    if (!target.buffer?.byteLength) throw new Error('The browser did not produce an MP4 clip.');
    const encoded = new Blob([target.buffer], { type: 'video/mp4' });
    const clip = await finishClip(encoded, trim.end - trim.start, signal);
    signal?.throwIfAborted();
    onProgress?.(1);
    return clip;
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener('abort', abort);
    await cancellation;
    input.dispose();
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel();
  }
}

async function finishClip(clip, expectedDuration, signal) {
  const input = new Input({ formats: [MP4], source: new BlobSource(clip) });
  try {
    const [video, audio] = await Promise.all([input.getPrimaryVideoTrack(), input.getPrimaryAudioTrack()]);
    if (!video || !audio) throw new Error('The exported clip must contain both video and audio.');

    const [start, videoEnd, audioEnd] = await Promise.all([
      video.getFirstTimestampOrNull(), video.computeDuration(), audio.computeDuration(),
    ]);
    // Allow small gaps between the start or end times of the source tracks.
    const tolerance = 0.075;
    if (start === null || Math.abs(start) > tolerance || audioEnd <= 0 ||
      Math.abs(videoEnd - expectedDuration) > tolerance || audioEnd > expectedDuration + tolerance) {
      throw new Error('The browser could not export the selected video and audio window.');
    }

    if (Math.max(videoEnd, audioEnd) <= expectedDuration + 0.000001) return clip;
    // The audio encoder flushes whole AAC frames and can outlast the requested window.
    // Keep the encoded audio priming and limit the final MP4 sample to the trim endpoint.
    return await capEncodedDuration(video, audio, expectedDuration, signal);
  } finally {
    input.dispose();
  }
}

async function capEncodedDuration(video, audio, duration, signal) {
  const [videoConfig, audioConfig, transformationMatrix] = await Promise.all([
    video.getDecoderConfig(), audio.getDecoderConfig(), video.getTransformationMatrix(),
  ]);
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const videoSource = new EncodedVideoPacketSource('avc');
  const audioSource = new EncodedAudioPacketSource('aac');
  output.addVideoTrack(videoSource, { decoderConfig: videoConfig, transformationMatrix });
  output.addAudioTrack(audioSource, { decoderConfig: audioConfig });

  await output.start();
  try {
    await Promise.all([
      copyPacketsToEnd(video, videoSource, duration, signal),
      copyPacketsToEnd(audio, audioSource, duration, signal),
    ]);
    await output.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    if (output.state !== 'finalized') await output.cancel();
  }
}

async function copyPacketsToEnd(track, target, duration, signal) {
  const sink = new EncodedPacketSink(track);
  for await (const packet of sink.packets()) {
    signal?.throwIfAborted();
    const remaining = duration - packet.timestamp;
    if (remaining <= 0) continue;
    await target.add(packet.duration > remaining ? packet.clone({ duration: remaining }) : packet);
  }
  target.close();
}
