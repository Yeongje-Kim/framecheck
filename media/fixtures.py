"""Verify FrameCheck's three external clips, or reproduce them in a separate folder."""
import argparse
import hashlib
import json
import shutil
import statistics
import subprocess
from pathlib import Path

BASE = Path(__file__).resolve().parent
SOURCES = json.loads((BASE / "sources.json").read_text(encoding="utf-8"))
SIZE = (480, 270)
FPS = 20
FRAMES = 160


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def require(test, label):
    if not test:
        raise ValueError(label)


def check_hash(path, expected):
    actual = digest(path)
    require(actual == expected, f"Unexpected bytes in {path.name}. Got SHA-256 {actual}")


def verify(path):
    """Decode every frame. Check cadence throughout the clip, including the last frame."""
    probe = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-of", "json", "-show_entries",
        "stream=codec_name,width,height,r_frame_rate,pix_fmt,duration:"
        "frame=best_effort_timestamp_time", str(path),
    ]))
    stream, = probe["streams"]
    require(stream["codec_name"] == "h264" and stream["pix_fmt"] == "yuv420p", "Wrong format")
    require((stream["width"], stream["height"]) == SIZE, "Wrong image size")
    require(stream["r_frame_rate"] == f"{FPS}/1", "Wrong advertised FPS")
    require(float(stream["duration"]) == FRAMES / FPS, "Wrong duration")
    pts = [float(frame["best_effort_timestamp_time"]) for frame in probe["frames"]]
    require(pts == [i / FPS for i in range(FRAMES)], "Missing or irregular frame times")
    # This motion statistic only describes the source. It never drives the app's verdict.
    images = subprocess.check_output([
        "ffmpeg", "-v", "error", "-xerror", "-i", str(path), "-vf",
        "scale=64:36:flags=area,format=gray", "-fps_mode", "passthrough", "-f", "rawvideo", "-",
    ])
    stride = 64 * 36
    require(len(images) == stride * FRAMES, "Incomplete decode")
    thumbs = [images[i:i + stride] for i in range(0, len(images), stride)]
    changes = [
        sum(abs(x - y) for x, y in zip(a, b)) / stride
        for a, b in zip(thumbs, thumbs[1:])
    ]
    print(f"{path.name}  {len(pts)} frames  {len(set(thumbs))} distinct thumbnails  "
          f"median grayscale change {statistics.median(changes):.3f}/255")


def original(source, fetch):
    path = BASE / "raw" / (source["id"] + ".webm")
    if not path.exists():
        if not fetch:
            raise FileNotFoundError(f"{path.name} missing. See --fetch or media/README.md")
        path.parent.mkdir(exist_ok=True)
        curl = shutil.which("curl.exe") or shutil.which("curl")
        require(bool(curl), "Install curl or supply the original files locally")
        # The download remains a separate file until its digest matches the manifest.
        part = path.with_suffix(".webm.part")
        subprocess.run([
            curl, "-L", "--fail", "--silent", "--show-error", "--proto", "=https",
            "--user-agent", "FrameCheck/1.0 (local private video analysis benchmark)",
            "--max-time", "90", "--retry", "2", "-o", str(part), source["download"],
        ], check=True)
        check_hash(part, source["sha256"])
        part.rename(path)
    check_hash(path, source["sha256"])
    return path


def rebuild(source, out, fetch):
    orig = original(source, fetch)
    subprocess.run([
        "ffmpeg", "-nostdin", "-v", "error", "-n", "-i", str(orig),
        "-ss", str(source["start"]), "-t", "8", "-map", "0:v:0", "-an", "-sn", "-dn",
        "-map_metadata", "-1", "-map_chapters", "-1", "-vf",
        "setpts=PTS-STARTPTS,fps=20,scale=480:270:flags=lanczos,setsar=1",
        "-c:v", "libx264", "-threads", "1", "-pix_fmt", "yuv420p", "-crf", "17",
        "-preset", "medium", "-g", "20", "-movflags", "+faststart", str(out),
    ], check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--rebuild", type=Path, metavar="DIR", help="Write to a new directory")
    parser.add_argument("--fetch", action="store_true", help="Download missing originals for a rebuild")
    args = parser.parse_args()
    if args.fetch and not args.rebuild:
        parser.error("--fetch requires --rebuild DIR")
    if args.rebuild:
        args.rebuild.mkdir(parents=True, exist_ok=False)
    different = []
    for src in SOURCES:
        target = (args.rebuild or BASE) / (src["id"] + ".mp4")
        if args.rebuild:
            rebuild(src, target, args.fetch)
        verify(target)
        if digest(target) != src["clipSha256"]:
            different.append(f"{target.name} SHA-256 {digest(target)}")
    if different:
        raise SystemExit("Clip digest mismatch. Check FFmpeg and x264 versions.\n" + "\n".join(different))
    print(f"Matched {len(SOURCES)} clip hashes.")
