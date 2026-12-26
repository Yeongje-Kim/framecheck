# Unseen live-action holdout

Plan fixed before fetching or decoding [Geisir.webm by Vicartb](https://commons.wikimedia.org/wiki/File:Geisir.webm). Wikimedia Commons lists CC0 and SHA-1 56c8fe44e1782f53cf9fd74e8efc8ad6798d9cf2.

Take the 8 seconds starting at 3 s. Scale to 480 × 270 at 20 Hz, encode H.264 CRF 17, no audio. Use the 160 resulting reference frames as input for eight independently encoded outputs. Record the source index before encoding, use CRF 23 unless specified, and compare against a 450 ms inclusive threshold. All indices are zero based, from the start of the excerpt.

| Kind | First manipulated index | Change |
| --- | ---: | --- |
| clean | none | Re-encode only |
| short | 28 | Delay 5 samples for 36 samples |
| below | 87 | Delay 8 samples for 36 samples |
| boundary | 51 | Delay 9 samples for 36 samples |
| moving | 104 | Delay 13 samples for 36 samples |
| freeze | 68 | Repeat frame 67 for 16 samples |
| brief | 119 | Delay 10 samples for 1 sample |
| lossy | 37 | Delay 12 samples for 36 samples, CRF 35 |

Two out-of-contract tests must be reported separately. A spatial mismatch shifts every output 24 pixels left and pads right with black while delaying 10 frames from index 47 for 36 frames. A future mismatch advances every frame by 6 frames and clamps at the end. Invoke the CLI as aligned to simulate an incorrect user assertion. A clear result on either is a diagnostic failure. A flag here is also unsupported.

Compare unmodified bounds decisions from before-color-fix.cjs and check.cjs with engine.js. For each include positive and negative clip counts, holds, false clears and flags, exact first positive sample matches, plus sample-level confusion. Do not adjust thresholds or choose a second excerpt after seeing results. These are injected conditions in one new source, not independent field failures.

Locked SHA-256 files

- engine.js `64ab74bd0bb82ad4d2f9e5e23673949c0760cb0b53e9e7583222169e32a0f870`
- check.cjs `dbdf15d91df7ad189ba280b077b99bf4e779875068355c213e62c26245806642`
- before-color-fix.cjs `310ad9230f30cf1b2d5ba75447f06126527434c668bb8f7f69f3d587f2c9728c`
