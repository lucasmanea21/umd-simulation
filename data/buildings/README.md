# Campus building photo inventory

[`inventory.json`](inventory.json) is the starting manifest for photo recreation. The typed OSM key
(`osmType` and `osmId`) identifies the building footprint. Positions are approximate WGS84 footprint
centroids. A null name means the model has no mapped name for the building.

Ranks start with buildings from the existing landmark list, then cover the remaining academic,
residential, athletic, dining, and landmark buildings. Within each group, larger and taller buildings
closer to McKeldin Mall tend to rank earlier. Small outbuildings and anonymous boxes can be
`skip-or-simple`. Categories use OSM tags and names, with UMD's [residence hall list](https://reslife.umd.edu/explore-halls/residence-halls)
to identify halls mapped with a generic building tag.

The OSM footprint for 251 North is unnamed and carries `place_number=251`. The 251 North name and
dining category follow [UMD Dining Services](https://dining.umd.edu/hours/dining-halls/251-north)
and the [UMD facilities directory](https://facilities.umd.edu/info-resources/building-inventory?page=7).

The manifest includes building outlines replaced by rendered parts. Attached parts and duplicate
outlines share the main building's photo work. Orphaned parts have their own entries. All entries start
with `photoStatus: pending`. The footprint data inherits the OSM attribution and license in [SOURCES.md](../../SOURCES.md).

Batch 1's [reference manifest](refs/photo-batch1.json) records the source views, observed features and review
camera poses for each completed footprint. Its `model` field identifies the corresponding entry in
[`photo-match.json`](../landmarks/photo-match.json). Match future work by the typed OSM key, then take the
next pending rank. Use `matched` after applying a photo-backed spec, or `no-photo` with a note about the search
and the generic model retained. Keep reference thumbnails and rendered images outside the repo.

`node scripts/shots.mjs --photo-batch 1` verifies that the referenced models load and captures the saved
poses. Once the reference thumbnails are in the output directory's `compare/refs` folder, run
`python3 scripts/photo-contact-sheet.py <shot-directory>` to regenerate the paired sheets.

To seed a fresh manifest from the built world, run `node pipeline/inventory.mjs`. The script requires a
new destination so it cannot overwrite photo research added to the manifest.
