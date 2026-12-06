The standalone file includes Mediabunny and @mediabunny/aac-encoder 1.66.5,
copyright Vanilagy and contributors, under the Mozilla Public License 2.0.
Their corresponding sources are available in the pinned npm packages and the
upstream project at https://github.com/Vanilagy/mediabunny. The npm lockfile
identifies the exact distributions. The application imports the upstream code
unchanged. Rebuild with npm ci and npm run build.

The optional AAC encoder includes FFmpeg AAC compiled to WebAssembly under
LGPL version 2.1 or later. Upstream publishes the specific FFmpeg revision,
Emscripten version, bridge source, and commands needed to rebuild or replace
the encoder in https://www.npmjs.com/package/@mediabunny/aac-encoder/v/1.66.5.
FFmpeg source: https://github.com/FFmpeg/FFmpeg/tree/60a2818f76dcd1fee3155b1791304af104a0fc1b.
Use the build instructions there and the application build to relink a replacement.
The standalone app's Software notices section contains the dependency licences.

The automatic scoreboard ribbon finder includes code from Same End Mk2 under
the MIT License.

MIT License

Copyright (c) 2026 Unsigned Media Ltd

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
