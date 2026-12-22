"""Compile transparent WebP sheets with ImageMagick 7 after both Blender passes."""
from pathlib import Path
from subprocess import run

out = Path('art/companions')
out.mkdir(parents=True, exist_ok=True)
for color in ('silver', 'caramel', 'mint', 'sky', 'violet', 'rose', 'bronze', 'graphite'):
    frames = [f'frames/{color}-{i:02}.png' for i in range(24)]
    run(['magick', '-delay', '10', '-loop', '0', *frames,
         '-channel', 'RGB', '-blur', '0x.74', '+channel', '-resize', '432x288',
         '-strip', '-quality', '74', '-define', 'webp:method=5', out / (color+'-motion.webp')], check=True)
    run(['magick', f'posters/{color}-00.png', '-channel', 'RGB', '-blur', '0x.66',
         '+channel', '-resize', '936x624', '-strip', '-quality', '86', out / (color+'.webp')], check=True)
