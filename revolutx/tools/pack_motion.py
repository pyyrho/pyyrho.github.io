"""Pack Blender's neutral poses into one WebP atlas per finish. Bake motion
as transform keyframes for the compositor, without any GIF or frame timer.
Run python tools/pack_motion.py ../layers with ImageMagick 7 and Pillow.
"""
import json
import math
import os
import sys
from pathlib import Path
from subprocess import run
from PIL import Image

os.environ.setdefault("MAGICK_THREAD_LIMIT", "2")
base = Path(__file__).resolve().parents[1]
folder = Path(sys.argv[1])
parts = json.loads((folder / "rig.json").read_text())
colors = ("silver","mint","caramel","sky","rose","bronze","graphite","violet")
types = ("dog","cat","parrot","fox","bunny","penguin")
names = ("Brasa","Granito","Nimbo","Lume","Broto","Gota")
durations = (3.15,3.75,3.1,3.55,3.4,2.85)
cell = 384
width = 1024
pieces = []

def pct(x):
    return f"{100*x:.3f}%"

for j, group in enumerate(parts):
    for i, obj in enumerate(group):
        ax, ay = j%3*cell, j//3*cell
        with Image.open(folder / f"silver-{i:02}.png") as im:
            box = im.getchannel("A").crop((ax,ay,ax+cell,ay+cell)).getbbox()
        assert box and min(box[:2]) > 0 and max(box[2:]) < cell, (obj["name"],box)
        x,y,right,bottom = box
        w,h = right-x+4, bottom-y+4
        obj.update(i=i,j=j,x=x-2,y=y-2,w=w,h=h,ax=x-2+ax,ay=y-2+ay)
        pieces.append(obj)

left=top=row=4
for obj in sorted(pieces,key=lambda x:-x["h"]):
    w,h = obj["w"],obj["h"]
    if left+w+4 > width:
        left=4
        top+=row+8
        row=0
    obj.update(u=left,v=top)
    left+=w+8
    row=max(row,h)
height=top+row+4

# A 3D yaw projects the tip of a moving eye farther than the flattened
# head. Follow the exact same 2D pivot, scale and angle as the face, and
# retain only the local eyelid compression from the original animation.
def anchored_eye(head, eye):
    x,y = eye["origin"]
    ox,oy = head["origin"]
    for (hx,hy,angle,sx,sy), blink in zip(head["keys"],eye["keys"],strict=True):
        dx,dy = (x-ox)*sx,(y-oy)*sy
        a = math.radians(angle)
        yield (hx + dx*math.cos(a) - dy*math.sin(a),
               hy + dx*math.sin(a) + dy*math.cos(a),
               angle, sx, sy*blink[4])

heads = ("Snout","Guardian","Thundercloud","Wisp","Bud","Jelly")
for group, label in zip(parts,heads,strict=True):
    head = next(o for o in group if o["name"].split(".")[0] == label)
    for eye in group:
        if eye["name"].split(".")[0] == "Blink":
            eye["keys"] = list(anchored_eye(head,eye))

css=["/* Generated from tools/companions.py by tools/pack_motion.py. */"]
for j, group in enumerate(parts):
    css.append(f".pet-{types[j]} .pet-figure{{--cycle:{durations[j]}s}}")
    for i,p in enumerate(group):
        w,h=p["w"],p["h"]
        x,y=p["x"],p["y"]
        xo,yo=p["origin"]
        seq=[]
        for step,(tx,ty,ang,sx,sy) in enumerate(p["keys"]):
            # Percentage translation keeps the original rig aligned at any zoom.
            value=(f"translate({pct((tx-xo)/w)},{pct((ty-yo)/h)}) "
                   f"rotate({ang:.2f}deg) scale({sx:.4f},{sy:.4f})")
            seq.append(value)
        animated = len(set(seq))>1
        label=f"rx-{names[j].lower()}-{i}"
        selector=f".pet-{types[j]} .pet-figure i:nth-child({i+1})"
        css.append(f"{selector}{{left:{pct(x/cell)};top:{pct(y/cell)};width:{pct(w/cell)};height:{pct(h/cell)};"
                   f"background-size:{pct(width/w)} {pct(height/h)};background-position:{pct(p['u']/(width-w))} {pct(p['v']/(height-h))};"
                   f"transform-origin:{pct((xo-x)/w)} {pct((yo-y)/h)};"
                   + (f"animation-name:{label}" if animated else "") + "}")
        if animated:
            css.append(f"@keyframes {label}{{")
            for k,value in enumerate(seq):
                if 0<k<48 and seq[k-1]==value==seq[k+1]: continue
                css.append(f" {pct(k/48)}{{transform:{value if k<48 else seq[0]}}}")
            css.append("}")
(base/"companion-rig.css").write_text("\n".join(css)+"\n")
print(width,height,len(pieces),flush=True)
if sys.argv[2:] == ["--css-only"]:
    sys.exit(0)
for color in sys.argv[2:] or colors:
    assert color in colors
    cmd=["magick","-size",f"{width}x{height}","xc:none"]
    for p in pieces:
        source=folder / f"{color}-{p['i']:02}.png"
        cmd += ["(",source,"-crop",f"{p['w']}x{p['h']}+{p['ax']}+{p['ay']}","+repage",
                "-channel","RGB","-selective-blur","3x1.2+10%","+channel",")",
                "-geometry",f"+{p['u']}+{p['v']}","-composite"]
    cmd+=["-strip","-quality","93","-define","webp:method=5",base/f"art/companions/{color}-rig.webp"]
    run(cmd,check=True)
    print(color,flush=True)
