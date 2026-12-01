# Convert ambientCG's 1K JPG sets to the runtime WebP maps. See SOURCES.md.
# python3 -I scripts/building-textures.py <download-dir> public/textures/buildings
import sys
from pathlib import Path
from PIL import Image

source, output = map(Path, sys.argv[1:])
output.mkdir(parents=True, exist_ok=True)


def read(asset, channel, mode, size):
    return Image.open(source / asset / f'{asset}_1K-JPG_{channel}.jpg').convert(mode).resize(
        (size, size), Image.Resampling.LANCZOS)


def save(image, file, quality=86):
    image.save(output / file, 'WEBP', quality=quality, method=6)


brick = read('Bricks101', 'Color', 'RGBA', 1024)
# Keep mortar and brick independently tintable in a single filtered lookup.
height = read('Bricks101', 'Displacement', 'L', 1024)
brick.putalpha(height.point([round(255 * (0.32 + 0.68 * min(1, max(0, (h / 255 - .60) / .13)))) for h in range(256)]))
save(brick, 'brick.webp')
# Tangent-space OpenGL normal XY and roughness, stored as linear RGB.
normal = read('Bricks101', 'NormalGL', 'RGB', 512)
roughness = read('Bricks101', 'Roughness', 'L', 512)
save(Image.merge('RGB', (*normal.split()[:2], roughness)), 'brick_n.webp', 94)
save(read('RoofingTiles003', 'Color', 'RGB', 512), 'slate.webp')
save(read('Concrete034', 'Color', 'RGB', 512), 'stone.webp')
