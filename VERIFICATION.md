# Verification for v0.1.0

## Capture and export

Desktop Chrome on macOS recorded a separate, playing browser tab with its native display-capture API. The test produced about 8.66 seconds of moving H.264 picture and non-silent AAC sound. The app opened the saved recording in the editor. Automation used a dedicated local browser file handle in place of the operating system's filename dialog. A full-match-length uninterrupted recording and a physical mobile device were outside this test.

On a two-hour recording, the editor exported three goals as 30.000-second MP4s. Each H.264 video and AAC audio track was 30.000 seconds. Frame and sound comparisons at multiple points matched the requested source windows. In additional exports the source seek fell both on and between keyframes, and one export finished at the end of the match. In the last case the audio in the source ended roughly 28 ms before the picture; the resulting clip kept that timing. A seven-second test file exported at its own length. A cancelled export could be retried.

The standalone HTML opened offline and the integrated recording and clipping tests made zero HTTP requests. Save HTML and the download fallback for Share produced files that reopened offline. The native share sheet was outside the automated checks.

## Recognition

- **Score graphic.** An early selection around both digits on a fixed broadcast scoreboard produced three score-change candidates on a three-goal match. All three exported windows contained the finish and there were no extra score-change candidates on this match. The first changed sample arrived five to ten seconds after the scoring action. These are candidate times in the recorded file.
- **Crowd audio.** An early ranking rule saturated and selected a cluster in the first half. Ranking now reserves space across the recording. The revised scan returned 18 crowd reactions spread across the two-hour game. None of their default clip windows contained one of the three goals. Crowd output is a separate review list of lower-confidence moments.
- **A second scoreboard layout.** An isolated tracker check used a different five-goal recording, with widely separated digits, a period indicator and a scoreboard whose background changed. It produced two suggestions, both too late for the default clips to contain their goal actions. This check used independently decoded frames and the same tracker code. Score graphics can change late enough to miss the action even when a change is detected.
- **Commentary.** A second full-match transcript exposed missed goal calls. The revised English rules recognise direct finishes and scoreline changes and filter hypothetical or historical wording. A caption-only check moved from zero to three goal candidates across five annotated goals, with all three candidate times inside the annotated goal windows. Two clips contained the entire reference interval and the third ended 0.46 seconds before the annotation ended. Two goals still had no possible-goal caption candidate. The same transcript helped guide this revision, so this measures a regression fix on a known fixture.

## Before integrating with Same End Mk2

Use the review JSON and the local evaluator on unseen broadcasts. Keep goals, worthwhile chances, duplicates, missed actions and false alarms distinct. Score timing and commentary lag vary by source. These checks qualify a first standalone editor; integration with live Same End capture still needs its own tests.
