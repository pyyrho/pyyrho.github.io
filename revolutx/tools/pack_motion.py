# From revolutx/: RX_MOTION=1 SAMPLES=10 blender -b -P tools/companions.py -- frames all 152
from PIL import Image,ImageFilter
from pathlib import Path
for p in Path('frames').glob('*0.webp'):
    name=p.stem[:-1]
    frames=[Image.open(f'frames/{name}{i}.webp').convert('RGBA').filter(ImageFilter.GaussianBlur(.68)) for i in range(8)]
    frames[0].save('art/companions/'+name+'-motion.webp',save_all=True,append_images=frames[1:],duration=[1350,80,80,95,420,85,95,110],loop=0,quality=81,method=5)
    assert Image.open('art/companions/'+name+'-motion.webp').n_frames==8
