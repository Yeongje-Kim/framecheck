"""Offline playback-trace triage for Puffer client_buffer CSV. Python 3.10+."""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path
import urllib.request
import zlib

BASE = Path(__file__).resolve().parent
N = 8 * 1024 * 1024
PREFIXES = {
    "development": ("2019-11-04T11_2019-11-05T11", "2d89fa019c6c18071218d868a85421fcc884d1385bf92c0f5bc6224c82195ebb"),
    "holdout": ("2020-04-11T11_2020-04-12T11", "d4facb079e55e6ac2b1c18bd2d27a86816ab97e8d032efd51b0998fda1a3ddf5"),
}
HEADER = ["time (ns GMT)", "session_id", "index", "expt_id", "channel", "event", "buffer", "cum_rebuf"]
QUEUES = {"low_buffer": "low_count", "longest_gap": "max_gap_ns", "most_timers": "timers"}
NS_PER_MS = 1_000_000
LOW_BUFFER_SECONDS = 0.1


def source(day):
    return f"https://storage.googleapis.com/puffer-data-release/{day}/client_buffer_{day}.csv"


def load_prefix(day, expected, download):
    path = BASE / "raw" / f"{day}.part"
    if path.exists():
        data = path.read_bytes()
    elif download:
        request = urllib.request.Request(source(day), headers={
            "Range": f"bytes=0-{N - 1}", "Accept-Encoding": "gzip",
        })
        with urllib.request.urlopen(request, timeout=90) as response:
            values = response.headers.get("Content-Range", "")
            if response.status != 206 or not values.startswith(f"bytes 0-{N - 1}/"):
                raise ValueError("Server did not return requested compressed prefix")
            data = response.read(N + 1)
    else:
        raise FileNotFoundError(f"{day} missing. Use --download once for both prefixes.")
    if len(data) != N or hashlib.sha256(data).hexdigest() != expected:
        raise ValueError(f"{day} prefix does not match recorded SHA256")
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return data


def lines(data):
    """Inflate a verified prefix only. Always discard a partial trailing row."""
    decoder = zlib.decompressobj(31)
    carry = b""
    for offset in range(0, len(data), 32768):
        segment = carry + decoder.decompress(data[offset:offset + 32768])
        *rows, carry = segment.split(b"\n")
        for row in rows:
            yield row.decode("ascii")


@dataclass
class Score:
    """Only timer receipts and remaining buffer enter queue scores."""

    timers: int = 0
    last_timer: int | None = None
    first_low: int | None = None
    max_gap_ns: int = 0
    low_count: int = 0

    def add(self, timestamp, buffer_seconds):
        if self.last_timer is not None:
            self.max_gap_ns = max(self.max_gap_ns, timestamp - self.last_timer)
        self.last_timer = timestamp
        self.timers += 1
        if buffer_seconds <= LOW_BUFFER_SECONDS:
            self.low_count += 1
            if self.first_low is None:
                self.first_low = timestamp


@dataclass
class Trace:
    score: Score = field(default_factory=Score)
    starts: int = 0
    start_ns: int | None = None
    last_ns: int | None = None
    regressed: bool = False
    first_event: int | None = None
    events: int = 0
    paired: int = 0
    long_pairs: int = 0
    open_counter: int | None = None
    invalid_pairs: int = 0
    orphan_resumes: int = 0

    def add(self, timestamp, event, buffer, counter):
        if self.last_ns is not None and timestamp < self.last_ns:
            self.regressed = True
        self.last_ns = timestamp
        if event == "startup":
            self.starts += 1
            self.start_ns = timestamp
        elif self.start_ns is not None:
            if event == "timer":
                self.score.add(timestamp, buffer)
            elif event == "rebuffer":
                self.events += 1
                if self.first_event is None:
                    self.first_event = timestamp
                self.open_counter = counter
            elif event == "play":
                if self.open_counter is None:
                    self.orphan_resumes += 1
                elif counter < self.open_counter:
                    self.invalid_pairs += 1
                else:
                    self.paired += 1
                    self.long_pairs += int(counter - self.open_counter >= 450)
                self.open_counter = None

    def exclusion(self):
        if self.starts != 1:
            return "missing_or_multiple_startup"
        if self.regressed:
            return "clock_regression"
        if self.score.timers < 2:
            return "insufficient_timers"
        return None


