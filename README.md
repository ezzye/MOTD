# MOTD — Moments of the Day

Record a football replay from a browser tab, find moments in the saved match, and export 30-second MP4 clips with sound. MOTD runs locally in desktop Chrome. It is a standalone project for testing recognition and clipping before adopting those components in Same End Mk2.

**[Download MOTD.html](https://github.com/ezzye/MOTD/releases/latest/download/MOTD.html)** and open it in Chrome. The downloaded app works offline. The video, captions, scoreboard selection, clips and review decisions stay on your computer. To share the app itself, attach the HTML file.

## Record and clip

1. Open **Tab recorder** and choose an MP4 file on a drive with space for the match. Start your replay in another Chrome tab.
2. Press **Record replay tab**, select the tab, and enable **Share tab audio**. Check that you see the match and the sound meter moves. Keep both tabs open. Press **Stop & save MP4** to finish and open the recording in the editor. Playback or capture restrictions on the replay service can affect the output.
3. For an existing file, go straight to **Match editor → Open recording**. You can clip a known second immediately, or use **Find moments** to scan the footage.
4. For goal discovery, pause early in the match with a fixed scoreboard visible. Choose **Select score digits** and draw a tight box around both score digits and a little of their plain background. Exclude the clock and any changing text. The score scan starts at this frame. You can also add local SRT or VTT commentary captions aligned to the recording.
5. **Preview** a candidate. **Export MP4** saves the clip in your browser’s download location. The default window starts 18 seconds before the candidate and ends 12 seconds after. At either edge the window shifts to keep 30 seconds. A shorter recording exports at its own length.

Times throughout the editor are elapsed file seconds. Recording clocks include any studio build-up, half-time or breaks that you captured.

## What gets recognised

| Evidence | How MOTD uses it | Limitation |
| --- | --- | --- |
| Score graphic | Compares a cropped picture every six seconds and looks for a new pattern that persists for three readings. Nearby audio or caption evidence is attached to the same candidate. | Requires a visible, stationary graphic. It detects a change in the digits' appearance. It cannot identify the scorer, adjudicate a VAR decision, or follow an overlay that moves. |
| Tab audio | Decodes the existing audio locally in small chunks and compares short-term energy against the surrounding level. Ranks a bounded set of rises across the recording. | Crowd noise, music and raised commentary can all cause peaks. Quiet goals and important saves can be missed. |
| Timed captions | Matches English goal and chance calls, with rules for replays, negation and overturned goals. | Requires time-aligned captions. MOTD does not transcribe speech. |

## Review and iterate

Mark suggestions as **Goal**, **Big chance**, **Other moment** or **False alarm**. For a missed event, pause at the action, use **Use player time**, then **Mark moment** and label it. **Save review JSON** exports the time, evidence, review label and clip window. Save your review before switching recordings or closing the app.

When comparing recogniser revisions, keep the same input and independently verified event times. Count how many goal actions are inside exported windows, how many big chances are found, and how many extra clips a reviewer must discard. Try a second broadcaster or scoreboard layout before changing a default. Keep private recordings and reviews on your device.

To score a review against an independent reference, make a local JSON array such as `[{"time":1152.3,"label":"Opening goal"}]`. Run this from the repository:

```sh
node scripts/evaluate.mjs review.json reference.json score-change
```

The optional last argument selects a candidate kind. Omit it to include every clip, including manual marks. The report counts reference actions inside clip windows, clips with no reference inside them, duplicate coverage and missed actions. An elapsed second equal to the end of a clip belongs to the next window. A match with only goals labelled cannot establish whether any extra clips contain worthwhile chances.

## Development

Use Node.js 22 or newer and npm.

```sh
npm ci
npm test
npm run build
```

Open `dist/MOTD.html` in desktop Chrome. The build bundles the UI, media library, AAC fallback and third-party notices into one file. No API credentials or app server are needed.

- `src/recorder.js` captures a selected tab with its audio and streams it to a local file.
- `src/recognition.js` exports `analyzeMatch(file, options)` for audio and caption recognition.
- `src/scoreboard.js` exports `scanScoreboard(file, calibration, options)` and candidate merging. The calibration uses normalised picture coordinates and an elapsed start time.
- `src/clips.js` exports `clipWindow` and `exportClip(file, options)`. A clip is returned as an MP4 Blob, so another editor can supply its own save or playback workflow.
- `test/` contains regression tests using synthetic inputs. See [verification](VERIFICATION.md) for browser checks and outstanding limits.
- [Third-party notices](THIRD-PARTY.md) cover the media dependencies.
