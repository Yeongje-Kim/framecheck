# Playback interruptions in public streaming logs

This companion CLI tests one decision for an engineer working with periodic buffer reports. Given 13 review slots, which playback traces should be opened first?

On the second date, 13 low-buffer candidates contained 13 traces with a recorded rebuffer. The longest-message-gap queue found five, and the largest timer-count queue found four. **Nine of the 22 interrupted traces remained outside the 13 slots.** If a player already records reliable interruption events, filter those directly. This comparison applies when reviewers only see periodic buffer data.

## Reproduce

Run from this directory with Python 3.10 or newer. There are no package dependencies.

```powershell
python -B -m unittest -v test_puffer
python -B puffer.py --download --verify
```

The first benchmark run retrieves two 8 MiB prefixes from the public Stanford Puffer bucket. Verified copies stay in the local `raw/` cache, excluded from distribution. Use `python -B puffer.py --verify` offline with that cache. Verification compares every field with [report.json](report.json), including the queue order and source hashes. Use `python -B puffer.py --csv client_buffer.csv --out review.json` on a compatible local CSV. Queue entries identify streams by 1-based order of first appearance of the session and index pair. The report omits identifiers.

## Data and protocol

[Stanford Puffer](https://puffer.stanford.edu/results/) releases anonymized playback telemetry. Its [data description](https://puffer.stanford.edu/data-description/) explains the client events, server receipt timestamps and irregular timer reports. See also [Yan et al., NSDI 2020](https://www.usenix.org/conference/nsdi20/presentation/yan).

Both samples use byte ranges 0 through 8,388,607 of the stored gzip object, inclusive, retaining only complete CSV lines. These are **storage prefixes**. They can contain partial streams and do not constitute random samples or full days. The source links below point to the **full** objects. The CLI requests only the prefixes and checks SHA-256 before processing.

- [Development source, starting November 4, 2019 at 11 UTC](https://storage.googleapis.com/puffer-data-release/2019-11-04T11_2019-11-05T11/client_buffer_2019-11-04T11_2019-11-05T11.csv). SHA-256 of prefix `2d89fa019c6c18071218d868a85421fcc884d1385bf92c0f5bc6224c82195ebb`.
- [Held-out source, starting April 11, 2020 at 11 UTC](https://storage.googleapis.com/puffer-data-release/2020-04-11T11_2020-04-12T11/client_buffer_2020-04-11T11_2020-04-12T11.csv). SHA-256 of prefix `d4facb079e55e6ac2b1c18bd2d27a86816ab97e8d032efd51b0998fda1a3ddf5`.

The [protocol](plan.md) was set after inspecting the first sample and before fetching the second. Startup defines the observation window. Count timer reports with at most 100 ms of remaining buffer. Rank by that count, excluding zero counts. Neither the explicit rebuffer or play events nor cumulative rebuffer time enter the score. The two comparison queues use the largest gap between consecutive timer receipts, or the most timer reports. All three use the same cap of 1% of eligible streams, rounded up. The comparison uses simple heuristics and does not establish superiority to specialized playback analytics.

| Metric | Development | Held out |
| --- | ---: | ---: |
| Complete CSV data rows | 1,448,719 | 1,407,174 |
| Stream fragments | 1,397 | 1,279 |
| Without exactly one startup | 29 | 21 |
| Fewer than two subsequent timers | 12 | 10 |
| Eligible fragments | 1,356 | 1,248 |
| Fragments with any rebuffer event | 14 | 22 |
| Recorded rebuffer events | 65 | 178 |
| Events lacking valid completion | 2 | 6 |
| Fragments with completed interruption ≥450 ms | 12 | 17 |
| Review slots | 14 | 13 |
| Low buffer, interrupted fragments / reviewed | 13 / 13 | 13 / 13 |
| Longest gap, interrupted fragments / reviewed | 4 / 14 | 5 / 13 |
| Most timers, interrupted fragments / reviewed | 1 / 14 | 4 / 13 |
| Completed ≥450 ms found by the three queues respectively | 12, 4, 1 | 11, 4, 2 |

Without the review cap, a positive low-buffer count marked 13 of 14 interrupted fragments in development and all 22 on the second date. The first low-buffer timer was within 500 ms of the first rebuffer receipt for 12 of 14 and 20 of 22. These times refer to server receipt. The client counter difference between a rebuffer and its following play event gives the secondary interruption duration, excluding startup.

## Scope

This is a log analysis of actual streaming sessions. The timer signal and event labels come from the same player and may share logic. Intermittent reporting, tab inactivity, file order, repeated users and incomplete streams can bias the result. There is no independent camera or display clock. The 450 ms secondary criterion describes one completed interruption. It cannot establish frame age, validate the pixel comparator, count human participants or measure time saved by a reviewer.
