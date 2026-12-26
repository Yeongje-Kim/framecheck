"""Measure loopback delivery first. The recording process imports no detector code."""
import argparse
import bisect
import csv
import hashlib
import json
import platform
import queue
import socket
import struct
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
MEDIA = HERE.parent / "media"
N = 160
PERIOD = 50_000_000
SERVICE = 65_000_000
HEADER = struct.Struct("!II")
MODES = ("idle", "fifo", "latest")
now = time.perf_counter_ns


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save_csv(path, rows):
    with path.open("w", newline="", encoding="utf-8") as stream:
        w = csv.DictWriter(stream, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def prepare():
    path = MEDIA / "traffic.mp4"
    source = next(item for item in json.loads((MEDIA / "sources.json").read_text(encoding="utf-8"))
                  if item["id"] == "traffic")
    if digest(path) != source["clipSha256"]:
        raise ValueError("Unexpected source bytes")
    raw = subprocess.check_output([
        "ffmpeg", "-v", "error", "-xerror", "-nostdin", "-i", str(path),
        "-an", "-pix_fmt", "bgr24", "-f", "rawvideo", "-",
    ])
    frames = np.frombuffer(raw, dtype=np.uint8).reshape((N, 270, 480, 3))
    packets = []
    for i, frame in enumerate(frames):
        ok, array = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 95])
        if not ok:
            raise ValueError("JPEG compression failed")
        packets.append(HEADER.pack(i, array.size) + array.tobytes())
    return frames, packets, source["clipSha256"]


def encode(path, frames):
    subprocess.run([
        "ffmpeg", "-nostdin", "-v", "error", "-n", "-f", "rawvideo",
        "-pix_fmt", "bgr24", "-s", "480x270", "-r", "20", "-i", "-",
        "-an", "-c:v", "libx264", "-threads", "2", "-pix_fmt", "yuv420p",
        "-crf", "19", "-g", "20", "-movflags", "+faststart", str(path),
    ], input=b"".join(f.tobytes() for f in frames), check=True)


def read_exact(sock, n):
    buf = bytearray()
    while len(buf) < n:
        part = sock.recv(n - len(buf))
        if not part:
            raise EOFError("Short packet")
        buf.extend(part)
    return buf


def receive(sock, jobs, records):
    try:
        for i in range(N):
            index, size = HEADER.unpack(read_exact(sock, HEADER.size))
            if index != i or not 0 < size <= 1_000_000:
                raise ValueError("Unexpected packet")
            jpg = read_exact(sock, size)
            stamp = now()
            records[i]["received_ns"] = stamp
            records[i]["jpeg_bytes"] = size
            jobs.put((i, jpg))
    finally:
        jobs.put(None)


def consume(jobs, records, mode):
    outputs = []
    finished = False
    while not finished:
        item = jobs.get()
        if item is None:
            break
        if mode == "latest" and outputs:
            while True:
                try:
                    newer = jobs.get_nowait()
                except queue.Empty:
                    break
                if newer is None:
                    finished = True
                    break
                item = newer
        i, jpg = item
        record = records[i]
        record["decode_start_ns"] = now()
        frame = cv2.imdecode(np.frombuffer(jpg, dtype=np.uint8), cv2.IMREAD_COLOR)
        if frame is None or frame.shape != (270, 480, 3):
            raise ValueError("JPEG decoding failed")
        record["decoded_ns"] = now()
        # Prime all three runs with the first frame. Load models work after decoding.
        if mode != "idle" and i > 0:
            time.sleep(SERVICE / 1e9)
        record["ready_ns"] = now()
        outputs.append((record["ready_ns"], i, frame))
    return outputs


