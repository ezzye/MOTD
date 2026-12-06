# Recognition and clipping verification

## v0.5.0 goal tracking and close chances

Two full development recordings were scanned in the offline desktop editor. Each used its existing English captions, an early score-digit selection and its original replay graphic. Synthetic tests exercise score graphic movement and resizing, cropped image edges, absent graphics, close-range finishes, repeated keeper commentary, separate keeper contacts and saves onto the post. The dedicated score tracker found five score changes in one full recording and three in the other. Each of the eight corresponding goals fell within its 30-second window. The largest difference between the estimated goal time and the previously checked action time was six seconds.

A double save requires a separate call for the follow-up after the first save. The review JSON keeps both action estimates and the captions that distinguish them. An analyst can review the two stops in the same 30-second clip. The times are approximate because the broadcaster can update the score or describe contact after the ball moves.

Both ranked predictions were frozen before applying the two reference lists. A correct label required a separate prediction of the right type within 12 seconds of the reference and within a clip containing that action. The five-goal recording reached 11/11 (five goals, five saves and one near miss) by clip 10 of 20, or five minutes of review. Its previous version correctly labelled 3/11 in 19 clips. The other recording retained 14/14 (three goals, nine saves and two near misses) by clip 14 of 15, or seven minutes. The total number of clips includes additional suggestions outside each selective reference list. These are development recordings. Accuracy on unseen broadcasts remains unmeasured.

## v0.4.0 automatic clip types

The offline Chrome editor was run on a full recording with aligned local captions and a saved scoreboard and replay-graphic calibration. The displayed queue and exported review agreed on the primary labels and clip windows. The app exported a clip with its predicted goal type in the filename. FFprobe measured 30.000 seconds of H.264 video and 30.000 seconds of AAC audio.

Synthetic cases cover a save and a rebound goal in one clip, doubtful commentary, a save onto the woodwork, uncertain attacking passages and manual marks. A separate offline browser check verified that an untyped manual mark retained the reviewer's choice when switching views. Saving and reopening the app and the file-sharing download fallback were also checked.

## v0.3.0 review workload

The offline editor was rerun on the full two-hour development recording with the same captions, score crop and single replay graphic as the v0.2.0 run. Neither the reference list nor its timestamps were inputs to the scan, grouping or ranking. An independent comparison scored the queue in the order shown in the UI.

| Measure | v0.2.0 default list | v0.3.0 default queue |
| --- | ---: | ---: |
| Clips presented | 66 | 15 |
| Clips watched to see all 14 reference actions | 61 | 14 |
| Viewing time to that point at normal speed | 30 min 30 sec | 7 min |
| Actions with the correct event type | 12/14 | 14/14 |

The 14 references comprise three goals, nine saves and two near misses. Thirteen different 30-second videos cover those 14 actions because a save off the post and the ensuing rebound goal share a clip. The queue also contains two verified off-list attacks. One ranks ninth and the other fifteenth. Another known off-list shot remains in the full 67-suggestion list. The rank of the final benchmark action can only be determined after comparison with the independently marked reference.

The visual check found two additional save labels across 17 commentary-led windows. In one, the approaching ball disappeared as the keeper lowered in front of the goal. In the other, the trajectory approached the keeper, the ball was briefly obscured, and a small ball-shaped region was tracked again nearby. The estimated intervention times differed from the independently checked action times by 0.04 and 0.44 seconds. Nine additional comparison windows produced no visual save label. The visual rule was developed on this recording and requires compatible pitch views and colours.

## v0.2.0 save and near-miss benchmark

A two-hour replay had three listed goals and nine listed saves. Two additional near misses were verified from live footage and replays. The recording’s audio was transcribed locally with Whisper large-v3-turbo. Repetitive sections were transcribed again in short windows using the audio and a second English model. Neither step received the event list. The same aligned English captions and score-digit crop were used for the two version comparisons below. The optional replay scan used one full-screen replay graphic selected from the recording. Each version generated candidates across the whole file before they were compared with the reference times.

