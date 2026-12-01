# Converts the CC0 ambientCG source maps (downloaded outside the repo) into the WebP files in public/textures/buildings/.
#   python3 -I scripts/building-textures.py <download dir> <repo>/public/textures/buildings
# Sources and licences: SOURCES.md ("Building textures"). Each output is a straight resize + WebP encode; the *_h maps pack
# displacement (R), ambient occlusion (G, 1 if the source has none) and roughness (B) as linear data.
import sys, json
from pathlib import Path
from PIL import Image

src, out = Path(sys.argv[1]), Path(sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
SETS = {  # output name: (ambientCG id, colour size, data size)
    'brick': ('Bricks101', 1024, 512),
    'slate': ('RoofingTiles003', 512, 256),
    'stone': ('Concrete034', 512, 256),
}
def srgb_to_lin(c):
    c /= 255.0
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
meta = {}
for name, (aid, cs, ds) in SETS.items():
    d = src / aid
    col = Image.open(d / f'{aid}_1K-JPG_Color.jpg').convert('RGB')
    col.resize((cs, cs), Image.LANCZOS).save(out / f'{name}.webp', 'WEBP', quality=82, method=6)
    disp = Image.open(d / f'{aid}_1K-JPG_Displacement.jpg').convert('L').resize((ds, ds), Image.LANCZOS)
    aop = d / f'{aid}_1K-JPG_AmbientOcclusion.jpg'
    ao = Image.open(aop).convert('L').resize((ds, ds), Image.LANCZOS) if aop.exists() else Image.new('L', (ds, ds), 255)
    rough = Image.open(d / f'{aid}_1K-JPG_Roughness.jpg').convert('L').resize((ds, ds), Image.LANCZOS)
    Image.merge('RGB', (disp, ao, rough)).save(out / f'{name}_h.webp', 'WEBP', quality=90, method=6)
    # mean linear colour of the albedo: the shaders divide by it so a per-building tint can recolour the photo texture
    small = col.resize((128, 128), Image.BOX); raw = small.tobytes(); px = [raw[i:i + 3] for i in range(0, len(raw), 3)]
    if name == 'brick':  # brick faces only: the shader keeps the mortar (displacement < 0.66) in its photo colour
        hraw = disp.resize((128, 128), Image.BOX).tobytes(); px = [p for p, h in zip(px, hraw) if h / 255 > 0.72]
    meta[name] = [round(sum(srgb_to_lin(p[i]) for p in px) / len(px), 4) for i in range(3)]
print(json.dumps(meta))