def transmit(packets, mode):
    jobs = queue.SimpleQueue()
    records = [dict(id=i, planned_ns=i*PERIOD, posted_ns=None, received_ns=None,
                    decode_start_ns=None, decoded_ns=None, ready_ns=None, jpeg_bytes=None)
               for i in range(N)]
    with socket.socket() as listener, socket.socket() as sender:
        listener.bind(("127.0.0.1", 0))
        listener.listen(1)
        sender.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        sender.settimeout(5)
        sender.connect(listener.getsockname())
        receiver, _ = listener.accept()
        with receiver, ThreadPoolExecutor(max_workers=2) as workers:
            receiver.settimeout(5)
            reader = workers.submit(receive, receiver, jobs, records)
            decoder = workers.submit(consume, jobs, records, mode)
            epoch = now() + 100_000_000
            for i, packet in enumerate(packets):
                remaining = epoch + i * PERIOD - now()
                if remaining > 0:
                    time.sleep(remaining / 1e9)
                records[i]["posted_ns"] = now()
                sender.sendall(packet)
            sender.shutdown(socket.SHUT_WR)
            reader.result()
            outputs = decoder.result()
    for record in records:
        for key in ("posted_ns", "received_ns", "decode_start_ns", "decoded_ns", "ready_ns"):
            if record[key] is not None:
                record[key] -= epoch
    return records, [(t-epoch, i, frame) for t, i, frame in outputs]


def sample(records, frames, decoded):
    posts = [r["posted_ns"] for r in records]
    deliveries = [t for t, i, pixels in decoded]
    samples, refs, outs = [], [], []
    for i in range(N):
        t = i*PERIOD + PERIOD//2
        a = bisect.bisect_right(posts, t) - 1
        b = bisect.bisect_right(deliveries, t) - 1
        if a < 0 or b < 0:
            raise RuntimeError("Receiver or source missed the first sampling deadline")
        ready, observed, frame = decoded[b]
        refs.append(frames[a])
        outs.append(frame)
        samples.append(dict(i=i, grid_ns=t, ref_id=a, out_id=observed,
                            pts_gap_ns=(a-observed)*PERIOD,
                            post_gap_ns=posts[a]-posts[observed],
                            visible_age_ns=t-posts[observed],
                            pipeline_ns=ready-posts[observed]))
    return samples, refs, outs


def capture(directory, repeats):
    cv2.setNumThreads(1)
    frames, packets, source_hash = prepare()
    directory.mkdir(parents=True, exist_ok=False)
    manifest = dict(
        created_utc=datetime.now(timezone.utc).isoformat(),
        source="traffic.mp4", source_sha256=source_hash,
        windows_or_os=platform.system(), os_release=platform.release(),
        python=platform.python_version(), cv2=cv2.__version__, numpy=np.__version__,
        clock=time.get_clock_info("perf_counter").implementation,
        ffmpeg=subprocess.check_output(["ffmpeg", "-version"], text=True).splitlines()[0],
        capture_sha256=digest(Path(__file__)), n=N, step_ns=PERIOD, center_ns=PERIOD//2,
        service_ns=SERVICE, jpeg_quality=95, modes=list(MODES), repeats=repeats, runs=[])
    for rep in range(repeats):
        offset = rep % len(MODES)
        for mode in MODES[offset:] + MODES[:offset]:
            key = f"{rep+1}-{mode}"
            folder = directory / key
            folder.mkdir()
            print(f"Capturing {key}", flush=True)
            records, decoded = transmit(packets, mode)
            save_csv(folder / "events.csv", records)
            samples, refs, outs = sample(records, frames, decoded)
            save_csv(folder / "samples.csv", samples)
            encode(folder / "ref.mp4", refs)
            encode(folder / "out.mp4", outs)
            manifest["runs"].append(dict(
                id=key, mode=mode, repetition=rep+1,
                sha256={f.name: digest(f) for f in sorted(folder.iterdir())}))
            (directory / "manifest.json").write_text(
                json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
            print(f"{len(decoded)} packets decoded. Peak sampled age "
                  f"{max(s['visible_age_ns'] for s in samples)/1e6:.2f} ms", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="A new folder. Existing folders are protected.")
    parser.add_argument("--repeats", type=int, choices=(1, 2, 3), default=3)
    args = parser.parse_args()
    capture(args.output, args.repeats)
