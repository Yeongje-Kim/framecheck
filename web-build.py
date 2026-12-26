"""Build the public static site from the portable app using only the standard library.

Run after node build.cjs. Deploy only dist/. The private workspace, trial responses,
source logs and the original QNX viewer are never copied. Node validates inline JS.
"""
import argparse
import base64
import gzip
import hashlib
import json
import posixpath
import re
import subprocess
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

BASE = Path(__file__).resolve().parent
OUT = BASE / "dist"
REPO = "https://github.com/Yeongje-Kim/framecheck"
POLICY = ("default-src 'none'; style-src 'unsafe-inline'; media-src 'self'; "
          "img-src data:; base-uri 'none'; connect-src 'none'; form-action 'none'")


def require(ok, message):
    if not ok:
        raise ValueError(message)


def read(name):
    return (BASE / name).read_text(encoding="utf-8-sig")


def once(html, old, new):
    require(html.count(old) == 1, "Recheck portable template near " + old[:75])
    return html.replace(old, new)


def page(title, body, prefix=""):
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="{POLICY}">
<title>{escape(title)} · FrameCheck</title>
<style>
*{{box-sizing:border-box}}body{{margin:0;background:#f9f7f2;color:#241e1a;font:17px/1.6 system-ui,sans-serif}}
header{{background:white}}header div,main,footer{{width:min(92%,950px);margin:auto}}
header div,footer{{display:flex;flex-wrap:wrap;align-items:center;gap:10px 24px;padding:15px 0}}
header a:first-child{{font-size:23px;letter-spacing:-.04em;font-weight:750;margin-right:auto;color:#241e1a;text-decoration:none}}
a{{color:#264f35;text-underline-offset:.2em;font-weight:600}}a:hover{{color:#8d351f}}a:focus-visible{{outline:3px solid #1c759a;outline-offset:4px}}
h1,h2{{letter-spacing:-.035em;line-height:1.16}}h1{{font-size:clamp(28px,4vw,44px);margin:0 0 23px}}h2{{font-size:23px;margin:32px 0 8px}}
main{{padding:clamp(24px,5vw,56px) 0 12px}}p,li{{max-width:76ch}}li+li{{margin-top:10px}}
.scroll,pre{{background:white;overflow:auto;border-radius:12px;margin:22px 0}}pre{{padding:16px;font-size:14px}}
table{{border-spacing:0;width:100%;text-align:right;font-size:15px;font-variant-numeric:tabular-nums}}
th,td{{padding:9px 13px;white-space:nowrap}}th:first-child,td:first-child{{text-align:left}}thead,tr:nth-child(even){{background:#eeeae1}}
video{{display:block;width:100%;aspect-ratio:16/9;background:#241e1a;border-radius:12px}}
video::cue{{font:500 clamp(12px,2vw,21px)/1.25 system-ui,sans-serif;background:rgba(24,23,20,.91);color:white}}
details{{margin:20px 0}}summary{{cursor:pointer;color:#264f35;font-weight:650}}
summary:focus-visible{{outline:3px solid #1c759a;outline-offset:5px}}
.transcript p{{display:grid;grid-template-columns:3.4em 1fr;gap:12px;margin:12px 0}}
.transcript time{{font-variant-numeric:tabular-nums;color:#635b50}}
footer{{font-size:15px;padding-bottom:42px}}code{{font-size:.92em}}
@media(max-width:560px){{body{{font-size:16px}}header div{{gap:8px 13px;font-size:14px}}th,td{{padding:8px}}}}
</style></head><body>
<header><div><a href="{prefix}index.html">FrameCheck</a><a href="{prefix}demo/index.html">Watch demo</a>
<a href="{prefix}README.html">Guide</a></div></header>
<main><h1>{escape(title)}</h1>{body}</main>
<footer><a href="{prefix}index.html">Open video review</a>
<a href="{prefix}index.html#results">Validation</a><a href="{REPO}">Source code</a></footer></body></html>
"""


def qnx_page():
    return page("QNX rear-camera case study", """
<p>A moving rear-camera image can still show an earlier moment. A reviewer needs
to know when it fell behind and whether a warning was visible at that time.</p>
<h2>What the replay showed</h2>
<p>The original QNX 8.0 virtual replay recorded frame identifiers, timestamps
and the warning state across 432 runs. At a 450 ms review limit, one sample
in run 005 showed a gap of 464 ms. The warning appeared at the next sample.
Looking at the whole run alone would hide this interval.</p>
<h2>How it informed FrameCheck</h2>
<p>FrameCheck uses two synchronized recordings to locate the first confirmed delay
and show the preceding output alongside it. Use the original system logs to check warning
timing and uncertain matches. The QNX replay and the two-video experiments are separate.
The limit is configurable and these results do not establish vehicle safety or physical display latency.</p>
<p><a href="loopback/README.html">See how two recordings compare with a separate frame log</a></p>""")


def table(headers, rows):
    def row(cells, tag):
        return "<tr>" + "".join(f"<{tag}>{escape(str(c))}</{tag}>" for c in cells) + "</tr>"
    return ('<div class="scroll" tabindex="0"><table><thead>' + row(headers, "th") +
            "</thead><tbody>" + "".join(row(r, "td") for r in rows) + "</tbody></table></div>")


def documentation(files):
    files["QNX.html"] = qnx_page()
    files["README.html"] = page("Find the first delayed output", f"""
<p>Compare two recordings of the same scene. The start time tells you where
to look. The gap tells you how old that image is.</p>
<ol>
<li>Open the first recording pair. With the default 450 ms limit, output 30
is still within the limit at 400 ms. Output 31 reaches 450 ms. Select the
two previews to inspect the change.</li>
<li>At 1.55 seconds, output 31 matches source 22 from 1.10 seconds.
The number to record for the first issue belongs to the output.</li>
<li>Try the latest-first policy at the same instant or open your own aligned clips.
Use the evidence export to keep a local copy of the measurements.</li></ol>
<h2>Prepare your recordings</h2>
<p>Use the same clock, framing, playback rate, duration and starting instant.
Avoid pre-existing backlog. Use two H.264 MP4 files of up to 30 seconds each.
Selected files stay in this tab. The browser samples at 50 ms intervals.
Compression or similar images can leave several plausible matches.
Check unresolved frames against the original recording log.</p>
<h2>Reproduce the analysis locally</h2>
<p>From a <a href="{REPO}">source checkout</a>, use Node.js and FFmpeg with ffprobe.
Confirm alignment before running this command with your own files.</p>
<pre>node check.cjs --aligned reference.mp4 output.mp4 450</pre>
<p>Exit codes are 0 for within limit, 1 for a problem, 2 for review and 3 for invalid input.
The result describes relative content delay. Absolute display latency requires separate measurements.</p>
<h2>Review the evidence</h2><ul>
<li><a href="loopback/README.html">Nine local transmission runs</a></li>
<li><a href="holdout/README.html">A fourth recording and a late detection</a></li>
<li><a href="field/README.html">Ranking playback logs for review</a></li>
<li><a href="benchmark.json">Controlled experiments in JSON</a></li>
<li><a href="QNX.html">QNX application example</a></li></ul>""")

    def seconds(frame):
        return "—" if frame is None else f"{frame / 20:.2f} s"

    runs = json.loads(files["loopback/runs/summary.json"])["runs"]
    modes = {"idle": "No added load", "fifo": "In order", "latest": "Latest first"}
    grid = table(["Queue", "Run", "Peak gap", "Skipped", "First flag"], (
        [modes[r["mode"]], r["repetition"], f'{r["ptsGapMs"]["max"]:,.0f} ms',
         r["skippedBeforeDecode"], seconds(r["prediction"]["first"])] for r in runs))
    files["loopback/README.html"] = page("Nine local transmission runs", f"""
<p>A sender passed traffic footage through a TCP socket. Each run recorded
160 observations. A deliberate 65 ms processing wait overloaded the receiver.
A separate log recorded the source image visible at every observation.</p>
{grid}
<p>Keeping the newest image reduced peak content delay to 150 ms under load.
It also dropped 123 of 480 frames before decoding. This tradeoff matters when
an archive must retain every image.</p>
<p>The detector agreed with the logged frame-gap classification at 450 ms
for all 1,440 samples. These repeated runs used one scene on one machine.</p>
<p><a href="runs/summary.json">Read the measured data</a></p>""", "../")

    hold = json.loads(files["holdout/report.json"])
    names = dict(clean="Re-encoded", short="250 ms", below="400 ms", boundary="450 ms",
                 moving="650 ms", freeze="Freeze", brief="One frame", lossy="600 ms, heavy compression")
    labels = dict(clear="Within limit", hold="Unresolved", flag="Problem")
    grid = table(["Condition", "Actual start", "First flag", "Decision"], (
        [names[c["kind"]], seconds(c["first"]), seconds(c["current"]["first"]),
         labels[c["current"]["status"]]] for c in hold["cases"]))
    files["holdout/README.html"] = page("A late detection under compression", f"""
<p>Eight controlled timing conditions were applied to a separate recording
of a geyser in Iceland. The detector flagged all five problems. Two of the
three recordings below the 450 ms limit remained unresolved.</p>
{grid}
<p>Under heavy compression the first flag arrived 650 ms after the actual start.
An earlier uncertain match can conceal the beginning of a problem.</p>
<p><a href="report.json">Read the measurements</a> ·
<a href="{escape(hold['source'])}">Geyser recording by Vicartb</a> ·
<a href="{escape(hold['license'])}">CC0 1.0</a></p>""", "../")

    d = json.loads(files["field/report.json"])["holdout"]
    labels = dict(low_buffer="Low buffer", longest_gap="Longest timer gap", most_timers="Most timer reports")
    grid = table(["Selection rule", "Reviewed", "Interruptions found", "Missed"], (
        [labels[k], r["reviewed"], r["any_rebuffer"]["hits"], r["any_rebuffer"]["missed"]]
        for k, r in d["queues"].items()))
    files["field/README.html"] = page("Finding interruptions in playback logs", f"""
<p>When a reviewer has only periodic buffer reports, which sessions should they
check first? In a held-out sample of {d['eligible']:,} playback traces from
<a href="https://puffer.stanford.edu/results/">Stanford Puffer</a>,
{d['target_streams']['any_rebuffer']} contained a recorded interruption.</p>
{grid}
<p>Low-buffer ranking found 13 of the 22 interrupted traces on this date.
Nine remained outside the review budget. If reliable event labels are already
available, filter those directly. This test concerns log triage only.</p>
<p><a href="report.json">Read the aggregate results</a> ·
<a href="https://puffer.stanford.edu/data-description/">Data description</a></p>""", "../")


def parse_cues(source, name, duration):
    """Read the subtitle timeline exactly, including fractional cue starts."""
    require(source.strip(), "Empty captions in " + name)
    cues = []
    for number, block in enumerate(re.split(r"\n[ \t]*\n+", source.strip()), 1):
        lines = block.splitlines()
        require(len(lines) >= 3 and lines[0] == str(number), f"Invalid cue {number} in {name}")
        match = re.fullmatch(r"00:([0-5]\d):([0-5]\d),(\d{3}) --> 00:([0-5]\d):([0-5]\d),(\d{3})", lines[1])
        require(match, f"Invalid time at cue {number} in {name}")
        m, s, ms, n, t, ts = map(int, match.groups())
        start, end = (60*m+s)*1000+ms, (60*n+t)*1000+ts
        require((cues[-1][1] if cues else 0) <= start < end <= duration*1000,
                f"Overlapping or out-of-range cue {number} in {name}")
        text = " ".join(lines[2:]).strip()
        require(text and "-->" not in text, f"Check text at cue {number} in {name}")
        cues.append((start, end, lines[1], text))
    return cues


def demo(files):
    stem = "FrameCheck-Demo"
    duration = 112
    files[f"demo/{stem}.en.mp4"] = (BASE / f"demo/{stem}.en.mp4").read_bytes()
    cover = (BASE / "demo/FrameCheck-Cover.jpg").read_bytes()
    require(cover.startswith(b"\xff\xd8\xff") and cover.endswith(b"\xff\xd9"), "Invalid JPEG cover")
    poster = "data:image/jpeg;base64," + base64.b64encode(cover).decode("ascii")
    tracks = {}
    for language in ("en", "ko"):
        name = f"demo/{stem}.{language}"
        source = read(name + ".srt")
        tracks[language] = parse_cues(source, name, duration)
        files[name + ".srt"] = source
        # Keep the pointer and controls visible. During the step and scrub
        # actions the important controls are in the lower part of the frame.
        blocks = []
        for number, (_, _, timing, text) in enumerate(tracks[language], 1):
            position = " line:0" if number in (12, 18, 19, 20) else ""
            blocks.append(f"{number}\n{timing.replace(',', '.')}{position}\n{escape(text, quote=False)}")
        files[name + ".vtt"] = "WEBVTT\n\n" + "\n\n".join(blocks) + "\n"
    require([cue[:2] for cue in tracks["en"]] == [cue[:2] for cue in tracks["ko"]],
            "English and Korean captions must follow the same timeline")
    transcript = "".join(
        f'<p><time datetime="PT{start/1000:.3f}S">{start//60000}:{start//1000%60:02}</time>'
        f'<span>{escape(text)}</span></p>' for start, _, _, text in tracks["en"])
    files["demo/index.html"] = page("Find the first delayed frame", f"""
<video controls playsinline preload="metadata" poster="{poster}" src="{stem}.en.mp4" aria-label="{duration}-second FrameCheck demonstration">
<track kind="captions" srclang="en" label="English" src="{stem}.en.vtt" default>
<track kind="captions" srclang="ko" label="한국어" src="{stem}.ko.vtt">
</video>
<p>Step from output #30 to #31 to see the delay reach 450 ms. Then compare two
ways to handle a backlog. Taking the newest frame cut the final gap from 2,100 ms
to 100 ms and skipped 40 frames in this run.</p>
<p><a href="../index.html">Try the same recording</a> · <a href="../loopback/README.html">Inspect all nine runs</a></p>
<details class="transcript"><summary>Read the English transcript</summary>{transcript}</details>
<p>ElevenLabs generated the English narration with the creator’s own voice model. The opening cabin view and closing exterior view come from the creator’s earlier QNX Figma project.</p>
<p><a href="{stem}.en.mp4">MP4 video</a> ·
<a href="{stem}.en.srt" download>English captions</a> ·
<a href="{stem}.ko.srt" download>한국어 자막</a></p>""", "../")

def app(files):
    html = read("FrameCheck.html")
    data = re.search(r'<script type="application/json" id="data">(.*?)</script>', html)
    require(data, "Missing example measurements")
    db = json.loads(data[1])
    require(set(db) == {"sources", "examples", "benchmark"}, "Unexpected embedded data")
    require(db["benchmark"] == json.loads(files["benchmark.json"]), "Rebuild stale app")
    require(len(db["examples"]) == 27 and all(c["license"] == "CC0 1.0" for c in db["sources"]),
            "Check included recordings")
    wanted = {}
    for item in db["examples"]:
        require(re.fullmatch(r"(local-(fifo|latest|idle)|(traffic|birds|boat)-(freeze|clean|moving|brief|boundary|below|short|lossy))",
                             item["id"]), "Unexpected recording")
        for role, key in [("ref", "a"), ("out", "b")]:
            digest = item[role]["sha256"]
            require(wanted.setdefault(item[key], digest) == digest, "Inconsistent recording digest")

    media = {}

    def extract(match):
        identifier = match[1]
        content = base64.b64decode(match[2], validate=True)
        digest = hashlib.sha256(content).hexdigest()
        require(identifier not in media and digest == wanted.get(identifier), "Unexpected MP4")
        path = f"clips/{digest}.mp4"
        files[path] = content
        media[identifier] = dict(url=path, size=len(content))
        return ""

    html = re.sub(r'<script type="application/octet-stream" id="(asset\d+)">([^<]+)</script>\n?', extract, html)
    require(media.keys() == wanted.keys() and "application/octet-stream" not in html, "Missing MP4")
    html = once(html, "media-src blob:", "media-src 'self' blob:")
    # Never derive a network path from user data. Only references in this closed
    # manifest map to static URLs. The local-file workflow keeps browser blob URLs.
    start = html.index("function blobFor(id){")
    end = html.index("\n}", start) + 2
    html = html[:start] + "const clips=" + json.dumps(media, separators=(",", ":")) + """
function sampleFile(id,name){ return {clip:clips[id],name,size:clips[id].size} }
function sourceURL(f){ return f instanceof File ? URL.createObjectURL(f) : f.clip.url }
function releaseURL(url){ if(url.startsWith('blob:'))URL.revokeObjectURL(url) }
""" + html[end:]
    html = once(html, "for(const url of activeURLs)URL.revokeObjectURL(url)",
                "for(const url of activeURLs)releaseURL(url)")
    html = once(html, "(p.user?p.files:[blobFor(p.a),blobFor(p.b)]).map(f=>URL.createObjectURL(f))",
                "p.user?p.files.map(sourceURL):[clips[p.a].url,clips[p.b].url]")
    html = once(html, "const urls=files.map(f=>URL.createObjectURL(f))", "const urls=files.map(sourceURL)")
    html = once(html, "URL.revokeObjectURL(urls[k])", "releaseURL(urls[k])")
    for key, role in (("a", "ref"), ("b", "out")):
        html = once(html, "new File([blobFor(pair."+key+")],pair."+role+".file,{type:'video/mp4'})",
                    "sampleFile(pair."+key+",pair."+role+".file)")
    html = once(html, 'href="demo/FrameCheck-Demo.en.mp4"', 'href="demo/index.html"')
    html = re.sub(r'href="((?:loopback/|holdout/|field/)?README)(?:\.ko)?\.md"', r'href="\1.html"', html)
    html = once(html, "<title>", """<meta name="referrer" content="no-referrer">
<meta name="description" content="Inspect synchronized video pairs, compare adjacent frames and find the first confirmed delay. Analysis stays in your browser.">
<title>""")
    require("blobFor(" not in html and "connect-src 'none'" in html and "location.hash==='#ko'" in html,
            "Unexpected app entrypoint or media loader")
    return html


def trial(files, html, options):
    link = re.search(r'<a href="([^"]+)"[^>]*id="trialLink"[^>]*>.*?</a>', html)
    require(link, "Expected the V4 trial link")
    target = "pilot-v4/Pilot.html"
    if options.no_pilot:
        html = once(html, link[0], "")
        return once(html, "$('trialLink').hash=ko?'ko':''", "")
    url = options.pilot_url or link[1]
    if url != target:
        require(re.fullmatch(r"https://[a-zA-Z0-9.-]+/pilot-v4/Pilot.html", url), "Expected hosted trial URL")
        return once(html, link[0], link[0].replace(link[1], url))
    pilot = read(target)
    if "connect-src " not in pilot:
        pilot = once(pilot, "default-src 'none';", "default-src 'none'; connect-src 'none';")
    require('id="study"' in pilot and 'fc-v4-' in pilot and "connect-src 'none'" in pilot,
            "Check the trial build and local-only storage")
    require(not re.search(r"\blet ko\s*=\s*true\b", pilot), "Build V4 with English default")
    files[target] = once(pilot, "<head>", """<head>
<meta name="robots" content="noindex,nofollow,noarchive">
<meta name="referrer" content="no-referrer">""")
    return html


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs, self.ids = [], set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "id" in attrs:
            self.ids.add(attrs["id"])
        for key in ("href", "src"):
            if key in attrs:
                self.refs.append(attrs[key])


def validate(files):
    for name, value in files.items():
        require(".." not in Path(name).parts and not Path(name).is_absolute(), "Invalid output path")
        if isinstance(value, bytes):
            require(name.endswith(".mp4"), "Unexpected binary asset")
            continue
        require(not re.search(r"(?i)(?:[a-z]:[\\/]+Users[\\/]|/home/|/Users/|/mnt/|"
                              r"FrameCheck-(?:v\d+-)?[0-9a-f]{24}|pilot-v[123]/|internal/)", value),
                f"Check private or earlier study material in {name}")
        if name != "pilot-v4/Pilot.html":
            require('"oracle"' not in value and "fc-v" not in value, "Unexpected scoring data")
        if not name.endswith(".html"):
            continue
        page_links = Links()
        page_links.feed(value)
        for ref in page_links.refs:
            url = urlsplit(ref)
            if url.scheme == "https":
                continue
            if not url.path and url.fragment:
                require(url.fragment in page_links.ids, "Broken fragment " + ref)
                continue
            relative = posixpath.join(posixpath.dirname(name), url.path)
            require(not url.scheme and not url.netloc and posixpath.normpath(relative) in files,
                    "Missing local target in " + name + " for " + ref)
        code = re.findall(r'<script>(.*?)</script>', value, re.S)
        if name in ("index.html", "pilot-v4/Pilot.html"):
            require(code, "Inline scripts missing")
        for script in code:
            subprocess.run(["node", "--check", "-"], input=script.encode(), check=True)


def main():
    global REPO
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repo", default=REPO, help="Public GitHub repository URL")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--no-pilot", action="store_true", help="Hide the trial for a preview build")
    mode.add_argument("--pilot-url", help="Link to a separately hosted V4 page instead of copying it")
    options = parser.parse_args()
    REPO = options.repo.rstrip("/")
    require(re.fullmatch(r"https://github\.com/[\w.-]+/[\w.-]+", REPO), "Expected GitHub project URL")
    files = {f: read(f) for f in ("benchmark.json", "loopback/runs/summary.json",
                                   "holdout/report.json", "field/report.json")}
    files["index.html"] = trial(files, app(files), options)
    documentation(files)
    demo(files)
    validate(files)
    require(not OUT.is_symlink() and OUT.resolve().parent == BASE, "Invalid output directory")
    # Do not publish unrelated or stale files and never delete a user's work.
    for child in OUT.rglob("*"):
        key = child.relative_to(OUT).as_posix()
        require(not child.is_symlink() and child.resolve().is_relative_to(OUT)
                and (child.is_dir() or key in files), "Unexpected file in dist: " + key)
    size = 0
    for name, value in sorted(files.items()):
        dest = OUT / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        content = value if isinstance(value, bytes) else value.encode("utf-8")
        size += len(content)
        dest.write_bytes(content)
    entry = files["index.html"].encode()
    print(f"Checked {len(files)} static files, {size/2**20:.1f} MiB total. "
          f"Entry HTML {len(entry)/1024:.1f} KiB, gzip estimate {len(gzip.compress(entry))/1024:.1f} KiB.")
    print("Publish only dist/. Node syntax checks and local links passed.")


if __name__ == "__main__":
    main()
