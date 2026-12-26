# Sources and development credits

## Project scope

FrameCheck was developed for GenHacks. The project includes a general video matcher, browser review, command line tool, recorded experiments and user exercises. The public checkout includes the review tool, test cases and experiment reports. The user exercise is hosted separately. Individual participant responses are excluded.

The earlier Rearview project for STEM For Tomorrow included a QNX camera guard, replay viewer, recorder and logs. The [case study](https://framecheck-genhacks.vercel.app/QNX.html) explains how that work relates to video review. The earlier code, camera frames and private logs are outside this distribution.

The [opening cabin view](demo/FrameCheck-Cover.jpg) and the exterior view on the closing thank-you screen reuse the creator’s illustrations from the earlier QNX Figma project. The 2.1-second result comes from the local TCP experiment with Munich traffic footage. The demo combines recordings and actual application captures with an added cursor to show where to click.

## Recordings

The experiments use edited excerpts of four works released under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

| Recording | Author | Use |
| --- | --- | --- |
| [Munich rush hour](https://commons.wikimedia.org/wiki/File:Video_Codec_Test_rush_hour_1080p25.y4m.webm) | Taurus Media Technik | Controlled pairs, TCP replay, interface captures and demonstration |
| [Northern mockingbirds](https://commons.wikimedia.org/wiki/File:NOMO_feeding.webm) | auburn | Controlled pairs |
| [Speedboat from above](https://commons.wikimedia.org/wiki/File:Aerial_Shot_Of_Sea_With_Speedboat.webm) | bellergy | Controlled pairs |
| [Geisir](https://commons.wikimedia.org/wiki/File:Geisir.webm) | Vicartb | Held-out comparison |

The excerpts were trimmed, resampled, resized and re-encoded without their original audio. Controlled outputs contain deliberate timing changes. The original footage does not establish the original camera or network delay. See the [source manifest](media/sources.json), [conversion notes](media/README.md) and [holdout report](holdout/report.json) for provenance and checksums.

The separate [playback log experiment](field/README.md) uses data from [Stanford Puffer](https://puffer.stanford.edu/data-description/). The repository includes the protocol and aggregate results. Raw downloads stay outside the distribution.

## Tools and design

The review tool uses JavaScript, HTML, CSS, browser media and canvas APIs, Node.js, FFmpeg and ffprobe. The experiments and demo also used Python, OpenCV, NumPy and Pillow. Prior Figma layouts for QNX Rearview, Kiashop, data center commissioning and Kia PV5 informed the interface.

OpenAI Codex assisted with implementation, design, testing, documentation and demo production. ElevenLabs generated the English narration with the project creator’s own voice model. The matcher uses deterministic image comparisons and runs locally without a hosted model.
