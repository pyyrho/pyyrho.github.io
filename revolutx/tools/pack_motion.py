"""Pack Blender frames (352px cells) as posters and independent WebP loops.
Run python tools/pack_motion.py frames [finish ...] with ImageMagick 7.
"""
import os
import sys
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory

out = Path(__file__).resolve().parents[1] / 'art/companions'
out.mkdir(parents=True, exist_ok=True)
names = ('brasa','granito','nimbo','lume','broto','gota')
colors = ('silver','caramel','mint','sky','violet','rose','bronze','graphite')
frames = Path(sys.argv[1])
os.environ.setdefault('MAGICK_THREAD_LIMIT','2')

def magick(*args):
    run(['magick', *args], check=True)

# Keep sharp silhouettes and transparent edges. Decode only the selected loop.
for color in sys.argv[2:] or colors:
    if color not in colors:
        raise ValueError(color)
    with TemporaryDirectory() as tmp:
        for i in range(24):
            poster = ['(', '+clone', '-quality', '90', '-write', out/f'{color}.webp', '+delete', ')'] if i == 0 else []
            magick(frames/f'{color}-{i:02}.png', '-channel','RGB',
                   '-selective-blur','3x1.3+12%', '-unsharp','0x1+0.5+0.04',
                   '+channel','-strip', *poster, '-crop','352x352','+repage',
                   '-define','png:compression-level=1',Path(tmp)/f'{i:02}-%d.png')
        for tile, name in enumerate(names):
            paths = [Path(tmp)/f'{i:02}-{tile}.png' for i in range(24)]
            magick('-delay','10','-loop','0', *paths, '-strip', '-quality','85' if color=='silver' else '82',
                   '-define','webp:method=5', out/f'{color}-{name}.webp')
    print(color, flush=True)
