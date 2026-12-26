"""Package the self-contained viewer with locally linked documentation and video."""
from pathlib import Path
import base64
import hashlib
import json
import subprocess
import re
import zipfile
from urllib.parse import urlsplit
from posixpath import normpath

root = Path(__file__).resolve().parent
site = root / "dist"
out = root / "FrameCheck-Offline.zip"
files = {}
for name in ("README.html", "QNX.html", "benchmark.json", "field/README.html", "field/report.json",
             "holdout/README.html", "holdout/report.json", "loopback/README.html",
             "loopback/runs/summary.json", "demo/index.html", "demo/FrameCheck-Demo.en.mp4",
             "demo/FrameCheck-Demo.en.vtt", "demo/FrameCheck-Demo.ko.vtt",
             "demo/FrameCheck-Demo.en.srt", "demo/FrameCheck-Demo.ko.srt"):
    data = (site / name).read_bytes()
    if name.endswith(".html"):
        data = re.sub(rb'href="((?:\.\./)?)index\.html', rb'href="\1FrameCheck.html', data)
    files[name] = data
# Do not ship an older silent cut or timing from another voice track.
media = site / "demo" / "FrameCheck-Demo.en.mp4"
video, audio = json.loads(subprocess.check_output([
    "ffprobe","-v","error","-of","json","-show_streams",str(media)
]))["streams"]
assert video["codec_name"] == "h264" and int(video["nb_frames"]) == 1760
assert audio["codec_name"] == "aac" and audio["channels"] == 2
assert all(abs(float(stream["duration"]) - 88) < 0.03 for stream in (video,audio))
timings = []
for lang in ("en", "ko"):
    stem = f"demo/FrameCheck-Demo.{lang}"
    marks = [line for line in files[stem + ".srt"].decode("utf-8-sig").splitlines() if "-->" in line]
    vtt = [line for line in files[stem + ".vtt"].decode("utf-8").splitlines() if "-->" in line]
    assert len(marks) == 24 and vtt == [line.replace(",", ".") + " line:0" for line in marks]
    timings.append(marks)
assert timings[0] == timings[1]
# A file: page cannot load a sibling text track in some browsers.
# Inline only the verified captions for the offline player.
player = files["demo/index.html"].replace(b"media-src 'self';", b"media-src 'self' data:;")
for lang in ("en","ko"):
    name = f"FrameCheck-Demo.{lang}.vtt"
    inline = b"data:text/vtt;base64," + base64.b64encode(files["demo/" + name])
    player = player.replace(b'src="' + name.encode() + b'"', b'src="' + inline + b'"')
assert player.count(b"data:text/vtt;base64,") == 2
files["demo/index.html"] = player
assert files["demo/index.html"].count(b"<time ") == 11
viewer = (root / "FrameCheck.html").read_bytes()
assert viewer.count(b'application/octet-stream" id="asset') == 31
assert b'link rel="stylesheet"' not in viewer
viewer = viewer.replace(b'README.md"', b'README.html"').replace(b'href="demo/FrameCheck-Demo.en.mp4"', b'href="demo/index.html"')
files["FrameCheck.html"] = viewer
files["NOTICE.md"] = (root / "NOTICE.md").read_bytes()
for name, data in files.items():
    if name.endswith(".html"):
        for ref in re.findall(r'(?:href|src)="([^"]+)"', data.decode("utf-8")):
            url = urlsplit(ref)
            if not url.scheme and url.path:
                path = normpath((Path(name).parent / url.path).as_posix())
                assert path in files, (name, path)
files["SHA256SUMS.txt"] = "".join(f"{hashlib.sha256(raw).hexdigest()}  {name}\n" for name,raw in sorted(files.items())).encode()
with zipfile.ZipFile(out,"w",zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    for name, data in sorted(files.items()):
        info = zipfile.ZipInfo("FrameCheck/" + name, (2026,12,26,0,0,0))
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        z.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
with zipfile.ZipFile(out) as z:
    assert z.testzip() is None
    assert all(z.read("FrameCheck/" + name) == data for name, data in files.items())
print(f"{out.name} checked {len(files)} files, {out.stat().st_size/2**20:.1f} MiB")
