import { spawn } from 'node:child_process';
import { link, lstat, mkdtemp, rm, stat, unlink } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const usage = 'Usage: npm run captions -- <recording> <local-model.bin> <output-stem> [--cpu]';

function run(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'inherit'] });
    child.once('error', (error) => {
      reject(error.code === 'ENOENT' ? new Error(`Install ${command} and make it available on PATH.`) : error);
    });
    child.once('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with ${signal ?? `status ${code}`}.`));
    });
  });
}

async function refuseExisting(path) {
  try {
    await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  throw new Error(`Output already exists at ${path}. Choose a different output stem.`);
}

async function main(args) {
  const [source, model, stem, accelerator] = args;
  if (!source || !model || !stem || args.length > 4 || (accelerator && accelerator !== '--cpu')) {
    throw new Error(usage);
  }
  const sourcePath = resolve(source);
  const modelPath = resolve(model);
  const output = resolve(stem);
  const srt = `${output}.srt`;
  const vtt = `${output}.vtt`;
  if (!(await stat(sourcePath)).isFile()) throw new Error('Recording must be a regular local file.');
  if (!(await stat(modelPath)).isFile()) throw new Error('Model must be a regular local file.');
  await Promise.all([refuseExisting(srt), refuseExisting(vtt)]);

  const temp = await mkdtemp(join(dirname(output), '.motd-captions-'));
  const audio = join(temp, 'recording.wav');
  const captions = join(temp, 'captions');
  try {
    console.error('Extracting the first audio track.');
    await run('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-copyts', '-start_at_zero',
      '-protocol_whitelist', 'file', '-i', sourcePath,
      '-map', '0:a:0', '-af', 'aresample=16000:async=1000:first_pts=0',
      '-ac', '1', '-c:a', 'pcm_s16le', audio,
    ]);

    console.error('Transcribing English audio locally.');
    await run('whisper-cli', [
      '-m', modelPath, '-f', audio, '-l', 'en', '-pp', '-osrt', '-ovtt', '-of', captions,
      ...(accelerator === '--cpu' ? ['-ng'] : []),
    ]);
    if (!(await stat(`${captions}.srt`)).size) throw new Error('Whisper produced no timed English captions.');

    // Publish without replacing existing files, including outputs from a concurrent run.
    await link(`${captions}.srt`, srt);
    try {
      await link(`${captions}.vtt`, vtt);
    } catch (error) {
      await unlink(srt);
      throw error;
    }
    console.log(`Saved ${srt}\nSaved ${vtt}`);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