def parse(rows):
    reader = csv.reader(rows)
    if next(reader, None) != HEADER:
        raise ValueError("Expected a Puffer client_buffer CSV header")
    traces = defaultdict(Trace)
    counts = Counter()
    for ts, session, idx, _, _, event, buffer, cum in reader:
        if event not in {"init", "startup", "timer", "rebuffer", "play"}:
            raise ValueError(f"Unexpected Puffer event on line {reader.line_num}")
        buf, counter = float(buffer), float(cum)
        if not session or not idx or not math.isfinite(buf) or not math.isfinite(counter):
            raise ValueError(f"Invalid Puffer row {reader.line_num}")
        counts[event] += 1
        traces[session, idx].add(int(ts), event, buf, round(counter * 1000))
    return list(traces.values()), counts


def targets(traces):
    return {
        "any_rebuffer": sum(t.events > 0 for t in traces),
        "completed_450ms": sum(t.long_pairs > 0 for t in traces),
    }


def yield_table(traces, total):
    hits = targets(traces)
    return {
        "reviewed": len(traces),
        **{name: {"hits": n, "missed": total[name] - n, "other_reviewed": len(traces) - n}
           for name, n in hits.items()},
    }


def evaluate(items, counts):
    excluded = Counter(t.exclusion() for t in items if t.exclusion())
    eligible = [(index, t) for index, t in enumerate(items, 1) if not t.exclusion()]
    if not eligible:
        raise ValueError("No streams meet the observation requirements")
    available = [t for index, t in eligible]
    budget = (len(eligible) + 99) // 100
    total = targets(available)
    queues = {}
    shortlist = []
    for name, attr in QUEUES.items():
        ranked = sorted(eligible, key=lambda pair: -getattr(pair[1].score, attr))
        if name == "low_buffer":
            ranked = [pair for pair in ranked if pair[1].score.low_count]
            for rank, (index, trace) in enumerate(ranked[:budget], 1):
                shortlist.append({
                    "rank": rank,
                    "stream_ordinal": index,
                    "low_samples": trace.score.low_count,
                    "timers": trace.score.timers,
                    "first_low_from_startup_ms": round((trace.score.first_low - trace.start_ns) / NS_PER_MS),
                    "rebuffer_markers": trace.events,
                    "pairs_ge450ms": trace.long_pairs,
                })
        queues[name] = yield_table([trace for index, trace in ranked[:budget]], total)
    candidates = [t for t in available if t.score.low_count]
    near = sum(t.first_event is not None and
               abs(t.score.first_low - t.first_event) <= 500 * NS_PER_MS for t in candidates)
    conf = yield_table(candidates, total)
    for target in total:
        conf[target]["other_unreviewed"] = len(available) - conf["reviewed"] - conf[target]["missed"]
    return {
        "rows": sum(counts.values()),
        "events_all": dict(counts),
        "stream_fragments": len(items),
        "excluded": dict(excluded),
        "eligible": len(available),
        "eligible_events": {
            "rebuffer": sum(t.events for t in available),
            "completed": sum(t.paired for t in available),
            "completed_450ms": sum(t.long_pairs for t in available),
            "unpaired_or_invalid": sum(t.events - t.paired for t in available),
            "orphan_play": sum(t.orphan_resumes for t in available),
        },
        "target_streams": total,
        "review_budget": budget,
        "queues": queues,
        "unbudgeted_low_buffer": conf,
        "first_low_within_500ms_of_first_rebuffer": near,
        "queue_audit": shortlist,
    }


def benchmark(download=False):
    result = {}
    for split, (day, digest) in PREFIXES.items():
        data = load_prefix(day, digest, download)
        result[split] = {
            "source": source(day),
            "prefix_bytes": N,
            "sha256": digest,
            **evaluate(*parse(lines(data))),
        }
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", type=Path, help="Analyze a full local client_buffer CSV instead")
    parser.add_argument("--download", action="store_true", help="Fetch any missing study prefixes")
    parser.add_argument("--verify", action="store_true", help="Compare with bundled report")
    parser.add_argument("--out", type=Path, help="Write JSON to file")
    args = parser.parse_args()
    if args.csv and (args.download or args.verify):
        parser.error("--csv does not use the public benchmark or downloaded prefixes")
    if args.csv:
        with args.csv.open(encoding="utf-8-sig", newline="") as src:
            result = evaluate(*parse(src))
    else:
        result = benchmark(args.download)
    if args.verify:
        recorded = json.loads((BASE / "report.json").read_text(encoding="utf-8"))
        if recorded != result:
            raise SystemExit("Mismatch with published results")
        print("Verified both prefixes and all report fields.")
    if args.out:
        args.out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    elif not args.verify:
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
