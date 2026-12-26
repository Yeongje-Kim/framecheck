# Playback log triage protocol

A reviewer has time to inspect one in a hundred playback traces. Can server-side periodic client reports direct them to streams with known playback interruptions? This task measures review yield, with no inference about human speed, camera latency or the pixel matcher.

## Split and decision rule

- Inspect the first 8,388,608 compressed bytes of Stanford Puffer's 2019-11-04T11_2019-11-05T11 client_buffer CSV for development. Use only newline-terminated rows. The prefix is a storage slice, not a random sample or a fixed time window.
- Freeze the following rules before fetching a second prefix of the same length from 2020-04-11T11_2020-04-12T11. Use 2020-04-12T11_2020-04-13T11 if the first URL is unavailable. Keep splits separate.
- Group by session_id plus index, preserve file order for ties. Exclude streams without exactly one startup, those with fewer than two subsequent timers and those with clock regressions. Report exclusions. Each retained stream is an observed fragment.
- For each stream count periodic timer messages reporting at most 100 ms of remaining buffer. Rank by count descending. A candidate requires a positive count. Ignore explicit events and the cumulative rebuffer counter for ranking.
- Compare against two equally budgeted queues. Rank once by maximum gap between timer messages, once by timer count. For each queue, inspect up to ceil(1% of eligible streams). Break ties by input order.
- Primary target is any explicit rebuffer event following startup, whether or not playback resumed. Secondary target is any completed rebuffer to play pair with a cumulative stall counter increase of at least 450 ms. Identify incomplete pairs separately. A rebuffering duration and the age of a video frame are different quantities.
- Report hits, misses, non-targets in the queue and targets recovered out of all eligible targets. Also report the unbudgeted positive-count rule's confusion table and first low-buffer timer proximity to first rebuffer (absolute receipt-time difference at most 500 ms). Report missing positives. No optimization on the second prefix.
