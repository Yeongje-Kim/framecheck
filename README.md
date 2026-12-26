# FrameCheck

**Find the first confirmed delay in a video feed.** Open a source recording and its output side by side, inspect the images on either side of the delay limit, and export the evidence. Your own videos stay on your device.

[Open FrameCheck](https://framecheck-genhacks.vercel.app/) · [Watch the 112-second demo](https://framecheck-genhacks.vercel.app/demo/) · [Read the guide](https://framecheck-genhacks.vercel.app/README.html) · [한국어로 열기](https://framecheck-genhacks.vercel.app/#ko)

## How far behind are the cars?

The cars in the [first recorded run](loopback/runs/1-fifo/) keep moving as the receiver falls **2.10 seconds behind**. A check for frozen frames would miss the growing queue. FrameCheck matches each output image to the source to find where the gap first reaches the chosen limit.

[![FrameCheck comparing the source and received traffic video at the first confirmed delay](demo/overview.png)](https://framecheck-genhacks.vercel.app/)

### Try it in a minute

1. Start with **View prior output**. Output #30 shows source #22. The 400 ms gap is within the 450 ms limit for this example.
2. Choose **View first problem**. Output #31 at 1.55 s still shows source #22 from 1.10 s. Nine samples × 50 ms = **450 ms**. Reaching the limit counts as a problem.
3. Move to #51 and select **Use current #51**. That image is 700 ms behind its source. Your [selection](demo/selection.png) is 1.00 s after the first flag. **Use suggested #31** [moves the selection back](demo/comparison.png). **Save evidence** keeps both the detector's result and your chosen output in JSON. **Sample CSV** marks your chosen row.
4. Return to **View first problem**, then choose **Restore same time** and **View log peak**. At 7.95 s the receiver is 2,100 ms behind. Choose **Compare latest first**. At the same instant the gap is 100 ms. This receiver skipped 40 frames in that run.

### Which frames can you afford to skip?

We sent the same traffic clip through a local TCP connection nine times. For the loaded runs, each decode incurred an additional 65 ms wait. A separate log recorded which image was available at every sampling instant.

| Receiver policy | Runs | Peak gap per run | Skipped before decode |
| --- | ---: | ---: | ---: |
| No added wait | 3 | 0 ms | 0 / 480 |
| Process every frame in order | 3 | 2,100–2,250 ms | 0 / 480 |
| Take the newest waiting frame | 3 | 150 ms | 123 / 480 |

Taking the newest frame kept this preview under the limit. An archive that needs every frame should have its own recording path. The video decisions agreed with the independent logs at all 1,440 sampled positions in this setup. The matcher saw only the paired videos.

[Inspect the protocol](loopback/README.md) · [Read the measurements](loopback/runs/summary.json) · [Check the first run sample by sample](loopback/runs/1-fifo/score.csv)

## Review your own recordings

Choose **Open my videos** and select two synchronized recordings of the same view, each up to 30 seconds long. Use the same start time, duration, speed, aspect ratio and framing. Begin with no backlog from before capture. A clock offset or a crop can look like a delay. Set the limit for your application. The example's 450 ms is an experiment setting.

The [matcher](engine.js) samples both videos every 50 ms and compares 64 × 36 luminance images. Repeated images can match several earlier source frames. FrameCheck retains the range of plausible delays.

| Decision | What the evidence supports |
| --- | --- |
| Clear | Even the largest plausible gap falls below the limit. |
| Flag | Even the smallest plausible gap reaches or exceeds the limit. |
| Hold for review | The range crosses the limit, the match is poor, or a future image fits substantially better. |

The first flag is the **first confirmed** problem. Earlier uncertain samples stay visible for review. Compression, cuts and low motion can obscure the true start. Events shorter than 50 ms can fall between samples. The measurement covers relative picture delay. Physical camera-to-display latency and network transit time require independent timing measurements.

## Run locally

[Download the offline viewer](https://github.com/Yeongje-Kim/framecheck/releases/latest/download/FrameCheck-Offline.zip), extract the ZIP and open **FrameCheck.html** in Chrome or Edge. All 27 example pairs, the demo and the guide are included.

### Build from source

Use Node.js 24 and FFmpeg with `ffprobe` on your path. The browser and command line share the matcher. No npm packages are required.

```sh
git clone https://github.com/Yeongje-Kim/framecheck.git
cd framecheck
node build.cjs
```

Open the generated `FrameCheck.html` in Chrome or Edge. It includes the analysis code and 27 example pairs for offline use. The separate trial link opens the hosted study. To build the static website with Python 3.11, run `python -B web-build.py` after the offline build and serve `dist/`. Run `python -B offline.py` to package the offline viewer.

### Use the command line

```sh
node check.cjs --aligned loopback/runs/1-fifo/ref.mp4 loopback/runs/1-fifo/out.mp4 450
```

The first file is the source. The second is the received video. Both tracks must start at timestamp zero. With `--aligned` you confirm the recording conditions above. The last argument sets the limit in milliseconds. This run returns JSON with `"status": "flag"` and `"first": 31`. Output positions start at zero.

| Exit code | Meaning |
| ---: | --- |
| 0 | All samples clear |
| 1 | At least one flag, expected for the example above |
| 2 | No flag and at least one unresolved sample |
| 3 | Invalid input or decoding error |

Browser seeking and FFmpeg can select slightly different frames. Use the CLI with a fixed decoder version for repeated measurements.

## How well does it find the start?

We introduced known timing changes into [three public recordings](media/README.md). Of the 24 output clips, 15 reached the limit. The matcher had no access to the timing maps.

| Method | Delayed clips flagged | Acceptable clips flagged | Unresolved clips | Exact starts |
| --- | ---: | ---: | ---: | ---: |
| FFmpeg freeze detection | 3 / 15 | 0 / 9 | 0 | 1 / 15 |
| Single closest image | 15 / 15 | 1 / 9 | 0 | 15 / 15 |
| FrameCheck with a range of matches | 14 / 15 | 0 / 9 | 2 | 12 / 15 |

FFmpeg checks the output alone for freezes. The other two methods also need a synchronized source. Picking the closest image found every start here but raised a false alarm. The range rule avoided that false alarm and left one delayed clip and one acceptable clip unresolved.

Reviewing every flagged and unresolved sample would cover 430 of 3,840 positions, including all 351 delayed positions. Of those, 47 needed review. This counts samples only. We have yet to establish whether people save time.

- **[Controlled results](benchmark.json)** include per-clip outcomes, the two baselines and alignment probes. [The benchmark script](benchmark.cjs) shows how the comparison works.
- **[Fourth recording](holdout/README.md)** tested a separate scene. FrameCheck flagged all five delayed clips and held two of three acceptable clips. Heavy compression pushed one first flag 650 ms past the actual start.
- **[Review exercise](https://framecheck-genhacks.vercel.app/pilot-v4/Pilot.html)** tests whether showing the prior frame, the first flag and an editable selection helps people mark the right moment. The design came from a pilot in which a reviewer spotted a delay but chose an output one second late. Accuracy gains remain unverified.

### Reproduce the checks

Run these offline from the repository root with Python 3.11, Node.js and FFmpeg. The interface tests read the generated HTML. The fixture check validates the bundled source clips against their recorded hashes.

```sh
node build.cjs
node --test test.cjs review-ui.test.cjs threshold.test.cjs onset.test.cjs
python -B -m unittest discover -s field -p test_puffer.py
python -B media/fixtures.py
```

For a full rerun, use a working copy. The benchmark and replay commands rewrite their reports. The holdout checks encoded bytes, which can vary by encoder build. See the [recorded environment](holdout/README.md#reproduce).

```sh
node benchmark.cjs
python -B loopback/score.py
python -B holdout/run.py
```

## Related work

The [Puffer study](field/README.md) ranks playback traces for a limited review budget using public buffer logs. It evaluates a separate task. The [QNX case study](https://framecheck-genhacks.vercel.app/QNX.html) describes an earlier rear-camera warning workflow. FrameCheck runs independently of QNX. The demo reuses the opening cabin illustration and closing exterior illustration from the creator’s earlier QNX Figma project.

[Sources and development credits](NOTICE.md) · [Opening image](demo/FrameCheck-Cover.jpg) · [English captions](demo/FrameCheck-Demo.en.srt) · [Korean captions](demo/FrameCheck-Demo.ko.srt)
