# Does the queue policy change what a viewer receives?

A local Windows sender played the same [Munich traffic recording](../media/README.md) in nine real-time runs. We sent each frame through a TCP socket, logged the image available after processing, and gave FrameCheck only the resulting pairs of recordings. A 65 ms processing wait deliberately overloaded the consumer. Backlog and frame selection arose from the measured execution.

**For a live preview, dropping obsolete work kept the newest content within the 450 ms limit.** Under load, a first-in, first-out queue reached 2,100–2,250 ms of content lag. Keeping only the newest waiting frame held peak lag to 150 ms in all three repetitions at the cost of omitting 123 of 480 frames before decoding. For an archive requiring every frame, that tradeoff would discard evidence.

## Recorded results

Each row represents 160 observations. Time of first flag is relative to the paired MP4s. Peak gap, peak age and maximum posting error are in milliseconds. “Late” counts frames that became available after the last sampling instant, including the final queue drain. These differ from frames deliberately skipped before decode.

| Run | Flags | First | Peak gap | Peak age | Skipped | Late | Posting error |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [1-fifo](runs/1-fifo/summary.json) | 129 | 1.55 s | 2100 | 2124.5 | 0 | 42 | 9.68 |
| [1-idle](runs/1-idle/summary.json) | 0 | — | 0 | 24.9 | 0 | 0 | 11.36 |
| [1-latest](runs/1-latest/summary.json) | 0 | — | 150 | 174.8 | 40 | 2 | 14.25 |
| [2-fifo](runs/2-fifo/summary.json) | 130 | 1.50 s | 2150 | 2174.0 | 0 | 43 | 17.62 |
| [2-idle](runs/2-idle/summary.json) | 0 | — | 0 | 24.9 | 0 | 0 | 15.26 |
| [2-latest](runs/2-latest/summary.json) | 0 | — | 150 | 174.8 | 41 | 2 | 12.05 |
| [3-fifo](runs/3-fifo/summary.json) | 130 | 1.50 s | 2250 | 2274.4 | 0 | 45 | 10.80 |
| [3-idle](runs/3-idle/summary.json) | 0 | — | 0 | 24.8 | 0 | 0 | 11.20 |
| [3-latest](runs/3-latest/summary.json) | 0 | — | 150 | 174.8 | 42 | 2 | 14.98 |

Across 1,440 samples there were 389 flags, 1,051 below-limit decisions and no holds. The sampled frame IDs and independently timestamped content ages both gave the same classifications at 450 ms. The first over-limit sample in each loaded FIFO run matched exactly. All reference frame gaps fell inside the detector's reported intervals. These are repeated observations of one scene under one setup. They do not estimate general accuracy or time saved by a person.

## Three clocks behind a decision

* **Frame gap** is the difference in source frame numbers between the reference and the image visible to the receiver at a sampling instant, multiplied by 50 ms. This is the primary target when comparing the two recordings.
* **Content age** starts when the sender posts the received image and ends at the sampling instant. Even a perfectly current picture can be 25 ms old at the center of a frame interval.
* **Processing latency** ends when the receiver publishes a processed frame. A viewer may continue seeing it until the next frame is ready. If we used processing latency of the currently visible frame as the target, eight flags would precede that threshold. The first warning would occur 100–150 ms early. The [per-run results](runs/summary.json) retain this discrepancy.

The maximum source posting error relative to the intended schedule was 17.62 ms. The largest difference between a frame gap and the corresponding difference in source posting times was 16.97 ms. Even a correct limit decision on this grid cannot resolve every shorter event. The experiment ends at software availability on one host. External network jitter, camera exposure, display scanout and physical glass-to-glass latency remain unmeasured.

## Capture and independent replay

1. Verify the reference MP4 against the [source manifest](../media/sources.json). Decode 160 source frames and prepare JPEG packets at quality 95. Each packet carries a sequence number outside its pixels.
2. Post at 20 Hz over TCP on 127.0.0.1. A separate reader drains the stream into a queue. All threads use Windows QueryPerformanceCounter through Python's monotonic performance counter. The receiver records arrivals, JPEG decoding and availability after processing. All 1,440 packets arrived.
3. Prime the first frame immediately. In `idle`, decode each subsequent packet with no added wait. In `fifo`, append a 65 ms wait after every subsequent decode. In `latest`, keep the same wait and take the newest queued packet whenever the worker becomes free. Each mode occupied each run-order position once.
4. Sample the latest posted and available pictures on a shared clock at 25, 75, …, 7,975 ms. Save silent 20 fps H.264 videos starting at PTS zero. A missing initial image aborts the run. Continue to log deliveries until the queue is empty.
5. Check the raw file hashes and reconstruct each sample from the event log. Run the [CLI](../check.cjs) in a separate process with the two MP4s, the alignment assertion and the 450 ms limit. Join the decisions back to the logs only after analysis.

[manifest.json](runs/manifest.json) contains the environment, order and capture hashes. Each run folder contains `events.csv` in nanoseconds relative to the shared clock origin, `samples.csv` with sampled frame IDs and three timing measures, `ref.mp4`, `out.mp4`, `score.csv` with the independent decisions, and `summary.json`. Blank receiver timestamps mean intentional skips. Aggregate [summary.json](runs/summary.json) records the versions of the scoring code by SHA-256.

## Run locally

From the FrameCheck directory, use Python 3.11+, Node.js and FFmpeg with ffprobe. Replaying the saved recordings requires only the Python standard library and those executables. The command rewrites scores and summaries and preserves the recorded events and videos.

```sh
python loopback/score.py
```

A fresh capture also requires OpenCV and NumPy. The recorded build used OpenCV 5.0.0 and NumPy 2.4.6. Choose an unused folder. Each repetition runs all three modes. The default is three repetitions.

```sh
python loopback/capture.py loopback/new-run
python loopback/score.py loopback/new-run
```

Actual timestamps, frame omissions and encoded file hashes can change with machine load. To inspect one pair directly, use the following command. An exit code of 1 indicates that the CLI found an over-limit frame.

```sh
node check.cjs --aligned loopback/runs/1-fifo/ref.mp4 loopback/runs/1-fifo/out.mp4 450
```
