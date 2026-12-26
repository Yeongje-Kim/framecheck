"""Confirmatory, pre-specified one-clip benchmark. See plan.md."""
from __future__ import annotations

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import subprocess as sp
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT))
from make_cases import COUNT, read, encode

URL = "https://upload.wikimedia.org/wikipedia/commons/4/4c/Geisir.webm"
SHA1 = "56c8fe44e1782f53cf9fd74e8efc8ad6798d9cf2"
SHA256 = "06246a7951cb265d08144bfc071d3f019b7f73cea00a3ca5a74d610823c48fa8"
REFERENCE = HERE / "geisir.mp4"
LOCK = {
    "engine.js": "64ab74bd0bb82ad4d2f9e5e23673949c0760cb0b53e9e7583222169e32a0f870",
    "check.cjs": "dbdf15d91df7ad189ba280b077b99bf4e779875068355c213e62c26245806642",
    "before-color-fix.cjs": "310ad9230f30cf1b2d5ba75447f06126527434c668bb8f7f69f3d587f2c9728c",
}
JOBS = [
    ("clean", 0, 0, 0), ("short", 28, 5, 36), ("below", 87, 8, 36),
    ("boundary", 51, 9, 36), ("moving", 104, 13, 36), ("freeze", 68, 0, 16),
    ("brief", 119, 10, 1), ("lossy", 37, 12, 36),
    ("shift", 47, 10, 36), ("future", 0, -6, 160)
]
VARIANTS = {"initial": "before-color-fix.cjs", "current": "check.cjs"}


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def rebuild(folder, fetch):
    src = HERE / "raw" / "Geisir.webm"
    if fetch and not src.is_file():
        src.parent.mkdir(parents=True, exist_ok=True)
        sp.run(["curl", "-L", "--fail", "-sS", "--max-time", "80", "--max-filesize",
                "20000000", "-o", str(src), URL], check=True)
    if digest(src) != SHA256 or hashlib.sha1(src.read_bytes()).hexdigest() != SHA1:
        raise ValueError("Unexpected Wikimedia bytes")
    temp = folder / "geisir.mp4"
    sp.run(["ffmpeg", "-v", "error", "-xerror", "-nostdin", "-i", str(src),
            "-an", "-map", "0:v:0", "-map_metadata", "-1", "-map_chapters", "-1",
            "-vf", "setpts=PTS-STARTPTS,fps=20,trim=start_frame=60:end_frame=220,"
                   "setpts=PTS-STARTPTS,scale=480:270:flags=lanczos,setsar=1",
            "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p",
            "-crf", "17", "-g", "20", "-movflags", "+faststart", str(temp)], check=True)
    if not REFERENCE.exists():
        REFERENCE.write_bytes(temp.read_bytes())
    if digest(temp) != digest(REFERENCE):
        raise ValueError("Reference bytes differ. Check FFmpeg/x264 build.")


def audit(script, file, positives):
    run = sp.run(["node", str(ROOT / script), "--aligned", str(REFERENCE), str(file), "450"],
                 capture_output=True, text=True, timeout=60)
    if run.returncode not in (0, 1, 2):
        raise RuntimeError(run.stderr)
    result = json.loads(run.stdout)
    if (result["method"] != "bounds" or result["cutoff"] != 450 or result["step"] != 50 or
            [r["i"] for r in result["rows"]] != list(range(160))):
        raise ValueError("Unexpected CLI settings")
    outcomes = Counter(("positive_" if i in positives else "negative_") + r["status"]
                       for i, r in enumerate(result["rows"]))
    return {"status": result["status"], "first": result["first"], "samples": dict(outcomes)}


def run(folder):
    frames = read(REFERENCE)
    if COUNT != 160:
        raise ValueError("Unexpected sampling plan")
    rows = []
    for kind, onset, delay, length in JOBS:
        mapping = list(range(COUNT))
        for i in range(onset, onset + length):
            mapping[i] = onset - 1 if kind == "freeze" else min(COUNT - 1, i - delay)
        positives = {i for i, src in enumerate(mapping) if i - src >= 9}
        (folder / f"{kind}.json").write_text(json.dumps(mapping), encoding="utf-8")
        video = folder / f"{kind}.mp4"
        encode(video, b"".join(frames[src] for src in mapping), 35 if kind == "lossy" else 23,
               "crop=456:270:24:0,pad=480:270:0:0" if kind == "shift" else "null")
        row = {
            "kind": kind, "sha256": digest(video),
            "target": "hold" if kind in ("shift", "future") else "flag" if positives else "clear",
            "first": min(positives) if positives else None,
            "positives": len(positives),
        }
        for variant, script in VARIANTS.items():
            result = audit(HERE / "locked" / script, video, positives)
            if variant == "current" and audit(script, video, positives) != result:
                raise ValueError("Current CLI changed the locked result")
            if row["target"] == "hold":
                result["samples"] = dict(sum_counts(result["samples"]))
            row[variant] = result
        rows.append(row)
    return rows


def sum_counts(outcomes):
    totals = Counter()
    for key, count in outcomes.items():
        totals[key.split("_")[-1]] += count
    return totals


def summarize(rows, variant):
    clips = {key: 0 for key in ("positive_flag", "positive_hold", "positive_clear",
                               "negative_flag", "negative_hold", "negative_clear")}
    samples = clips.copy()
    exact = 0
    for row in rows:
        answer = row[variant]
        clips[("positive_" if row["positives"] else "negative_") + answer["status"]] += 1
        exact += int(bool(row["positives"]) and row["first"] == answer["first"])
        for key, number in answer["samples"].items():
            samples[key] += number
    return {"clips": clips, "first_exact": exact, "samples": samples}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rebuild", action="store_true", help="Check source and rebuild reference")
    parser.add_argument("--fetch", action="store_true", help="Download the source if missing")
    parser.add_argument("--out", type=Path, help="Write JSON instead of verifying report.json")
    args = parser.parse_args()
    for name, expected in LOCK.items():
        observed = digest(HERE / "locked" / name)
        if observed != expected:
            raise ValueError(f"{name} differs from the locked plan ({observed})")
    with tempfile.TemporaryDirectory(dir=HERE) as tmp:
        folder = Path(tmp)
        if args.rebuild or args.fetch:
            rebuild(folder, args.fetch)
        rows = run(folder)
    result = {
        "source": "https://commons.wikimedia.org/wiki/File:Geisir.webm",
        "author": "Vicartb", "license": "https://creativecommons.org/publicdomain/zero/1.0/",
        "download": URL, "sourceSha256": SHA256, "commonsSha1": SHA1,
        "referenceSha256": digest(REFERENCE), "planSha256": digest(HERE / "plan.md"),
        "detectorSha256": LOCK,
        "summary": {v: summarize(rows[:8], v) for v in VARIANTS},
        "cases": rows[:8], "misaligned": rows[8:],
    }
    if args.out:
        args.out.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    else:
        recorded = json.loads((HERE / "report.json").read_text(encoding="utf-8"))
        if recorded != result:
            raise SystemExit("Reproduction mismatch. Check the CLI, FFmpeg and x264 versions.")
        print("Verified reference, outputs and both variants against report.json.")
    print(json.dumps(result["summary"]))
    for row in rows:
        print(row["kind"], row["target"], *(row[v]["status"] for v in VARIANTS))


if __name__ == "__main__":
    main()