| Run | Reference actions found by related proposals | Proposed clips | Proposed clips containing no reference action* |
| --- | ---: | ---: | ---: |
| v0.1.0, audio and score digits | 3/14 | 21 | 17 |
| v0.1.0, add local captions | 4/14 | 38 | 33 |
| v0.2.0, same captions and score digits | 13/14 | 37 | 22 |
| v0.2.0, also select a replay graphic | 14/14 | 66 | 47 |

*The count is of proposed 30-second clips containing none of the 14 reference actions. The reference list omits some real chances. The bigger replay queue also includes ordinary play, fouls, and repeats.

The full scan gave correct event types for three goals via score changes, seven saves, and both near misses. An additional save was found via an unclassified attacking call and another via a verified replay. Each of the 14 selected candidates contained the relevant live action inside its default 30-second window. A save onto the post and the ensuing rebound goal are separate actions in one move. The recogniser used a live woodwork call and subsequent commentary confirming a keeper touch to identify the save separately from the score change. A further off-list goalkeeper intervention was independently confirmed on video.

The rules were developed against this fixture. These figures describe this replay and its English captions. They do not establish recall or precision on another match. The recording, its transcript and the exported clips were kept local.

## Earlier v0.1.0 checks

### Capture and export

Desktop Chrome on macOS recorded a separate, playing browser tab with its native display-capture API. The test produced about 8.66 seconds of moving H.264 picture and non-silent AAC sound. The app opened the saved recording in the editor. Automation used a dedicated local browser file handle in place of the operating system's filename dialog. A full-match-length uninterrupted recording and a physical mobile device were outside this test.

On a two-hour recording, the editor exported three goals as 30.000-second MP4s. Each H.264 video and AAC audio track was 30.000 seconds. Frame and sound comparisons at multiple points matched the requested source windows. In additional exports the source seek fell both on and between keyframes, and one export finished at the end of the match. In the last case the audio in the source ended roughly 28 ms before the picture; the resulting clip kept that timing. A seven-second test file exported at its own length. A cancelled export could be retried.

The standalone HTML opened offline and the integrated recording and clipping tests made zero HTTP requests. Save HTML and the download fallback for Share produced files that reopened offline. The native share sheet was outside the automated checks.

### Recognition

- **Score graphic.** An early selection around both digits on a fixed broadcast scoreboard produced three score-change candidates on a three-goal match. All three exported windows contained the finish and there were no extra score-change candidates on this match. The first changed sample arrived five to ten seconds after the scoring action. These are candidate times in the recorded file.
- **Crowd audio.** An early ranking rule saturated and selected a cluster in the first half. Ranking now reserves space across the recording. The revised scan returned 18 crowd reactions spread across the two-hour game. None of their default clip windows contained one of the three goals. Crowd output is a separate review list of lower-confidence moments.
- **A second scoreboard layout.** An isolated tracker check used a different five-goal recording, with widely separated digits, a period indicator and a scoreboard whose background changed. It produced two suggestions, both too late for the default clips to contain their goal actions. This check used independently decoded frames and the same tracker code. Score graphics can change late enough to miss the action even when a change is detected.
- **Commentary.** A second full-match transcript exposed missed goal calls. The revised English rules recognise direct finishes and scoreline changes and filter hypothetical or historical wording. A caption-only check moved from zero to three goal candidates across five annotated goals, with all three candidate times inside the annotated goal windows. Two clips contained the entire reference interval and the third ended 0.46 seconds before the annotation ended. Two goals still had no possible-goal caption candidate. The same transcript helped guide this revision, so this measures a regression fix on a known fixture.

## Before integrating with Same End Mk2

Use the review JSON and the local evaluator on unseen broadcasts. Keep goals, worthwhile chances, duplicates, missed actions and false alarms distinct. Score timing and commentary lag vary by source. These checks qualify a first standalone editor; integration with live Same End capture still needs its own tests.
