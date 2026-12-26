"""Generate controlled faults in independent live-action inputs. No detector calls."""
import json
import hashlib
import subprocess as sp
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MEDIA = ROOT / "media"
CASES = ROOT / "cases"
COUNT = 160
STRIDE = 480*270*3//2
def encode(path, pixels, crf=23, vf="null"):
    sp.run(["ffmpeg","-v","error","-nostdin","-y","-f","rawvideo","-pix_fmt","yuv420p","-s","480x270","-r","20","-i","pipe:0","-an","-vf",vf,"-c:v","libx264","-threads","2","-g","20","-crf",str(crf),"-movflags","+faststart",str(path)],input=pixels,check=True)
def read(path):
    pixels = sp.check_output(["ffmpeg","-v","error","-nostdin","-i",str(path),"-an","-pix_fmt","yuv420p","-f","rawvideo","pipe:1"])
    assert len(pixels)==COUNT*STRIDE
    return [pixels[i:i+STRIDE] for i in range(0,len(pixels),STRIDE)]
def main():
    CASES.mkdir(exist_ok=True)
    sources=json.loads((MEDIA/"sources.json").read_text(encoding="utf-8-sig"))
    raw={}
    for source in sources:
        name=source["id"]
        src=MEDIA/(name+".mp4")
        assert hashlib.sha256(src.read_bytes()).hexdigest()==source["clipSha256"]
        raw[name]=read(src)
    plan=[]
    for ix,name in enumerate(("traffic","boat","birds")):
        start=[42,76,59][ix]
        jobs=[("freeze",0),("clean",0),("moving",13),("brief",10),("boundary",9),("below",8),("short",5),("lossy",12)]
        for kind,delay in jobs:
            key=name+"-"+kind
            mapping=list(range(COUNT))
            if kind=="freeze":
                mapping[start:start+16]=[start-1]*16
            else:
                for i in range(start,start+(1 if kind=="brief" else 36)):
                    mapping[i]=i-delay
            target=CASES/(key+".mp4")
            oracle={"id":key,"src":name,"kind":kind,"map":mapping,"crf":35 if kind=="lossy" else 23}
            (CASES/(key+".json")).write_text(json.dumps(oracle),encoding="utf-8")
            encode(target,b"".join(raw[name][j] for j in mapping),oracle["crf"])
            plan.append(key)
    constant=raw["traffic"][0]*COUNT
    encode(CASES/"static.mp4",constant)
    encode(CASES/"shift.mp4",b"".join(raw["traffic"][max(0,i-10)] for i in range(COUNT)),vf="crop=450:270:30:0,pad=480:270:0:0")
    encode(CASES/"future.mp4",b"".join(raw["traffic"][min(i+8,159)] for i in range(COUNT)))
    (CASES/"manifest.json").write_text(json.dumps(plan),encoding="utf-8")
    print(len(plan),"cases and four adversarial comparisons ready.")
if __name__ == "__main__":
    main()
