# MOTD — Moments of the Day

Record a football replay from a browser tab, find moments in the saved match, and export 30-second MP4 clips with sound. MOTD runs locally in desktop Chrome. It is a standalone project for testing recognition and clipping before adopting those components in Same End Mk2.

**[Download MOTD.html](https://github.com/ezzye/MOTD/releases/latest/download/MOTD.html)** and open it in Chrome. The downloaded app works offline. The video, captions, scoreboard selection, clips and review decisions stay on your computer. To share the app itself, attach the HTML file.

## Record and clip

1. Open **Tab recorder** and choose an MP4 file on a drive with space for the match. Start your replay in another Chrome tab.
2. Press **Record replay tab**, select the tab, and enable **Share tab audio**. Check that you see the match and the sound meter moves. Keep both tabs open. Press **Stop & save MP4** to finish and open the recording in the editor. Playback or capture restrictions on the replay service can affect the output.
3. For an existing file, go straight to **Match editor → Open recording**. You can clip a known second immediately, or use **Find moments** to scan the footage.
4. **Find moments** looks for a scoreboard near the edges of the picture and tracks the score from an early sampled frame where it found the graphic. The hint beside **Scoreboard** says when it was found. If it finds none, or picks the wrong graphic, pause early in the match with the scoreboard clearly visible, choose **Select score digits** and draw a tight box around both score digits and a little of their plain background. Exclude the clock and any changing text. A drawn box always takes precedence, and goal tracking starts at its frame. MOTD also checks for the graphic elsewhere in the recording to help rank live commentary. You can also add local SRT or VTT commentary captions aligned to the recording.
5. To look for broadcast replays, pause on a full-screen replay transition with the logo clearly visible, use the 0.1-second controls to fine-tune the frame, then choose **Use paused replay graphic**. MOTD looks for pairs of matching transitions across the whole file. This optional scan takes longer.
6. Start at the top of **Review queue**. Each automatically shortlisted clip shows its primary prediction, **Goal**, **Save** or **Near miss**, and any other supported types in action order. An uncertain label appears as **Possible goal**, **Possible save** or **Possible near miss**. A row can cover several moments, such as a save followed by a rebound goal. A **Double save** has two separately timed stops in the same passage. Expand **Evidence and review** to inspect and label the observations. **Preview** plays the same 30-second window that **Export MP4** saves, with the primary prediction in the filename. **All suggestions** opens the full chronological list, including crowd reactions and replay markers.

Individual suggestions normally use 18 seconds of build-up and 12 seconds after the event. The queue adjusts that window when two actions fit together. At the recording boundaries the window shifts to keep 30 seconds. A shorter recording exports at its own length.

### Make a match supercut

Tick **In supercut** beside the clips you want, or give a moment an accepted review label. **False alarm** removes that observation from the selection. **Select review queue** includes the queue in one step; **Clear selection** starts again. You can also select lower-confidence clips in **All suggestions**. The summary shows the resulting length. Each selection keeps the window shown in that view.

**Preview** opens a player directly under the selected row, inside the ordinary page. **Preview supercut** builds one continuous video with sound and plays it in the supercut section. **Export supercut MP4** downloads that same H.264/AAC movie. Clips run in source chronology, regardless of queue rank or selection order. Overlapping and adjoining windows are merged so the same footage is never repeated. Encoding happens locally and can be cancelled. The app keeps only the latest completed supercut in memory for preview and export; changing the recording clears it. Review JSON version 5 includes the selected windows and per-observation selections.

Times throughout the editor are elapsed file seconds. Recording clocks include any studio build-up, half-time or breaks that you captured.

## What gets recognised

| Evidence | How MOTD uses it | Limitation |
| --- | --- | --- |
| Score graphic | Looks at sixty frames across the recording for a light ribbon that reads as names, two totals, names, and takes the place seen first and often enough. Then samples every four seconds, tracks the surrounding graphic through small position and size changes, and compares each score digit separately. Repeated readings and nearby commentary help locate the finish. A goal called in the commentary with no change in the tracked score is shown as **Possible goal**. | Requires visible, legible scores. The automatic search expects dark lettering on a light ribbon with single-digit totals; draw the box for any other design. With limited surrounding detail it falls back to a fixed crop. Graphic delays, long absences, a major redesign or a score correction can affect the result. |
| Tab audio | Decodes the existing audio locally in small chunks and compares short-term energy against the surrounding level. Ranks a bounded set of rises across the recording. | Crowd noise, music and raised commentary can all cause peaks. Quiet goals and important saves can be missed. |
| Timed captions | Identifies goalkeeper interventions, shots wide or off the woodwork, and unclassified attacking passages in English commentary. It can join a delivery and its finish across cues. A second affirmative keeper call can establish two stops. A failed close-range finish can be supported by the following description of the delivery. | Requires time-aligned captions. Noisy commentary and incorrect transcripts can miss or misclassify shots. |
| Keeper and ball motion | Checks short passages identified by commentary for a moving ball converging on the keeper, followed by a block or recovery. The local review records the evidence times. | The visual tracker was tested on wide pitch footage with a fluorescent yellow goalkeeper kit and yellow ball. Camera cuts, occlusion, resolution and different colours can prevent a match. |
| Replay graphic | Pairs repeated full-screen transitions separated by pitch footage. An explicit call during a replay can corroborate the live passage. Untyped replay suggestions can expose quieter chances. | Broadcasts also replay fouls and routine play. The estimated live time can be late after a long stoppage. |
| Rebound sequence | Combines a live woodwork call, a subsequent scoreboard change and a keeper intervention confirmed in the following commentary. The save and rebound goal remain separately reviewable. | A second touch can be ambiguous. Check the clip before confirming either action. |

## Review and iterate

Mark suggestions as **Goal**, **Save**, **Near miss**, **Big chance**, **Other moment** or **False alarm**. For a missed event, pause at the action, use **Use player time**, then **Mark moment** and label it. Save your review before switching recordings or closing the app.

**Save review JSON** includes predicted types, evidence, review labels and the original clip windows. In each shortlisted row, `primaryType` is `goal`, `save` or `near-miss`. The `primaryTypeStatus` field distinguishes evidence that supports the proposed type from uncertain calls. An attacking passage without a clear result is shown as **Possible near miss**. A manual mark on its own stays untyped. `secondaryTypes` lists other supported types once each in action order. `typeEvidence` gives the estimated action time, raw observation time, source and reason for each action. When a double save has separate commentary evidence, the two save entries carry a shared sequence identifier and distinct contact ordinals. The row's `events` keep the underlying observations, including separate actions of the same type and any manual review labels.

When comparing recogniser revisions, keep the same input and independently verified event times. Count how many goal actions are inside exported windows, how many big chances are found, and how many extra clips a reviewer must discard. Try a second broadcaster or scoreboard layout before changing a default. Keep private recordings and reviews on your device.

To score a review against an independent reference, make a local JSON array such as `[{"time":1152.3,"label":"Opening goal"}]`. Run this from the repository:

```sh
node scripts/evaluate.mjs review.json reference.json --shortlist
node scripts/evaluate.mjs review.json reference.json score-change
```

Use `--shortlist` to measure how far down the displayed queue you must watch before every reference action has appeared. A null `clipsToCoverAll` means at least one action was missed. A candidate-kind argument selects that type from the full suggestion list. Omit it to include every clip, including manual marks. The report counts reference actions inside clip windows, clips with no reference inside them, duplicate coverage and missed actions. An elapsed second equal to the end of a clip belongs to the next window. A match with only goals labelled cannot establish whether any extra clips contain worthwhile chances.

## Generate commentary captions offline

Install `ffmpeg` and `whisper-cli`, and supply a local Whisper model compatible with `whisper-cli`. Run the command from this repository with the original recording and a new output stem in an existing directory.

```sh
npm run captions -- "recording.mp4" "models/ggml-small.en.bin" "captions/recording"
```

The helper generates English `.srt` and `.vtt` files on the recording's playback clock. Add either file to MOTD's match editor alongside that recording. Append `--cpu` if GPU acceleration is unavailable. The helper keeps media on your computer and leaves existing caption files intact. Review automatic captions for mistakes, especially player names and calls over crowd noise.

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
- `src/scoreboard.js` exports `findScoreBox(file, options)`, `scanScoreboard(file, calibration, options)` and candidate merging. The calibration uses normalised picture coordinates and an elapsed start time; `findScoreBox` returns one without a drawn box.
- `src/auto-score.js` and `src/ribbon.js` find the scoreboard ribbon and its two totals in a frame. The ribbon finder came from Same End Mk2, where it runs on a live capture.
- `src/replays.js` exports `scanReplays(file, { time }, options)` and `mergeReplayCandidates(candidates, replays)`. The calibration time is in elapsed file seconds.
- `src/clips.js` exports `clipWindow` and `exportClip(file, options)`. A clip is returned as an MP4 Blob, so another editor can supply its own save or playback workflow.
- `test/` contains regression tests using synthetic inputs. See [verification](VERIFICATION.md) for browser checks and outstanding limits.
- [Third-party notices](THIRD-PARTY.md) cover the media dependencies.
