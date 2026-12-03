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
outlines share the main building's photo work. Orphaned parts have their own entries. The footprint data
inherits the OSM attribution and license in [SOURCES.md](../../SOURCES.md).

Batch 1's [reference manifest](refs/photo-batch1.json) records the source views, observed features and review
camera poses for each completed footprint. Its `model` field identifies the corresponding entry in
[`photo-match.json`](../landmarks/photo-match.json). Match future work by the typed OSM key, then take the
next pending rank. Use `matched` after applying a photo-backed spec, or `no-photo` with a note about the search
and the generic model retained. Keep reference thumbnails and rendered images outside the repo.

`node scripts/shots.mjs --photo-batch 1` verifies that the referenced models load and captures the saved
poses. Once the reference thumbnails are in the output directory's `compare/refs` folder, run
`python3 scripts/photo-contact-sheet.py <shot-directory>` to regenerate the paired sheets.

Batch 2 records outcomes in [inventory-batch2.json](inventory-batch2.json), sources and findings in
[photo-batch2.json](refs/photo-batch2.json), and geometry and shader settings in
[specs/photo-batch2.json](specs/photo-batch2.json). A grouped record can use one photo for several mapped
wings. The visible parts of a hidden outline have their own settings in the specs.
The [comparison scores](refs/photo-batch2-scores.json) cover every applied record and identify its
ground-level render and reference thumbnail.

Run `node scripts/shots.mjs --photo-batch 2` to validate the models and capture the
[ground-level views](refs/photo-batch2-views.json). Store the credited reference thumbnails in the
output directory's `compare/refs` folder, named by the research group's first OSM ID.
If a group uses several thumbnails, add the zero-based photo index to alternate filenames, for
example `980371041-3.jpg`. Run
`python3 scripts/photo-contact-sheet.py --photo-batch 2 <shot-directory>` for one comparison PNG per record.

To seed a fresh manifest from the built world, run `node pipeline/inventory.mjs`. The script requires a
new destination so it cannot overwrite photo research added to the manifest.

[`facts.json`](facts.json) holds the sourced inspect-card copy: a short description,
year built or renovated, occupant list and citations for campus buildings matched to
the UMD Facilities Building Inventory, the landmark dataset, OpenStreetMap and
Wikidata. Rebuild it with `python3 scripts/build-building-facts.py` after refreshing
the inventory dump used by that script. Descriptions are summaries of the cited
sources; the compiler does not invent facts.
