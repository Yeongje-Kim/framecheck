"""Replay timestamps, then independently compare the paired videos with FrameCheck."""
import argparse
import bisect
import csv
import hashlib
import json
import math
import statistics
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
TOOL = HERE.parent
MS = 1_000_000
STEP = 50 * MS
N = 160
CUTOFF = 450
KEYS = ("pts_gap_ns", "visible_age_ns", "pipeline_ns")


def require(condition, explanation):
    if not condition:
        raise ValueError(explanation)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def csv_rows(path):
    with path.open(encoding="utf-8", newline="") as stream:
        return [{k: None if v == "" else int(v) for k, v in row.items()} for row in csv.DictReader(stream)]


def stats(ns):
    ordered = sorted(ns)
    return dict(median=round(statistics.median(ordered) / MS, 4),
                p95=round(ordered[math.ceil(.95 * len(ns)) - 1] / MS, 4),
                max=round(ordered[-1] / MS, 4))


def replay(folder):
    events = csv_rows(folder / "events.csv")
    samples = csv_rows(folder / "samples.csv")
    require(len(events) == len(samples) == N, "Check log length")
    posted = [e["posted_ns"] for e in events]
    ready = [e for e in events if e["ready_ns"] is not None]
    deliveries = [e["ready_ns"] for e in ready]
    require(deliveries == sorted(deliveries) and posted == sorted(posted), "Invalid event order")
    for i, e in enumerate(events):
        require(i == e["id"] and e["planned_ns"] == i*STEP and
                e["received_ns"] >= e["posted_ns"] and e["jpeg_bytes"] > 0, "Invalid arrival")
        if e["ready_ns"] is not None:
            require(e["received_ns"] <= e["decode_start_ns"] <= e["decoded_ns"] <= e["ready_ns"],
                    "Invalid delivery")
    for i, s in enumerate(samples):
        t = i*STEP + STEP//2
        a = bisect.bisect_right(posted, t) - 1
        b = bisect.bisect_right(deliveries, t) - 1
        require(a >= 0 and b >= 0, "No initial image")
        out = ready[b]["id"]
        require(s == dict(i=i, grid_ns=t, ref_id=a, out_id=out, pts_gap_ns=(a-out)*STEP,
                          post_gap_ns=posted[a]-posted[out], visible_age_ns=t-posted[out],
                          pipeline_ns=deliveries[b]-posted[out]), "Sample does not replay")
    return events, samples, ready


def measure(folder):
    # The separate process receives only the clip paths, alignment assertion and cutoff.
    result = subprocess.run([
        "node", str(TOOL / "check.cjs"), "--aligned", str(folder / "ref.mp4"),
        str(folder / "out.mp4"), str(CUTOFF),
    ], capture_output=True, text=True, check=False, timeout=90)
    require(result.returncode in (0, 1, 2), result.stderr)
    report = json.loads(result.stdout)
    require(report["step"] == 50 and report["cutoff"] == CUTOFF and
            len(report["rows"]) == N, "Unexpected grid")
    return report


def discrepancy(samples, report, key):
    positive = [s[key] >= CUTOFF*MS for s in samples]
    first = positive.index(True) if any(positive) else None
    predicted = report["first"]
    delta = None if first is None or predicted is None else (predicted - first)*50
    classes = [r["status"] for r in report["rows"]]
    return dict(positive=sum(positive), first=first, firstErrorMs=delta,
                falseClear=sum(p and c == "clear" for p, c in zip(positive, classes)),
                falseFlag=sum(not p and c == "flag" for p, c in zip(positive, classes)),
                positiveHeld=sum(p and c == "hold" for p, c in zip(positive, classes)),
                negativeHeld=sum(not p and c == "hold" for p, c in zip(positive, classes)))


def score(folder, run):
    for name in ("events.csv", "samples.csv", "ref.mp4", "out.mp4"):
        require(run["sha256"][name] == sha(folder / name), f"{name} hash changed")
    events, samples, ready = replay(folder)
    report = measure(folder)
    age = [s["visible_age_ns"] for s in samples]
    gap = [s["pts_gap_ns"] for s in samples]
    in_window = [e for e in ready if e["ready_ns"] <= samples[-1]["grid_ns"]]
    rows = []
    for i, (s, r) in enumerate(zip(samples, report["rows"])):
        require(r["i"] == i, "Row missing from detector")
        overlap = None if r["min"] is None else r["min"]*MS <= gap[i] <= r["max"]*MS
        rows.append(dict(i=i, ref_id=s["ref_id"], out_id=s["out_id"], **{
            k.replace("_ns","_ms"): s[k]/MS for k in KEYS},
            min_ms=r["min"], max_ms=r["max"], status=r["status"], reason=r["reason"],
            pts_in_bounds=overlap))
    with (folder / "score.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)
    data = dict(
        id=run["id"], mode=run["mode"], repetition=run["repetition"],
        packets=N, received=len(events), decoded=len(ready), skippedBeforeDecode=N-len(ready),
        deliveredAfterWindow=len(ready)-len(in_window), distinctSampled=len({s["out_id"] for s in samples}),
        sourceSchedulingErrorMs=stats([abs(e["posted_ns"]-e["planned_ns"]) for e in events]),
        socketToReceiveMs=stats([e["received_ns"]-e["posted_ns"] for e in events]),
        extraWaitMs=stats([e["ready_ns"]-e["decoded_ns"] for e in ready if e["id"] > 0]),
        pipelineMs=stats([e["ready_ns"]-e["posted_ns"] for e in ready]),
        ptsGapMs=stats(gap), visibleAgeMs=stats(age),
        ptsVsPostingGapErrorMs=stats([abs(s["pts_gap_ns"]-s["post_gap_ns"]) for s in samples]),
        prediction=dict(status=report["status"], first=report["first"], firstHold=report["firstHold"],
                        counts=report["counts"], ptsOutsideBounds=sum(r["pts_in_bounds"] is False for r in rows),
                        noBounds=sum(r["pts_in_bounds"] is None for r in rows)),
        vsFrameGap=discrepancy(samples, report, "pts_gap_ns"),
        vsVisibleAge=discrepancy(samples, report, "visible_age_ns"),
        vsPipelineAtSample=discrepancy(samples, report, "pipeline_ns"))
    print(data["id"], data["prediction"]["counts"], "first", report["first"],
          "peak PTS", data["ptsGapMs"]["max"], "peak age", data["visibleAgeMs"]["max"],
          "skipped", data["skippedBeforeDecode"], flush=True)
    (folder / "summary.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    return data


def score_runs(directory):
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    require(manifest["source_sha256"] == sha(TOOL / "media" / "traffic.mp4"), "Source changed")
    require(manifest["n"] == N and manifest["step_ns"] == STEP, "Grid mismatch")
    required = {f"{i+1}-{mode}" for i in range(manifest["repeats"]) for mode in ("idle","fifo","latest")}
    actual = [r["id"] for r in manifest["runs"]]
    require(set(actual) == required and len(actual) == len(required), "Incomplete run set")
    def versions():
        return {f: sha(TOOL / f) for f in ("engine.js", "check.cjs", "loopback/score.py")}
    hashes = versions()
    runs = [score(directory / run["id"], run) for run in manifest["runs"]]
    require(hashes == versions(), "Analysis code changed during scoring. Run again.")
    results = dict(cutoffMs=CUTOFF, stepMs=STEP/MS, hashes=hashes,
                   manifestSha256=sha(directory / "manifest.json"), runs=runs)
    (directory / "summary.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", nargs="?", type=Path, default=HERE / "runs")
    args = parser.parse_args()
    score_runs(args.directory)
