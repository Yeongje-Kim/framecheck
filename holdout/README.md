# Fourth recording held out for confirmation

Both CLI versions flagged all five clips with an injected delay of at least 450 ms. Of three clips under the limit, one cleared and **two required review**. Six of eight clips received a correct decision and two remained unresolved. The same results on this source provide no evidence of an advantage for either color conversion.

| Injected condition | First actual ≥450 ms | First flag | Decision by both |
| --- | ---: | ---: | --- |
| Re-encode only | None | None | Clear |
| 250 ms | None | None | Hold |
| 400 ms | None | None | Hold |
| 450 ms | 2.55 s | 2.55 s | Flag |
| 650 ms | 5.20 s | 5.20 s | Flag |
| Freeze | 3.80 s | 3.80 s | Flag |
| Single delayed sample | 5.95 s | 5.95 s | Flag |
| 600 ms, CRF 35 | 1.85 s | 2.50 s | Flag |

Compression delayed the first flag by 650 ms in the final case. Across the eight clips, 104 of 117 delayed samples were flagged and 13 held. Of 1,163 samples under the limit, 1,135 cleared and 28 held. Neither variant made a false clear or false flag here. Sample counts share one recording and cannot establish a population error rate.

Two additional clips violated the required alignment. The geometry shift returned hold for every sample. An advanced output returned hold for 149 samples and clear for 11. Both clips returned hold overall. These two checks cannot guarantee discovery of an incorrect start time or framing.

## Source and scope

The [plan](plan.md) fixed this source, the eight onsets and two misalignment probes before fetching footage. [Geisir.webm](https://commons.wikimedia.org/wiki/File:Geisir.webm) was filmed in Iceland by Vicartb and released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). We verified the original against the SHA-1 listed by Wikimedia Commons. The [report](report.json) records both original and derived digests.

The supplied [reference](geisir.mp4) is a silent, square-pixel 480 × 270 rendition of seconds 3 to 11 relative to the first decoded video frame at 20 Hz. The source uses 1440 × 1080 samples with 4:3 pixel aspect ratio for a 16:9 display. All timing changes are controlled edits to real footage. They provide no evidence of the original camera or playback latency.

## Reproduce

The exact original engine and two CLIs reside in `locked/`. The runner checks their recorded digests and also checks that the current CLI, including the later input validation guards, gives the same outcomes as the locked color-corrected version on all ten comparisons.

From FrameCheck, run with Python 3.11, Node.js and FFmpeg including ffprobe and libx264.

```powershell
python -B holdout/run.py
python -B holdout/run.py --rebuild --fetch
```

The first command uses the bundled reference offline. The second also downloads the [original WebM](https://upload.wikimedia.org/wikipedia/commons/4/4c/Geisir.webm) once to the excluded `holdout/raw/` cache and checks the reference conversion. Both regenerate the time maps and encoded outputs in a temporary folder, invoke both CLIs, and compare their decisions and file hashes to the report. The timing maps are withheld from the CLIs. Use the exact packaged source files, including their line endings. Byte comparisons were tested with FFmpeg 9.1-full_build-www.gyan.dev and Node 24.14.0. Other encoder builds can change output bytes.
