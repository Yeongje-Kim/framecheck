"""Package the self-contained viewer with locally linked documentation and video."""
from pathlib import Path
import hashlib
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
        z.writestr("FrameCheck/" + name, data)
with zipfile.ZipFile(out) as z:
    assert z.testzip() is None
    assert all(z.read("FrameCheck/" + name) == data for name, data in files.items())
print(f"{out.name} checked {len(files)} files, {out.stat().st_size/2**20:.1f} MiB")
