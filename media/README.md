# External video sources

These three recordings give the comparison tool a range of motion and texture. All three Wikimedia Commons file pages list [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The links in the first column identify the exact works.

| Source | Credited author | Local clip | Median frame change |
| --- | --- | --- | ---: |
| [Munich rush hour](https://commons.wikimedia.org/wiki/File:Video_Codec_Test_rush_hour_1080p25.y4m.webm) | Taurus Media Technik | `traffic.mp4` | 2.525 |
| [Northern mockingbirds](https://commons.wikimedia.org/wiki/File:NOMO_feeding.webm) | auburn | `birds.mp4` | 11.218 |
| [Speedboat from above](https://commons.wikimedia.org/wiki/File:Aerial_Shot_Of_Sea_With_Speedboat.webm) | bellergy | `boat.mp4` | 0.720 |

Each local clip contains seconds 1 through 9 (exclusive) relative to the first decoded video frame. FFmpeg resampled the source to 20 fps, resized it to 480 × 270 and encoded it as silent H.264 at CRF 17. No timing faults were added to these three files. The reference clips alone cannot establish any original camera or network latency. Any deliberately delayed outputs made from these clips are separate test cases.

Frame change is the mean absolute difference in grayscale values (0–255) between adjacent 64 × 36 area-resampled frames. The table gives the median of 159 comparisons per clip. The gentle motion in the aerial shot makes small timing differences harder to distinguish. All 160 thumbnails in each clip were byte-distinct on the test system. Distinct thumbnails may still look alike.

## Verify the bundled files

Use Python 3.11+, FFmpeg with libx264 and ffprobe on your PATH. Run from the `FrameCheck` directory.

```sh
python media/fixtures.py
```

This offline check decodes all 480 frames, validates each presentation timestamp against the 50 ms grid, computes the motion statistics and checks the MP4 digests in [sources.json](sources.json). The manifest records the Commons page, direct media URL, author, license, source offset in seconds and SHA-256 digests of both the original WebM and the local MP4.

## Reproduce the conversion

```sh
python media/fixtures.py --rebuild media/raw/rebuilt --fetch
```

Choose a fresh output directory for each run. With `--fetch`, curl downloads only missing source files from Wikimedia Commons (about 44 MB total). For an offline rebuild, place the original WebM files at `media/raw/{traffic,birds,boat}.webm` and omit `--fetch`. The script verifies every source hash before encoding and reports any clip hash mismatch. It leaves the supplied MP4s unchanged.

The recorded hashes reproduced exactly with FFmpeg 9.1-full_build-www.gyan.dev on Windows. Different builds of FFmpeg or x264 can change encoded bytes. A mismatch requires checking the new output before using it as a replacement. Keep `media/raw/` out of any distribution.
