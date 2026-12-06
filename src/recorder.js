export class MatchCapture {
  static supportedMime() {
    const mime = 'video/mp4;codecs=avc1,mp4a.40.2';
    return globalThis.MediaRecorder?.isTypeSupported(mime) ? mime : null;
  }

  constructor({ onStatus = () => {}, onEnded = () => {}, onLevel = () => {} } = {}) {
    this.onStatus = onStatus;
    this.onEnded = onEnded;
    this.onLevel = onLevel;
    this.state = 'idle';
    this.tail = Promise.resolve();
    this.pendingBytes = 0;
    this.pendingChunks = 0;
    this.written = 0;
    this.errors = new Set();
  }

  async start(fileHandle, previewVideo) {
    if (this.state !== 'idle') throw new Error('A capture instance can record one session.');
    const mimeType = MatchCapture.supportedMime();
    if (!mimeType || !navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('This browser does not support recording a shared tab to H.264/AAC MP4.');
    }
    if (typeof fileHandle?.createWritable !== 'function' || !/\.mp4$/i.test(fileHandle.name)) {
      throw new Error('Choose an MP4 file to save to before starting.');
    }

    this.state = 'starting';
    this.videoName = fileHandle.name;
    try {
      this.onStatus('Choose the match tab in Chrome and enable Share tab audio.');
      this.stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          displaySurface: 'browser',
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 25, max: 30 }
        },
        audio: { suppressLocalAudioPlayback: false },
        selfBrowserSurface: 'exclude',
        monitorTypeSurfaces: 'exclude',
        surfaceSwitching: 'exclude',
        systemAudio: 'exclude',
        windowAudio: 'exclude'
      });
      const [video] = this.stream.getVideoTracks();
      const [audio] = this.stream.getAudioTracks();
      if (video?.getSettings().displaySurface !== 'browser') {
        throw new Error('Choose a Chrome tab to record.');
      }
      if (!audio || audio.readyState !== 'live') {
        throw new Error('Chrome did not provide tab audio. Share the tab with Share tab audio enabled.');
      }

      for (const track of [video, audio]) {
        track.addEventListener('ended', () => {
          this.interrupted(track.kind === 'video' ? 'Chrome ended tab sharing.' : 'Chrome ended tab audio sharing.');
        }, { once: true });
      }
      this.preview = previewVideo;
      if (this.preview) {
        this.preview.muted = true;
        this.preview.playsInline = true;
        this.preview.srcObject = this.stream;
        void this.preview.play().catch(() => {});
      }
      this.setupMeter(audio);

      this.recorder = new MediaRecorder(new MediaStream([video, audio]), {
        mimeType,
        videoBitsPerSecond: 2_500_000,
        audioBitsPerSecond: 128_000
      });
      // The writable uses a temporary file. Only close() replaces the chosen file.
      const original = await fileHandle.getFile();
      this.replaceExisting = original.size > 0;
      this.writer = await fileHandle.createWritable({ mode: 'exclusive' });
      if (this.endingReason || [video, audio].some(track => track.readyState !== 'live')) {
        throw new Error(this.endingReason ?? 'Sharing ended before recording started.');
      }
      this.accepting = true;
      this.attachRecorderEvents();
      this.startedAt = performance.now();
      this.recorder.start(1000);
      await this.withTimeout(this.started, 10_000, 'Chrome did not start recording.');
      if (this.endingReason) throw new Error(this.endingReason);
      this.state = 'recording';
      this.onStatus('Recording picture and tab audio.');
      return { videoName: this.videoName };
    } catch (error) {
      this.state = 'failed';
      this.accepting = false;
      this.haltRecorder();
      this.releaseCapture();
      await this.tail;
      await this.abortWriter();
      throw error;
    }
  }

  attachRecorderEvents() {
    const recorder = this.recorder;
    this.started = new Promise(resolve => {
      this.resolveStart = resolve;
      recorder.addEventListener('start', resolve, { once: true });
    });
    this.stopped = new Promise(resolve => {
      recorder.addEventListener('stop', () => {
        resolve();
        this.interrupted('Chrome ended the recording.');
      }, { once: true });
    });
    recorder.addEventListener('dataavailable', event => this.enqueue(event.data));
    recorder.addEventListener('error', event => {
      const message = event.error?.message || 'encoding error';
      this.interrupted('The MP4 recorder stopped: ' + message + '.', true);
    });
  }

  elapsed() {
    if (this.startedAt == null) return 0;
    return Math.max(0, ((this.finishedAt ?? performance.now()) - this.startedAt) / 1000);
  }

  stop() {
    if (this.stopPromise) return this.stopPromise;
    if (!['recording', 'ending'].includes(this.state)) {
      return Promise.reject(new Error('Start a recording before saving it.'));
    }
    this.stopPromise = Promise.resolve().then(() => this.finish());
    return this.stopPromise;
  }

  async finish() {
    this.state = 'stopping';
    this.haltRecorder();
    try {
      await this.withTimeout(this.stopped, 15_000, 'Chrome did not finish flushing the MP4.');
    } catch (error) {
      this.errors.add(error.message);
    } finally {
      this.accepting = false;
      this.releaseCapture();
    }

    await this.tail;
    let bytes = 0;
    if (!this.written) this.errors.add('The recorder produced no MP4 data.');
    if (this.writeFailed || !this.written || (this.replaceExisting && this.errors.size)) {
      await this.abortWriter();
      if (this.replaceExisting) this.errors.add('The previous file was kept.');
    } else {
      try {
        await this.writer.close();
        bytes = this.written;
      } catch (error) {
        this.errors.add('Chrome could not save the MP4: ' + error.message + '.');
        await this.abortWriter();
      }
    }
    this.state = 'finished';
    return {
      videoName: this.videoName,
      duration: this.elapsed(),
      bytes,
      ...(this.errors.size ? { error: [...this.errors].join(' ') } : {})
    };
  }

  enqueue(chunk) {
    if (!this.accepting || !chunk?.size) return;
    // Include the chunk currently being written in the queue limits.
    if (this.pendingBytes + chunk.size > 24 * 1024 * 1024 || this.pendingChunks >= 24) {
      this.accepting = false;
      this.interrupted('Storage could not keep up with the recording.', true);
      return;
    }
    this.pendingBytes += chunk.size;
    this.pendingChunks++;
    this.tail = this.tail.then(async () => {
      try {
        if (this.writeFailed) return;
        await this.writer.write(chunk);
        this.written += chunk.size;
      } catch (error) {
        this.writeFailed = true;
        this.accepting = false;
        this.interrupted('Writing the MP4 failed: ' + error.message + '.', true);
      } finally {
        this.pendingBytes -= chunk.size;
        this.pendingChunks--;
      }
    });
  }

  interrupted(reason, failure = false) {
    if (failure) this.errors.add(reason);
    if (this.endingReason || !['starting', 'recording'].includes(this.state)) return;
    this.endingReason = reason;
    if (this.state === 'starting') {
      this.resolveStart?.();
      return;
    }
    this.state = 'ending';
    this.haltRecorder();
    void this.stop().catch(() => {});
    this.onEnded(reason);
  }

  haltRecorder() {
    this.finishedAt ??= performance.now();
    if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
  }

  async abortWriter() {
    try {
      await this.writer?.abort();
    } catch {
      // A stream invalidated by Chrome may already have discarded its temporary file.
    }
  }

  setupMeter(audio) {
    try {
      this.audioContext = new AudioContext();
      const source = this.audioContext.createMediaStreamSource(new MediaStream([audio]));
      const analyser = this.audioContext.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      void this.audioContext.resume().catch(() => {});
      this.meter = setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        this.onLevel(Math.min(1, 3 * Math.sqrt(sum / samples.length)));
      }, 100);
    } catch {
      this.onStatus('Tab audio is present. The level meter is unavailable.');
    }
  }

  releaseCapture() {
    clearInterval(this.meter);
    if (this.audioContext) {
      void this.audioContext.close().catch(() => {});
      this.audioContext = null;
    }
    this.stream?.getTracks().forEach(track => track.stop());
    if (this.preview && this.preview.srcObject === this.stream) this.preview.srcObject = null;
    this.onLevel(0);
  }

  async withTimeout(promise, milliseconds, message) {
    let timer;
    try {
      return await Promise.race([
        promise,
        new Promise((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error(message)), milliseconds);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
}
