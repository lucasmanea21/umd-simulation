"""Pair screenshot PNGs from shots.mjs with local reference thumbnails."""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps


ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("shots", type=Path, help="External directory created by shots.mjs")
parser.add_argument("--photo-batch", choices=["1", "2"], default="1")
args = parser.parse_args()
shots = args.shots.resolve()
if shots.is_relative_to(ROOT):
    parser.error("keep review images outside the repository")

output = shots / "compare"
refs_dir = ROOT / "data/buildings/refs"

if args.photo_batch == "2":
    views = json.loads((refs_dir / "photo-batch2-views.json").read_text())
    research = json.loads((refs_dir / "photo-batch2.json").read_text())
    sources = {
        key["osmId"]: group
        for group in research["buildings"]
        for key in group["osmIds"]
    }
    width, height, margin, header = 620, 350, 16, 62
    title_font = ImageFont.load_default(size=17)
    label_font = ImageFont.load_default(size=13)
    for view in views:
        osm_id = view["osmId"]
        group = sources[view.get("source", osm_id)]
        image_id = group["osmIds"][0]["osmId"]
        photo = group["photos"][view["reference"]]
        sheet = Image.new("RGB", (2 * width + 3 * margin, height + header + margin), "#181c22")
        draw = ImageDraw.Draw(sheet)
        draw.text((margin, 7), f'{view["name"]}   |   OSM {view.get("osmType", "way")}/{osm_id}',
                  font=title_font, fill="#ffffff")
        credit = f'{photo["author"]} · {photo["license"]}'
        if image_id != osm_id:
            credit += f" · grouped reference {image_id}"
        draw.text((margin + width + margin, 26), credit, font=label_font, fill="#c1cbd9")
        thumbnail = output / "refs" / f'{image_id}-{view["reference"]}.jpg'
        if not thumbnail.exists():
            thumbnail = output / "refs" / f"{image_id}.jpg"
        images = [("Ground-level campus render", shots / f"{osm_id}.png"),
                  ("Reference thumbnail", thumbnail)]
        for column, (label, path) in enumerate(images):
            x = margin + column * (width + margin)
            draw.text((x, 44), label, font=label_font, fill="#c1cbd9")
            draw.rectangle((x, header, x + width, header + height), fill="#101216")
            with Image.open(path) as source:
                tile = ImageOps.contain(source.convert("RGB"), (width, height), Image.Resampling.LANCZOS)
            sheet.paste(tile, (x + (width - tile.width) // 2, header + (height - tile.height) // 2))
        sheet.save(output / f"{osm_id}.png")
    print(f"Wrote {len(views)} comparison pairs to {output}")
    raise SystemExit

records = json.loads((refs_dir / "photo-batch1.json").read_text())
pairs = []
for record in records:
    if record["status"] != "matched":
        continue
    title = f'{record["name"]}   |   OSM {record["osmId"]}'
    pairs.append((title, str(record["osmId"]), record["referenceThumbnail"]))
    for view in record["shot"].get("extraViews", []):
        thumbnail = view.get("referenceThumbnail", record["referenceThumbnail"])
        pairs.append((f'{title}   |   {view["name"]}', view["name"], thumbnail))

width, height, margin, header = 620, 350, 16, 44
rows_per_page = 5
title_font = ImageFont.load_default(size=17)
label_font = ImageFont.load_default(size=14)
for offset in range(0, len(pairs), rows_per_page):
    rows = pairs[offset:offset + rows_per_page]
    sheet = Image.new("RGB", (2 * width + 3 * margin, len(rows) * (height + header + margin)), "#181c22")
    draw = ImageDraw.Draw(sheet)
    for row, (title, render, reference) in enumerate(rows):
        y = row * (height + header + margin)
        draw.text((margin, y + 3), title, font=title_font, fill="#ffffff")
        images = [("Campus render", shots / f"{render}.png"),
                  ("Reference thumbnail", output / "refs" / f"{reference}.jpg")]
        for column, (label, path) in enumerate(images):
            x = margin + column * (width + margin)
            draw.text((x, y + 25), label, font=label_font, fill="#c1cbd9")
            draw.rectangle((x, y + header, x + width, y + header + height), fill="#101216")
            with Image.open(path) as source:
                tile = ImageOps.contain(source.convert("RGB"), (width, height), Image.Resampling.LANCZOS)
            sheet.paste(tile, (x + (width - tile.width) // 2, y + header + (height - tile.height) // 2))
    sheet.save(output / f"sheet-{offset // rows_per_page + 1:02}.png")
print(f"Wrote {len(pairs)} comparison pairs to {output}")
