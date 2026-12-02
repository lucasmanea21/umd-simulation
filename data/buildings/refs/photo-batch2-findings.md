# Photo batch 2: research findings

Companion to [photo-batch2.json](photo-batch2.json) and [../inventory-batch2.json](../inventory-batch2.json).
This batch covers the 287 inventory entries not marked `matched`, in 270 groups. Entries that share a name, such as SECU
Stadium parts and the Montgomery Hall ways, are grouped. Status values: `photo-found` means the spec was written from
photos that were actually viewed. `no-photo` and `skip-or-simple` are the other two. Nothing in this batch is tagged matched.

## Where the photos came from

- **UMD Facilities Management building photos** supplied most of the references. They follow the pattern
  `https://facilities.umd.edu/sites/default/files/styles/optimized/public/UMDBuildings/<bldg#>.jpg`, with building
  numbers from `https://api.umd.io/v1/map/buildings` (field `id`). They are copyrighted and used as visual reference only.
- **Wikimedia Commons** covers few UMD buildings: about 70 files in *Buildings of the University of Maryland, College Park*.
  Licences and authors are recorded from extmetadata.
- UMD ResLife, Division of Research and Facilities (drf.umd.edu), umterps.com, department pages and architects' project
  pages were used as visual reference only.
- The anonymous Openverse API, used to find CC Flickr photos, returned HTTP 401 under shared load and contributed nothing.

## OSM names that disagree with photos or UMD data (check before modelling labels)

| OSM name | Finding |
|---|---|
| Zeta Beta Tau Fraternity House (bldg 139) | Portico lettered **SIGMA CHI** |
| Tau Kappa Epsilon Fraternity House (bldg 128) | Portico lettered **ZETA BETA TAU** |
| Sigma Phi Epsilon Fraternity House (bldg 133) | Portico lettered **GAMMA PHI BETA**. The FSL table agrees. |
| Phi Sigma Kappa Fraternity House (bldg 127) | Portico says PHI SIGMA KAPPA, so OSM is right. umd.io says Pi Kappa Alpha. |
| Beta Theta Pi / Alpha Sigma Phi | Fraternity Row houses 6 and 9. umd.io names differ (Delta Chi; house 9 now a university residence). |
| University of Maryland Police Department (bldg 007) | Portico lettered **POCOMOKE BUILDING** |
| Gossett Football Team House | Now **Gossett Hall**, the student-athlete academic centre. Football moved to Jones-Hill House. |
| William E. Kirwan Hall | Former Mathematics Building. Old signage remains. |
| Atlantic Building | Former Computer & Space Sciences Building. Wikipedia places IPST offices here, which could be confused with bldg 085. |
| Energy Research Facility | Signed Institute for Research in Electronics & Applied Physics (IREAP) |
| Worchester Hall | Misspelling of **Worcester Hall** (bldg 051) |
| Turner Hall Visitor Center | Visitor centre moved to The Hotel |
| President Residence | The 1956 house was demolished around 2011. The current one is **University House** (2012, bldg 164). The Commons "presidential mansion" photos show the demolished house, so do not use them. |
| Tyser Tower | Rebuilt in 2009. The old Facilities photo shows the previous press box. 2010 Commons photos used. |
| Anacostia (place_number 332) | Not in the Facilities inventory or umd.io. Stale or wrong label. Recorded as `no-photo`. |
| Shipley Field House | The baseball grandstand at Bob "Turtle" Smith Stadium (bldg 159) |
| North Gate | A small guard booth (bldg 295), not the brick gateway. The brick piers and lodge are bldg 299, Gate House. |
| West Gate | The first reference showed SECU Stadium’s Westgate. The [UMD Facilities listing](https://facilities.umd.edu/info-resources/building-inventory?page=10) provides an exterior photo of the mapped Stadium Drive booth (297). |
| WeWork | umd.io calls this footprint Plant Operations & Maintenance Shops (006). The photo shows a WeWork with a large Maryland-flag "M" mural. |
| UMGC/Inn & Conference Center | Now signed as the College Park Marriott Hotel & Conference Center. The two UMGC ways need checking: one chunk thinks way 1495484497 is the Inn (bldg 345), not the Services Center (346). |

## Other notes

- **Discovery House** (graduate housing, opened 2026) replaced Old Leonardtown (bldgs 238–243, demolished 2024). The
  remaining "Leonardtown Housing" entries are the 1982 blocks.
- **Unnamed footprints identified** through umd.io proximity and a Facilities photo: 23988166 is the Alpha Epsilon Pi house
  (six-column portico), 20447083 is the Animal Science/Agricultural Engineering Building, 23545078 is the Aquatics Center,
  and 20447092 is South Campus Commons 1. The other unnamed entries record their nearest umd.io point in `notes`.
- **CHP Energy Plant** has the same position as umd.io "Energy Plant" (bldg 001): a tall brick block with two silver stacks.
- **Service Building** (UMD Police) has a full white portico, so it should not be modelled as a plain box.
- **Harford Hall** shows two different lettered porticoes: six Corinthian columns on one side and four columns on the
  other. Check orientation against aerial imagery.
- Zupnik Hall and Yahentamitsi photos are recent (construction-era or architect photos), so final cladding may differ.
