import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
const read = (path) => readFile(new URL('../' + path, import.meta.url), 'utf8');
const licensePaths = [
  'mediabunny/LICENSE',
  '@mediabunny/aac-encoder/LICENSE',
  '@mediabunny/aac-encoder/licenses/ffmpeg/LICENSE.md',
  '@mediabunny/aac-encoder/licenses/ffmpeg/COPYING.LGPLv2.1',
];
const licenses = await Promise.all(
  licensePaths.map(async (p) => p + '\n' + (await read('node_modules/' + p))),
);
const notices = (await read('THIRD-PARTY.md')) + '\n\n' + licenses.join('\n\n');
const { outputFiles } = await build({
  entryPoints: [fileURLToPath(new URL('../src/app.js', import.meta.url))],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome130',
  write: false,
  minify: true,
  legalComments: 'inline',
});
const style = await read('src/style.css');
const html = (await read('src/page.html'))
  .replace('/* STYLES */', () => style)
  .replace(
    '>NOTICES<',
    () => '>' + notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;') + '<',
  )
  .replace('/* APPLICATION */', () =>
    outputFiles[0].text.replace(/<\/script/gi, '<\\/script'),
  );
await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
await writeFile(new URL('../dist/MOTD.html', import.meta.url), html);
