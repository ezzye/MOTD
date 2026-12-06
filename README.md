# MOTD — Moments of the Day

Turn a football recording into 30-second clips and a match supercut with sound. MOTD can record a replay tab, suggest where goals, saves and near misses happened, and let you choose the moments you want to keep. It runs offline in desktop Chrome once downloaded. No account or API key is needed.

**[Download MOTD 0.7.0 for desktop Chrome](https://github.com/ezzye/MOTD/releases/download/v0.7.0/MOTD.html)**

## Watch MOTD in 43 seconds

https://github.com/user-attachments/assets/8662a54a-a8ed-4603-b146-ec3b7b978939

Turn on sound for the narration. [Open or download the 43-second demo MP4](docs/media/motd-in-43-seconds.mp4)

Music by Young Gee. [Listen to “On a Train Back to Boston” on SoundCloud](https://soundcloud.com/ezzye-1/on-a-train-back-to-boston).

## Get your first clips

1. **Open MOTD in desktop Chrome.** Open the downloaded `MOTD.html`. Start with a short recording you have permission to use so you can try the full workflow before processing a match.
2. **Open a recording or capture a replay.** If you already have a video, choose **Match editor** → **Open recording** and select it. To capture a browser replay, open it in another Chrome tab. In MOTD, choose **Tab recorder** → **Choose MP4 file…** and pick somewhere with space for the recording. Choose **Record replay tab**, select the replay tab in Chrome’s picker and turn on **Share tab audio**. Check the picture and **Tab sound** meter, then keep both tabs open while recording. **Stop & save MP4** saves the match and opens it in the editor. Some replay services restrict tab capture.
3. **Find moments.** In **Match editor** choose **Find moments**. MOTD uses the recording’s audio and looks for a scoreboard. If MOTD picks the wrong graphic or misses a visible scoreboard, pause early with both scores visible, choose **Select score digits**, draw a tight box around both scores and a little plain background, then choose **Use score box** and run **Find moments** again. Keep the clock and team names outside the box.
4. **Review and export.** Start at the top of **Review queue**. Select **Preview** on a row to check the 30-second window in the page, then **Export MP4** to save it with sound. Open **Evidence and review** to confirm or correct the suggested label. **All suggestions** shows the full list in recording order. Predictions can miss or mislabel plays, so check the picture and sound before you keep a clip.
5. **Add a missed play.** Pause on the action and select **Use player time** → **Mark moment**, or enter the elapsed file time under **Second**. You can also choose **Export MP4** under **Clip a known moment** to save the window directly. Times follow the recording, including any studio build-up or half-time footage.

Most individual clips contain 18 seconds before the action and 12 seconds after it. MOTD may adjust the window to fit nearby actions or the start or end of the file.

### Add commentary or replay cues

- If you have timed English captions, choose an `.srt` or `.vtt` file under **Commentary captions** before running **Find moments**. The timestamps need to match the video’s playback clock. Captions help MOTD suggest saves and near misses. You can also generate them on your computer with the [separate Whisper command](#generate-commentary-captions-offline). The browser editor imports the caption file.
- To look for broadcast replay passages, pause on the full-screen transition graphic. Use **−0.1 s** or **+0.1 s** to find a clear frame, choose **Use paused replay graphic**, and run **Find moments**. This optional scan takes longer.

## Make a match supercut

1. Tick **In supercut** beside the clips you want in **Review queue** or **All suggestions**. Labelling a play **Goal**, **Save**, **Near miss**, **Big chance** or **Other moment** also selects that observation. **False alarm** deselects it.
2. Use **Select review queue** to include the queue’s clips, skipping observations marked **False alarm**. Use **Clear selection** to start again. The summary shows the resulting running time.
3. Choose **Preview supercut** to build and play the continuous cut with sound in the page. Choose **Export supercut MP4** to download it as H.264 video with AAC audio. Windows play in match order. MOTD joins overlapping or adjoining windows so each passage plays once.

Supercut encoding runs locally and can be cancelled. Save the MP4 and use **Save review JSON** if you want a record of your selections and labels before switching recordings or closing the app.

## Put it to work

- **Match host.** After a replay, check the goals, keep the save and near miss that tell the story of the match, and export a recap for the people you watch with.
- **Coach or team analyst.** From club-owned footage, mark a chance the team built well and the defensive sequence that led to a shot. Preview the build-up before you export a short reel for a team review. Keep the review JSON with your notes if you need the elapsed file times later.

Use footage you have permission to record and share. MOTD keeps the recording, captions, clips and review on your computer. To give someone the tool, choose **Share app file** or attach `MOTD.html` to a private message. **Save HTML** saves a clean copy of the app. Share exported footage through a private channel with people you have permission to share it with.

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

Use this optional terminal step if you need to create captions from the English commentary in your recording. Set up Node.js 22 or newer and npm, install `ffmpeg` and `whisper-cli`, and supply a compatible local Whisper model. Run the command from the repository with the original recording and a new output stem in an existing directory.

```sh
npm run captions -- "recording.mp4" "models/ggml-small.en.bin" "captions/recording"
```

The helper generates English `.srt` and `.vtt` files on the recording's playback clock. Add either file to MOTD's match editor alongside that recording. Append `--cpu` if GPU acceleration is unavailable. The helper keeps media on your computer and leaves existing caption files intact. Review automatic captions for mistakes, especially player names and calls over crowd noise.

## Development

MOTD is a standalone project for testing football recognition and clipping before adopting components in Same End Mk2.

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
