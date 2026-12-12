# Sources and licenses

| Data | Source | License | Used for |
|---|---|---|---|
| Building footprints, heights/levels tags, roads, paths, water, trees, landuse | OpenStreetMap via Overpass API (https://overpass-api.de/) | ODbL 1.0, © OpenStreetMap contributors | world geometry |
| Terrain | USGS 3D Elevation Program (3DEP), 1/3 arc-second or 1 m DEM (https://www.usgs.gov/3d-elevation-program) | Public domain (US Government) | ground heightfield |
| Oswald typeface (self-hosted WOFF2 in `public/fonts/`) | [The Oswald Project](https://github.com/googlefonts/OswaldFont), Vernon Adams, Kalapi Gajjar and Cyreal | SIL Open Font License 1.1 (`public/fonts/OFL.txt`) | HUD heading type |

Landmark metadata and reference photos (Wikimedia Commons, per-file licenses) are added by the landmarks slice.
List every file, its URL, author and license here.

## Multiplayer services and protocol

- WebRTC uses the MIT-licensed Trystero 0.27 Nostr strategy and its default Google and Cloudflare STUN endpoints. The ICE config includes freeTURN endpoints for UDP, TCP and TLS with public `free` credentials. The free community development service can change or disappear. On 2026-12-02, Google and Cloudflare public resolvers returned NXDOMAIN for `freeturn.net`. Its stated 2 Mbit/s per-peer limit, no-logging terms and TURN connectivity could not be verified from the test box. [Trystero](https://github.com/dmotz/trystero) · [freeTURN](https://freeturn.net/) · [Google DNS response](https://dns.google/resolve?name=freeturn.net&type=A)
- The separate pose fallback uses the NIP-01 event format and BIP-340 Schnorr signatures via MIT-licensed `@noble/secp256k1` 3.2.0. Public relays can observe room tags, display names and poses. They are community services with independent uptime and rate policies. [NIP-01](https://github.com/nostr-protocol/nips/blob/master/01.md) · [noble-secp256k1](https://github.com/paulmillr/noble-secp256k1)

Node `ws` probes on 2026-12-02 used separate publisher and subscriber sockets with the live site's origin. A pass required `EOSE`, `OK true` and an echo of the same signed ephemeral kind `24317` event to the tag-filtered subscriber.

| Relay (WSS) | Result | Pool |
|---|---|---|
| `relay.ditto.pub` | Passed | Initial |
| `relay.snort.social` | Passed | Initial |
| `relay.primal.net` | Passed | Initial |
| `nos.lol` | Passed | Initial |
| `yabu.me` | Passed | Spare |
| `nostr.data.haus` | Passed | Spare |
| `relay.nostr.net` | Passed | |
| `relay.angor.io` | Passed | |
| `relay.damus.io` | HTTP 503 at handshake | |

## Live world astronomy

- Solar altitude and azimuth use self-written Julian-century calculations from the NOAA solar calculator's Meeus equations. The observer is 38.986° N, 76.943° W. The world projection uses +X east, +Y up, and +Z south. [NOAA solar calculation details](https://gml.noaa.gov/grad/solcalc/calcdetails.html) · [World build projection](data/world/meta.json)
- The smoke reference uses an independent calculation with NOAA's fractional-year equation of time and solar declination, at the −0.833° sunrise/sunset threshold. For June 21, 2026 in College Park it gives 05:42 and 20:36 EDT, rounded to the minute. The solar-noon altitude references are approximately 51.01° at the March equinox and 74.45° at the June solstice. [NOAA general solar position calculations](https://gml.noaa.gov/grad/solcalc/solareqns.PDF)
- Lunar position uses a self-written low-precision orbit with the largest longitude and latitude perturbations, distance correction, and spherical topocentric parallax. Illuminated fraction comes from the Sun–Moon elongation. [Paul Schlyter, Computing planetary positions](https://www.stjarnhimlen.se/comp/ppcomp.html#9)

## ASSUMPTIONS (not verified)

- Jetpack handling uses game tuning. Gravity is 20 m/s², full thrust adds 54 m/s², and vertical speed is limited to
  25 m/s up and 42 m/s down. Thrust is unlimited: holding Space or Jet applies thrust until release, with no fuel
  tank or meter. Thrust fades from 60 to 70 m above local terrain, with an 80 m ceiling. Roof support uses
  approximate horizontal footprint envelopes. An elevated cover without a mapped underside is treated as a thin roof.
- The daytime sky dome adapts the Preetham sky model from three.js `examples/jsm/objects/Sky.js` (MIT License, © three.js authors, https://github.com/mrdoob/three.js/blob/r170/examples/jsm/objects/Sky.js), evaluated per vertex and on the CPU for fog/haze colours, then blended into the art-directed twilight and night palette. Clouds, sun-side haze, shadows and post-processing (AO, bloom, grade, FXAA-style edge filter) are original procedural code.
- Sky colours and atmospheric twilight use a clear-weather palette keyed to geometric solar altitude. Stars are a fixed procedural pattern, and the moon disc is enlarged for readability. The ephemeris omits local atmospheric refraction and observer elevation. Terrain and the existing procedural skyline shape the visible horizon.
- Street-light operating hours, warm pool radius and brightness, and occupied windows are artistic estimates. Window selection uses a deterministic hash of facade bays and floors or nearby kit sash instances. Existing OSM and inferred Mall lamp positions supply the pool centres.
- Ground shadows use the direction at load when the Sun is at least 8° above the horizon. The raster fades as the sun moves away from that direction and through twilight. A session loaded at night or with a low sun gets contact shadows through the next daylight period until reload. High quality also tracks daytime light using the existing real-time shadow map.
- URL weekdays select a date in the current New York Sunday–Saturday week. Clock overrides use the earlier occurrence of repeated fall times and advance through missing spring times. Tick mode advances the resolved instant from the first clock call.
- Location labels use named OSM geometries and inferred 35 m building and 25 m road distances. Where named areas overlap, the smaller bounding box takes precedence. The student and gait are procedural. The camera uses terrain and the mapped building footprints as ground-level obstructions.

## Exact queries used by the pipeline (slice 1)
Run 2026-11-30 (US/Eastern evening; timestamps in `data/world/meta.json` → `osmFetched`, `terrain.fetched`, UTC 2026-12-01).
Bounding box (S,W,N,E) = 38.9795,-76.9575,38.9985,-76.9245. User-Agent: `umd-campus-pipeline/0.1`.

| Data | Endpoint | Query | License |
|---|---|---|---|
| OSM (all vector data) | `POST https://overpass-api.de/api/interpreter` (fallbacks: `https://maps.mail.ru/osm/tools/overpass/api/interpreter`, `https://overpass.kumi.systems/api/interpreter`; whichever answered is stored as `_endpoint` in each cache file) | `[out:json][timeout:180]; (…); out geom;` with: `way/relation[building]` + `[building:part]`; `way[highway]`; `way/relation[amenity=parking]`, `way[amenity=parking_space]`; `way/relation[landuse]`, `[leisure]`, `way[natural~wood|scrub|wetland|grassland|heath|sand|bare_rock]`, `way[amenity~grave_yard|school|college|university]`; `way/relation[natural=water]`, `way[landuse=reservoir]`; `way[waterway]`; `node[natural=tree]`, `way[natural=tree_row]`; `way[railway]`; campus relation 14718558 | ODbL 1.0 © OpenStreetMap contributors |
| Terrain | `GET https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=…&bboxSR=4326&imageSR=4326&size=128,128&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image` (30 tiles, ≈4 m pixels; the service serves the best available 3DEP source) | USGS 3DEP, public domain |

Derived: `data/world/world.json.gz` and `meta.json` are derivative databases of OSM data and must be shared under ODbL with the attribution above
(the app shows it bottom-right). The 3DEP-derived heightfield is public domain.
## Landmarks

The [landmark inventory](data/landmarks/landmarks.json) records access dates and identifies the fields supported by each source. OpenStreetMap provides the approximate positions, object IDs and selected building tags. Architectural references inform the procedural facades. Dimensions and colors marked as modeling notes are estimates.

### Campus, facilities and map references

#### OpenStreetMap

- [OpenStreetMap • A. James Clark Hall (way 363185813)](<https://www.openstreetmap.org/way/363185813>)
- [OpenStreetMap • Adele H. Stamp Student Union (way 23543832)](<https://www.openstreetmap.org/way/23543832>)
- [OpenStreetMap • Brendan Iribe Center for Computer Science and Engineering (way 684949095)](<https://www.openstreetmap.org/way/684949095>)
- [OpenStreetMap • Chapel Field (way 26339235)](<https://www.openstreetmap.org/way/26339235>)
- [OpenStreetMap • Clarice Smith Performing Arts Center (relation 9660599)](<https://www.openstreetmap.org/relation/9660599>)
- [OpenStreetMap • Edward St. John Learning and Teaching Center (way 476961971)](<https://www.openstreetmap.org/way/476961971>)
- [OpenStreetMap • Eppley Recreation Center (way 23545077)](<https://www.openstreetmap.org/way/23545077>)
- [OpenStreetMap • Francis Scott Key Hall (way 23544871)](<https://www.openstreetmap.org/way/23544871>)
- [OpenStreetMap • Hornbake Library (way 23580263)](<https://www.openstreetmap.org/way/23580263>)
- [OpenStreetMap • Jeong H Kim Engineering Building (way 23937556)](<https://www.openstreetmap.org/way/23937556>)
- [OpenStreetMap • Jimenez Hall (way 23578622)](<https://www.openstreetmap.org/way/23578622>)
- [OpenStreetMap • Jones-Hill House (way 23502754)](<https://www.openstreetmap.org/way/23502754>)
- [OpenStreetMap • LeFrak Hall (way 314901003)](<https://www.openstreetmap.org/way/314901003>)
- [OpenStreetMap • Marie Mount Hall (way 23544831)](<https://www.openstreetmap.org/way/23544831>)
- [OpenStreetMap • McKeldin Mall (way 27643847)](<https://www.openstreetmap.org/way/27643847>)
- [OpenStreetMap • McKeldin Mall fountain (way 66574557)](<https://www.openstreetmap.org/way/66574557>)
- [OpenStreetMap • Memorial Chapel (way 23579314)](<https://www.openstreetmap.org/way/23579314>)
- [OpenStreetMap • Mitchell Building (way 23970685)](<https://www.openstreetmap.org/way/23970685>)
- [OpenStreetMap • Morrill Hall (way 24306090)](<https://www.openstreetmap.org/way/24306090>)
- [OpenStreetMap • Rossborough Inn (way 1499355407)](<https://www.openstreetmap.org/way/1499355407>)
- [OpenStreetMap • Rossborough Inn (way 23988920)](<https://www.openstreetmap.org/way/23988920>)
- [OpenStreetMap • SECU Stadium (way 23547175)](<https://www.openstreetmap.org/way/23547175>)
- [OpenStreetMap • Shoemaker Building (way 23579330)](<https://www.openstreetmap.org/way/23579330>)
- [OpenStreetMap • Symons Hall (way 23937007)](<https://www.openstreetmap.org/way/23937007>)
- [OpenStreetMap • Taliaferro Hall (way 24942053)](<https://www.openstreetmap.org/way/24942053>)
- [OpenStreetMap • Testudo (Alumni Center) (node 259042570)](<https://www.openstreetmap.org/node/259042570>)
- [OpenStreetMap • Testudo (McKeldin) (node 259042342)](<https://www.openstreetmap.org/node/259042342>)
- [OpenStreetMap • Theodore R. McKeldin Library (way 23408799)](<https://www.openstreetmap.org/way/23408799>)
- [OpenStreetMap • Thomas V. Miller, Jr. Administration Building (way 23544752)](<https://www.openstreetmap.org/way/23544752>)
- [OpenStreetMap • Thurgood Marshall Hall (way 958049551)](<https://www.openstreetmap.org/way/958049551>)
- [OpenStreetMap • Tydings Hall (way 23546167)](<https://www.openstreetmap.org/way/23546167>)
- [OpenStreetMap • Van Munching Hall (way 24006939)](<https://www.openstreetmap.org/way/24006939>)
- [OpenStreetMap • XFINITY Center (way 23544340)](<https://www.openstreetmap.org/way/23544340>)

#### UMD Building Inventory

- [UMD Building Inventory • 009 Memorial Chapel](<https://facilities.umd.edu/info-resources/building-inventory/bldg-009>)
- [UMD Building Inventory • 034 Jiménez Hall](<https://facilities.umd.edu/info-resources/building-inventory/bldg-034>)
- [UMD Building Inventory • 035 McKeldin Library](<https://facilities.umd.edu/info-resources/building-inventory/bldg-035>)
- [UMD Building Inventory • 037 Shoemaker Building](<https://facilities.umd.edu/info-resources/building-inventory/bldg-037>)
- [UMD Building Inventory • 038 LeFrak Hall](<https://facilities.umd.edu/info-resources/building-inventory/bldg-038>)
- [UMD Building Inventory • 039 Van Munching Hall](<https://facilities.umd.edu/info-resources/building-inventory/bldg-039>)
- [UMD Building Inventory • 040 Morrill Hall](<https://facilities.umd.edu/info-resources/building-inventory/bldg-040>)
- [UMD Building Inventory • 042 Millard and Joseph Tydings Hall](<https://facilities.umd.edu/info-resources/building-inventory/bldg-042>)
- [UMD Building Inventory • 043 Taliaferro Hall](<https://facilities.umd.edu/info-resources/building-inventory/bldg-043>)
- [UMD Building Inventory • 046 Marie Mount Hall](<https://facilities.umd.edu/info-resources/building-inventory/bldg-046>)
- [UMD Building Inventory • 048 Francis Scott Key Hall](<https://facilities.umd.edu/info-resources/building-inventory/bldg-048>)
- [UMD Building Inventory • 052 Clarence M. Mitchell, Jr. Building](<https://facilities.umd.edu/info-resources/building-inventory/bldg-052>)
- [UMD Building Inventory • 068 Geary F. Eppley Recreation Center](<https://facilities.umd.edu/info-resources/building-inventory/bldg-068>)
- [UMD Building Inventory • 076 Symons Hall](<https://facilities.umd.edu/info-resources/building-inventory/bldg-076>)
- [UMD Building Inventory • 077 Thomas V. Miller, Jr. Administration Building](<https://facilities.umd.edu/info-resources/building-inventory/bldg-077>)
- [UMD Building Inventory • 080 Rossborough Inn](<https://facilities.umd.edu/info-resources/building-inventory/bldg-080>)
- [UMD Building Inventory • 147 Hornbake Library](<https://facilities.umd.edu/info-resources/building-inventory/bldg-147>)
- [UMD Building Inventory • 162 Cole Field House / Jones-Hill House](<https://facilities.umd.edu/info-resources/building-inventory/bldg-162>)
- [UMD Building Inventory • 163 Adele H. Stamp Student Union](<https://facilities.umd.edu/info-resources/building-inventory/bldg-163>)
- [UMD Building Inventory • 225 Jeong H. Kim Engineering Building](<https://facilities.umd.edu/info-resources/building-inventory/bldg-225>)
- [UMD Building Inventory • 226 Edward St. John Learning and Teaching Center](<https://facilities.umd.edu/info-resources/building-inventory/bldg-226>)
- [UMD Building Inventory • 360 Xfinity Center](<https://facilities.umd.edu/info-resources/building-inventory/bldg-360>)
- [UMD Building Inventory • 386 Clarice Smith Performing Arts Center](<https://facilities.umd.edu/info-resources/building-inventory/bldg-386>)
- [UMD Building Inventory • 429 A. James Clark Hall](<https://facilities.umd.edu/info-resources/building-inventory/bldg-429>)
- [UMD Building Inventory • 432 Brendan Iribe Center for Computer Science and Engineering](<https://facilities.umd.edu/info-resources/building-inventory/bldg-432>)
- [UMD Building Inventory • 433 Thurgood Marshall Hall](<https://facilities.umd.edu/info-resources/building-inventory/bldg-433>)

#### Other institutional and architectural references

- [Maryland Athletics • Cole Field House](<https://umterps.com/sports/2020/5/6/cole-field-house>)
- [Maryland Athletics • Jones-Hill House](<https://umterps.com/facilities/jones-hill-house/1072>)
- [Maryland Athletics • SECU Stadium](<https://umterps.com/facilities/secu-stadium/1>)
- [Maryland Board of Public Works • 1988 Portico repair award](<https://bpw.maryland.gov/MeetingDocsArchives/10-1988%20October%205%20Minutes.pdf?csf=1&e=PnJWEJ#page=88>)
- [Maryland Today • A Historical Inn-vestigation](<https://today.umd.edu/historical-inn-vestigation-49de9bf8-cb5c-40c2-b9b2-f33080a7cb38>)
- [Maryland Today • A Silver Anniversary for the Gold Standard in Performing Arts](<https://today.umd.edu/a-silver-anniversary-for-the-gold-standard-in-performing-arts>)
- [MPower Maryland campus profile](<https://mpower.maryland.edu/umcp/>)
- [Omicron Delta Kappa • ODK Fountain](<https://odk.umd.edu/odk-fountain>)
- [Staging Sacred Space • Chapel architectural description](<https://www.academia.edu/66231859/STAGING_SACRED_SPACE_A_Ritual_Performance_History_of_the_UMD_Memorial_Chapel>)
- [Stamp building maps](<https://stamp.umd.edu/visit/building_map>)
- [Stamp • About Memorial Chapel](<https://stamp.umd.edu/visit/memorial_chapel/about_memorial_chapel>)
- [SustainableUMD Buildings](<https://sustainability.umd.edu/buildings>)
- [SustainableUMD • ESJ green roofs](<https://sustainability.umd.edu/news/built-be-green-edward-st-john-teaching-and-learning-center>)
- [Terp Magazine • A Built Legacy](<https://terp.umd.edu/a-built-legacy>)
- [The Clarice • About](<https://theclarice.umd.edu/about>)
- [UMD Arboretum • ODK Fountain](<https://arboretum.umd.edu/omicron-delta-kappa-odk-fountain>)
- [UMD Campus Attractions](<https://cvs.umd.edu/campus-attractions>)
- [UMD Campus Facilities Plan](<https://facilities.umd.edu/sites/default/files/2025-05/Campus-Facilities-Plan-text_ACCESSIBLE.pdf>)
- [UMD campus walking map](<https://hesp.umd.edu/sites/hesp.umd.edu/files/Directions_for_the_HESP_Open_House_in_Marie_Mount_Hall.pdf#page=3>)
- [UMD College of Arts and Humanities facilities](<https://arhu.umd.edu/about/facilities>)
- [UMD Computer Science anniversary program](<https://www.cs.umd.edu/cs50/schedule>)
- [UMD Division of Administration • Thurgood Marshall Hall](<https://admin.umd.edu/current-projects/thurgood-marshall-hall>)
- [UMD DRUM • McKeldin design and expansion case study](<https://api.drum.lib.umd.edu/server/api/core/bitstreams/448d91a1-c9a5-45d9-9b4f-f29ef7cccf0e/content#page=104>)
- [UMD DRUM • McKeldin Library reprogramming front elevation](<https://api.drum.lib.umd.edu/server/api/core/bitstreams/e2305202-9859-414b-af27-d84a81b93ca5/content#page=10>)
- [UMD DRUM • Rossborough Inn architectural assessment](<https://api.drum.lib.umd.edu/server/api/core/bitstreams/8fdaa60e-f0ff-45fb-903b-b56063f2b7e0/content#page=64>)
- [UMD Engineering • Kim Building](<https://eng.umd.edu/facilities/kim-building>)
- [UMD Facilities Management Facilities Report](<https://facilities.umd.edu/fm-staff-connect/tools-resources/business-apps-systems/facilities-report>)
- [UMD History advising](<https://history.umd.edu/academics/undergraduate/advising>)
- [UMD Individualized Studies 2023 Yearbook • Administration Building elevation](<https://iap-new.umd.edu/documents/23_IAP_Yearbook_Fv3_digital.pdf#page=29>)
- [UMD Iribe Center project site](<https://iribe.umd.edu/>)
- [UMD Landmarks](<https://umd.edu/about/landmarks>)
- [UMD Libraries McKeldin floor plans](<https://www.lib.umd.edu/sites/default/files/2022-08/2022.08.25McKFloorPlanHandout.pdf>)
- [UMD Office of the University Registrar](<https://registrar.umd.edu/contact-us>)
- [UMD Provost • ESJ building maps](<https://provost.umd.edu/resources/esjmaps>)
- [UMD Provost • ESJ photos and statistics](<https://provost.umd.edu/resources/esjphotos>)
- [UMD RecWell • Eppley Recreation Center](<https://recwell.umd.edu/eppley-recreation-center-0>)
- [UMD Right Now • Iribe Center opening](<https://umdrightnow.umd.edu/news-releases/umd-celebrate-opening-brendan-iribe-center-computer-science-and-engineering>)
- [UMD Traditions & History](<https://umd.edu/about/history>)

### Wikimedia Commons photo credits

Credits reproduce the Commons image metadata. File and author names are retained as listed. For public-domain records where Commons supplies no separate license URL, the link points to the file licensing section. The inventory stores metadata and URLs only.

| File | Author | License | Attribution required |
|---|---|---|---|
| [File:2010 02 03 - 0866-0868 - College Park - Jeong H Kim Engineering Bldg (4342883632).jpg](<https://commons.wikimedia.org/wiki/File:2010_02_03_-_0866-0868_-_College_Park_-_Jeong_H_Kim_Engineering_Bldg_(4342883632).jpg>) | thisisbossi from Washington, DC, USA | [CC BY-SA 2.0](<https://creativecommons.org/licenses/by-sa/2.0>) | Yes |
| [File:A. James Clark Hall at street level.jpg](<https://commons.wikimedia.org/wiki/File:A._James_Clark_Hall_at_street_level.jpg>) | WrenFalcon | [CC BY 4.0](<https://creativecommons.org/licenses/by/4.0>) | Yes |
| [File:Blackhawk UMD.jpg](<https://commons.wikimedia.org/wiki/File:Blackhawk_UMD.jpg>) | Ravens freak0624 | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:Clarice Smith Performing Arts Center.jpg](<https://commons.wikimedia.org/wiki/File:Clarice_Smith_Performing_Arts_Center.jpg>) | Bpaulh (talk) | [Public domain](<https://commons.wikimedia.org/wiki/File:Clarice_Smith_Performing_Arts_Center.jpg#Licensing>) | No |
| [File:Cole Fieldhouse INSIDE.jpg](<https://commons.wikimedia.org/wiki/File:Cole_Fieldhouse_INSIDE.jpg>) | Greenstrat | [Public domain](<https://commons.wikimedia.org/wiki/File:Cole_Fieldhouse_INSIDE.jpg#Licensing>) | No |
| [File:Cole Fieldhouse OUTSIDE.jpg](<https://commons.wikimedia.org/wiki/File:Cole_Fieldhouse_OUTSIDE.jpg>) | Greenstrat | [Public domain](<https://commons.wikimedia.org/wiki/File:Cole_Fieldhouse_OUTSIDE.jpg#Licensing>) | No |
| [File:Comcast Center at UMCP, main entrance panorama, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:Comcast_Center_at_UMCP,_main_entrance_panorama,_August_21,_2006.jpg>) | User:Tomf688 | [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>) | Yes |
| [File:Comcast Center at UMCP, main entrance, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:Comcast_Center_at_UMCP,_main_entrance,_August_21,_2006.jpg>) | User:Tomf688 | [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>) | Yes |
| [File:Concert hall of the Clarice Smith Performing Arts Center before a concert by the NOI.jpg](<https://commons.wikimedia.org/wiki/File:Concert_hall_of_the_Clarice_Smith_Performing_Arts_Center_before_a_concert_by_the_NOI.jpg>) | Ser Amantio di Nicolao | [CC0](<https://creativecommons.org/publicdomain/zero/1.0/deed.en>) | No |
| [File:Eppley.jpg](<https://commons.wikimedia.org/wiki/File:Eppley.jpg>) | Bknyterp | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:Hornbake Library, main entrance, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:Hornbake_Library,_main_entrance,_August_21,_2006.jpg>) | User:Tomf688 | [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>) | Yes |
| [File:Iribe Center UMD College Park MD.jpg](<https://commons.wikimedia.org/wiki/File:Iribe_Center_UMD_College_Park_MD.jpg>) | Blacktupelo | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:Maryland Agricultural College Cadet Band (circa 1910).png](<https://commons.wikimedia.org/wiki/File:Maryland_Agricultural_College_Cadet_Band_(circa_1910).png>) | University of Maryland,, Mighty Sound of Maryland formerly Maryland Agricultural College Cadet Band and The Big Red and White Marching Band | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:McKeldin Library Jan 2019.jpg](<https://commons.wikimedia.org/wiki/File:McKeldin_Library_Jan_2019.jpg>) | Meihe Chen | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:McKeldin Library, front view, mid-afternoon light, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:McKeldin_Library,_front_view,_mid-afternoon_light,_August_21,_2006.jpg>) | User:Tomf688 | [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>) | Yes |
| [File:Mckeldin Mall.jpg](<https://commons.wikimedia.org/wiki/File:Mckeldin_Mall.jpg>) | Radhika Kshirsagar | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:Memorial Chapel at UMCP, front view off-center, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:Memorial_Chapel_at_UMCP,_front_view_off-center,_August_21,_2006.jpg>) | User:Tomf688 | [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>) | Yes |
| [File:Pano of Maryland Stadium.jpg](<https://commons.wikimedia.org/wiki/File:Pano_of_Maryland_Stadium.jpg>) | Bluesnote | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:Renovations at the entrance to the Clarice Smith Performing Arts Center 1.jpg](<https://commons.wikimedia.org/wiki/File:Renovations_at_the_entrance_to_the_Clarice_Smith_Performing_Arts_Center_1.jpg>) | Ser Amantio di Nicolao | [CC0](<https://creativecommons.org/publicdomain/zero/1.0/deed.en>) | No |
| [File:Rossborough Inn in College Park, MD.jpg](<https://commons.wikimedia.org/wiki/File:Rossborough_Inn_in_College_Park,_MD.jpg>) | Blacktupelo | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:Rossborough Inn, Maryland Agricultural College, circa 1901.jpg](<https://commons.wikimedia.org/wiki/File:Rossborough_Inn,_Maryland_Agricultural_College,_circa_1901.jpg>) | Unknown authorUnknown author | [Public domain](<https://commons.wikimedia.org/wiki/File:Rossborough_Inn,_Maryland_Agricultural_College,_circa_1901.jpg#Licensing>) | No |
| [File:Shoemaker building snow University Maryland College Park.jpg](<https://commons.wikimedia.org/wiki/File:Shoemaker_building_snow_University_Maryland_College_Park.jpg>) | Blacktupelo | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:Testudo Offerings.jpg](<https://commons.wikimedia.org/wiki/File:Testudo_Offerings.jpg>) | AviationFreak | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:The McKeldin Mall at the University of Maryland at night.jpg](<https://commons.wikimedia.org/wiki/File:The_McKeldin_Mall_at_the_University_of_Maryland_at_night.jpg>) | Moxfyre | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:Thurgood Marshall Hall, University of Maryland School of Public Policy.jpg](<https://commons.wikimedia.org/wiki/File:Thurgood_Marshall_Hall,_University_of_Maryland_School_of_Public_Policy.jpg>) | UMDCommsSpecialistSPP | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:TMH West Entrance.jpg](<https://commons.wikimedia.org/wiki/File:TMH_West_Entrance.jpg>) | UMDCommsSpecialistSPP | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:UMCP Administration building, seen from end of reflecting pool at morning, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:UMCP_Administration_building,_seen_from_end_of_reflecting_pool_at_morning,_August_21,_2006.jpg>) | User:Tomf688 | [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>) | Yes |
| [File:UMD Chapel Steeple.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Chapel_Steeple.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD Hornbake Library.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Hornbake_Library.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD Mckeldin Fountain.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Mckeldin_Fountain.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD McKeldin Jiminez.JPG](<https://commons.wikimedia.org/wiki/File:UMD_McKeldin_Jiminez.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD McKeldin Library.JPG](<https://commons.wikimedia.org/wiki/File:UMD_McKeldin_Library.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD Morrill Hall.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Morrill_Hall.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD Morrill.jpg](<https://commons.wikimedia.org/wiki/File:UMD_Morrill.jpg>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD Rossborough Inn.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Rossborough_Inn.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD Shoemaker.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Shoemaker.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD Stamp co-op, food court beams.jpg](<https://commons.wikimedia.org/wiki/File:UMD_Stamp_co-op,_food_court_beams.jpg>) | Moxfyre | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |
| [File:UMD Stamp.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Stamp.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD Testudo McKeldin.jpg](<https://commons.wikimedia.org/wiki/File:UMD_Testudo_McKeldin.jpg>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD Testudo Statue.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Testudo_Statue.JPG>) | Bgervais | [Public domain](<https://commons.wikimedia.org/wiki/File:UMD_Testudo_Statue.JPG#Licensing>) | No |
| [File:UMD Tydings North.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Tydings_North.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:UMD Tydings South.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Tydings_South.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Yes |
| [File:University of Maryland, McKeldin Library (5063343578).jpg](<https://commons.wikimedia.org/wiki/File:University_of_Maryland,_McKeldin_Library_(5063343578).jpg>) | carmichaellibrary | [CC BY 2.0](<https://creativecommons.org/licenses/by/2.0>) | Yes |
| [File:Westgate entrance, SECU Stadium.jpg](<https://commons.wikimedia.org/wiki/File:Westgate_entrance,_SECU_Stadium.jpg>) | Ser Amantio di Nicolao | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Yes |

## Slice 4: landmark integration (Claude)
- No new external data. The app reads `data/landmarks/landmarks.json` (sources and Commons licences are listed above) and shows each record's
  per-field source URLs and photo credits (title, author, licence link) in the inspect panel. Photos are credited, not displayed or downloaded.
- Landmark height overrides (7 records with a `heightM` sourced to the OSM `height` tag) set `heightSource` to `landmark:<source url>`.
- Testudo and the Mall fountain are stylised placeholders written for this project (no scans, no third-party models); positions come from the
  landmark record's OSM node lat/lon and the OSM fountain water outline (way 66574557). SECU Stadium bowl and Xfinity Center are stylised massing
  on OSM footprints; their rim/roof heights are modelling estimates and are labelled as such in the panel.
- No copied code. Facades come from the in-repo procedural kit (`src/kit`).
## Performance and LOD

Terrain render levels sample the existing USGS 3DEP-derived heightfield (public domain).
Overlay tiles use the same OpenStreetMap geometry (ODbL 1.0, © OpenStreetMap contributors).
Tree render levels are procedural and reuse existing OSM placements and synthetic scatter.

## Landmark rendering and daylight

Facade LODs, instance geometry, and the sky shader are procedural project code.
Facade placements and architectural estimates reuse the landmark records and OSM footprints
credited above. The southwest sun angle and sky palette are art direction for a plausible
College Park afternoon. They represent no observation, timestamp, or surveyed conditions.
Night lighting is also art direction, not a photometric night model: after the Sun is well
below the horizon, a cool hemisphere fill and a high directional fill stay bright enough
that buildings, ground, paths, NPCs and the player remain clearly visible (target about
35–55% of noon framebuffer luminance, and not below about 25%), while the sky stays a
darker navy with stars and a Moon, lamps and windows still glow, and fog uses the lifted
night horizon so distance does not crush to black. No external assets or datasets were added.

## Street furniture and campus detail (slice 6)

OpenStreetMap via Overpass (ODbL 1.0, © OpenStreetMap contributors), same mirrors/caching as the rest of the pipeline, queries `detailNodes` and `detailWays` in `pipeline/fetch.mjs`:
`highway=street_lamp|crossing` nodes, `amenity=bench|waste_basket|bicycle_parking|fountain` nodes/ways, `tourism=artwork`, `man_made=flagpole`, `leisure=picnic_table`, `barrier=bollard|gate` nodes,
`barrier=fence|wall|hedge|retaining_wall` lines, `entrance=*` nodes (kept only when within 1.2 m of a building outline), `footway=crossing` ways. Pitch/track sport tags and parking `parking`/`surface`/`capacity` tags are read from the already-fetched `leisure` and `parking` queries.
Fetched 2026-12-01 (see `data/world/meta.json` `osmFetched`). Furniture models, door panels, zebra stripes, sport-line layouts, stall striping and the Mall lamp scatter are procedural project code; no external assets.
Provenance tags: `osm` (mapped feature), `inferred:layout` (sport lines / stall stripes generated from an OSM outline and tags, not surveyed), `inferred:scatter` (synthetic lamps along McKeldin Mall paths, not surveyed).
Default barrier heights (fence 1.5 m, wall 0.9 m, retaining wall 1.0 m, hedge 1.1 m) are inferred unless the OSM `height` tag exists.

Path / walkway colour (updated 2026-12-02): footways, pedestrian ways, paths, steps, cycleways, tracks and bridleways default to gray concrete (`ROAD_STYLE` in `src/ground.ts`, material kind `concrete`). Terracotta brick pavers are not applied from OSM tags or from proximity to McKeldin Mall.

- Cause of the previous look: `src/ground.ts` painted a path terracotta brick if OSM `surface` was `paving_stones|paving_stone|bricks|brick|sett|pavers|cobblestone`, *or* if a path point lay inside or within 14 m of the McKeldin Mall lawn polygon (OSM way [27643847](https://www.openstreetmap.org/way/27643847)). In the committed `world.json.gz` snapshot this marked 134 path segments brick: 68 around the Mall with no brick-like tag (39 untagged, 28 tagged `surface=concrete`, 1 `paved`) and 66 tagged `surface=paving_stones` (8 of those near the Mall, 58 elsewhere). No path in the snapshot is tagged `surface=brick` or `bricks`.
- Ground truth: the project owner reported on 2026-12-02, from an aerial view of McKeldin Mall, that the Mall walkways are gray concrete like other campus paths, not brick. Owner ground truth overrides OSM here.
- Assumption (labelled): most UMD campus walkways, including McKeldin Mall, are gray concrete. OSM `surface=paving_stones` does not record colour and is often used for gray concrete pavers as well as brick; it is not treated as a reliable source for terracotta brick. Brick pavers are reserved for an explicit allow-list of OSM way IDs (`BRICK_PATH_IDS` in `src/ground.ts`), which is empty until a reliable source (owner confirmation or a cited photo/survey) identifies a brick walkway.
- Sources consulted: OSM way [27643847](https://www.openstreetmap.org/way/27643847) (Mall lawn outline only); path `highway`/`surface` tags in the committed OSM extract (`data/world/world.json.gz`, fetched 2026-12-01, ODbL 1.0, © OpenStreetMap contributors); project-owner report, 2026-12-02. Wikimedia Commons Mall photographs listed earlier in this file were not used as a dimensional or material survey for this change.

## Slice 3b landmark detail

- The landmark inventory supplies the building facts and Commons photo credits. The Commons file descriptions identify subjects and views. The slice uses file-page text and metadata only, with no photo downloads or runtime image assets.
- Stamp’s brick and four-column portico are documented in the [UMD conference program](https://ceee.umd.edu/sites/default/files/GL2024_Program_Updated2024Aug8.pdf#page=45). The Georgian Revival label describes the model’s interpretation. The Clarice describes its [Grand Pavilion entrance](https://theclarice.umd.edu/visit-us/venues). The inventory links these references beside the existing campus sources.
- Iribe cladding follows the mapped building parts. The stadium field and Mall fountain trace the [Capital One Field outline](https://www.openstreetmap.org/way/143300298) and the [ODK Fountain water outline](https://www.openstreetmap.org/way/66574557). The [UMD Arboretum fountain record](https://arboretum.umd.edu/omicron-delta-kappa-odk-fountain) documents the five tiers.
- Facade layouts, roofs, stadium structures and field markings, steeple stage proportions, statue and plinth, and fountain rim and spillways are procedurally modelled estimates. Model notes appear in the inspect panel alongside the input footprint and height provenance.

## Slice 7: crossing nodes and navigation
- `highway=crossing` nodes (503 inside the modelled rectangle, 503 returned by Overpass) fetched 2026-12-01 with `[out:json][timeout:60]; (node["highway"="crossing"](38.9795,-76.9575,38.9985,-76.9245);); out;` via `pipeline/patch-crossing-nodes.mjs` (same query family as `detailNodes`; same ODbL licence and attribution). Stored in `world.json.gz` as `detail.crossingNodes` with `crossing` / `markings` tags. Stripe direction and length come from the nearest road centreline and width in the same dataset: inferred, not surveyed.
- The Places teleport list (`src/nav/spots.ts`, `src/nav/places.ts`) is derived from every named building footprint in `data/world/world.json.gz`, display names and facts from `data/buildings/facts.json`, and the 32 records in `data/landmarks/landmarks.json` (the Mall, Testudo statues, the fountain and Chapel Field stay in the list even though they are not buildings). Common abbreviations (IRB, ESJ, the Stamp, McKeldin, and others) are curated search aliases, not official names. Standing points prefer a mapped OSM entrance just outside the wall, then the nearest walkable point beside a path or road; they are a computed convenience, not a surveyed position.
## Slice 3c campus facade classification

The classifier uses the committed OpenStreetMap building snapshot credited above.
Its core-campus polygon is an approximation in local metres drawn from that map.
The generic styles use OSM use, names, facade materials and colours, roof shape,
and footprint and height cues. The loader does not currently carry construction dates
in the committed snapshot. The classifier accepts a `start_date` tag when present.
Heuristic style labels describe procedural models. Landmark style claims retain
the inventory's field-level source links. No datasets or assets were added.

## Photo-matched models (detail pass, 2026-12-01)

Façade parameters (bay counts, floors, portico/column order, roof shape, dormers, chimneys, cupolas, colours) of the buildings below were read from the openly licensed Wikimedia Commons photos listed with each. **No photo is stored in this repository or shipped with the app**; only titles, URLs, authors and licences are recorded (also in `data/landmarks/photo-match.json`, which drives the in-app inspect panel). Provenance tag in the app: `photo-matched`. Dimensions taken from photos are estimates (no scale references); items that could not be seen are listed as *still estimated* in the data file and in the panel. Photos were found through the Commons API (`list=search`, `prop=imageinfo&iiprop=extmetadata`); author and licence strings are copied from `extmetadata`.

Buildings with no usable open photo (Marie Mount, Francis Scott Key, Anne Arundel, Symons, Skinner, Holzapfel, Taliaferro, Van Munching, LeFrak, Edward St. John, Mitchell) keep the generic procedural model and are *not* tagged photo-matched. `File:Francis Scott Key Hall.jpg` shows the George Washington University building and was rejected; `File:Mitchell building.jpg` is GPL and was not used.

### mckeldin-library (`mckeldin-library`, kit, confidence medium)

- Seen: 6 colossal Corinthian columns with pediment and oculus; raised limestone base with 3 arched openings under the portico; 3 brick floors under a heavy white cornice; low hipped grey roof; no cupola visible
- Still estimated: bay count of the wings (11 total; ends hidden by trees); all dimensions

- [File:McKeldin Library, front view, mid-afternoon light, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:McKeldin_Library,_front_view,_mid-afternoon_light,_August_21,_2006.jpg>) — User:Tomf688 — [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>)
- [File:UMD McKeldin Library.JPG](<https://commons.wikimedia.org/wiki/File:UMD_McKeldin_Library.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)
- [File:McKeldin Library Jan 2019.jpg](<https://commons.wikimedia.org/wiki/File:McKeldin_Library_Jan_2019.jpg>) — Meihe Chen — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)

### main-administration (`main-administration`, kit, confidence medium)

- Seen: central pedimented portico of 4 tall round columns spanning 3 bays; globe oculus in the pediment; two pedimented end pavilions; stone base with broad central stair; red-orange brick, cream trim
- Still estimated: column order (corinthian-like, unconfirmed); roof shape (hidden: low hip assumed); wing bay count; all dimensions

- [File:UMCP Administration building, seen from end of reflecting pool at morning, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:UMCP_Administration_building,_seen_from_end_of_reflecting_pool_at_morning,_August_21,_2006.jpg>) — User:Tomf688 — [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>)
- [File:McKeldin Mall sunset University Maryland College Park.jpg](<https://commons.wikimedia.org/wiki/File:McKeldin_Mall_sunset_University_Maryland_College_Park.jpg>) — Blacktupelo — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)

### memorial-chapel (`memorial-chapel`, kit, confidence high)

- Seen: 4 plain white columns, pediment with oculus; very wide brick stair; white clock steeple on a brick tower base with louvred belfry and slate octagonal spire; red-orange brick
- Still estimated: nave roof (gable behind the pediment); column order; steeple proportions and all dimensions

- [File:Memorial Chapel at UMCP, front view off-center, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:Memorial_Chapel_at_UMCP,_front_view_off-center,_August_21,_2006.jpg>) — User:Tomf688 — [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>)
- [File:Memorial Chapel - University of Maryland (52853210926).jpg](<https://commons.wikimedia.org/wiki/File:Memorial_Chapel_-_University_of_Maryland_(52853210926).jpg>) — Andrew Parlette from Elkridge,MD, US — [CC BY 2.0](<https://creativecommons.org/licenses/by/2.0>)
- [File:UMD Chapel Steeple.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Chapel_Steeple.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)

### rossborough-inn (`rossborough-inn`, kit, confidence high)

- Seen: 5 bays, 2 floors; side-gabled slate roof with 2-3 small dormers; large chimney at each gable end; black shutters, fanlight door under a brick arch; low brick wings both sides
- Still estimated: side wings are not modelled as separate volumes; all dimensions

- [File:UMD Rossborough Inn.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Rossborough_Inn.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)
- [File:Rossborough Inn in College Park, MD.jpg](<https://commons.wikimedia.org/wiki/File:Rossborough_Inn_in_College_Park,_MD.jpg>) — Blacktupelo — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)

### tydings-hall (`tydings-hall`, kit, confidence medium)

- Seen: 4 brick floors on a grey stone base; 4 giant white columns under a flat entablature; low hipped grey roof; wings angle forward
- Still estimated: 13 bays; column order; forward-angled wings are not modelled; all dimensions

- [File:UMD Tydings North.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Tydings_North.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)
- [File:UMD Tydings South.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Tydings_South.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)

### shoemaker-building (`shoemaker-building`, kit, confidence high)

- Seen: buff-stone temple front, 6 Ionic columns, pediment with medallion; red-brick flanking wings, flat roofs; 2 floors with tall upper windows; stepped stair
- Still estimated: fluting not modelled; stone centre pavilion is the whole front wing here; all dimensions

- [File:UMD Shoemaker.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Shoemaker.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)
- [File:Shoemaker building snow University Maryland College Park.jpg](<https://commons.wikimedia.org/wiki/File:Shoemaker_building_snow_University_Maryland_College_Park.jpg>) — Blacktupelo — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)

### jimenez-hall (`jimenez-hall`, kit, confidence low)

- Seen: red brick, hipped slate-grey roof with ~5 dormers; pedimented central pavilion; arcaded stone base
- Still estimated: bay count; portico column count (distant photo); facing toward the Mall; all dimensions

- [File:UMD McKeldin Jiminez.JPG](<https://commons.wikimedia.org/wiki/File:UMD_McKeldin_Jiminez.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)

### morrill-hall (`morrill-hall`, kit, confidence medium)

- Seen: Second Empire mansard roof in grey slate with dormers; central tower pavilion one stage taller; round-arched brick entrance with steps; 3 brick floors, tall 2-over-2 windows
- Still estimated: tower cap is approximated by a square cupola; bay count; all dimensions

- [File:UMD Morrill.jpg](<https://commons.wikimedia.org/wiki/File:UMD_Morrill.jpg>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)
- [File:UMD Morrill Hall.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Morrill_Hall.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)
- [File:Morrill Hall in the Winter.jpg](<https://commons.wikimedia.org/wiki/File:Morrill_Hall_in_the_Winter.jpg>) — Bluesnote — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)

### H.J. Patterson Hall (`hj-patterson-hall`, kit, confidence medium)

- Seen: hipped dark slate roof with ~5 arched dormers; white octagonal cupola with domed cap; flat-entablature portico; large brick chimneys
- Still estimated: bay count (oblique photo); portico column count and order; all dimensions

- [File:HJ Patterson building at UMCP, main entrance, morning, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:HJ_Patterson_building_at_UMCP,_main_entrance,_morning,_August_21,_2006.jpg>) — User:Tom — [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>)

### Talbot Hall (`talbot-hall`, kit, confidence high)

- Seen: full-width flat-roofed portico of 6 Ionic columns; steep hipped slate roof with 5 pedimented dormers and 2 chimneys; white octagonal cupola
- Still estimated: side wings (1.5-storey gabled houses) are not modelled; all dimensions

- [File:UMD Talbot.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Talbot.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)

### Washington Hall (`washington-hall`, kit, confidence medium)

- Seen: grey hipped slate roof with 3+ dormers and tall chimneys; small flat portico of 4 slender columns
- Still estimated: bay count; floor count; all dimensions

- [File:University of Maryland, College Park. (5062733121).jpg](<https://commons.wikimedia.org/wiki/File:University_of_Maryland,_College_Park._(5062733121).jpg>) — carmichaellibrary — [CC BY 2.0](<https://creativecommons.org/licenses/by/2.0>)

### President Residence (`president-residence`, kit, confidence high)

- Seen: 5-bay 2-storey Georgian house; black shutters, small pedimented portico of 4 columns; hipped slate roof, 2 tall end chimneys
- Still estimated: all dimensions

- [File:Presidential Mansion at UMCP, front, SE corner.JPG](<https://commons.wikimedia.org/wiki/File:Presidential_Mansion_at_UMCP,_front,_SE_corner.JPG>) — Tom — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)

### Samuel Riggs IV Alumni Center (`riggs-alumni-center`, kit, confidence medium)

- Seen: pale buff brick, ~8 bays, 3 floors; hipped dark metal roof with 5 pedimented dormers; dentil cornice
- Still estimated: floor count (3-4); main entrance not visible; all dimensions

- [File:UMD Riggs Alumni fountain.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Riggs_Alumni_fountain.JPG>) — Bgervais — [CC BY 3.0 us](<https://creativecommons.org/licenses/by/3.0/us/deed.en>)

### stamp-student-union (`stamp-student-union`, kit, confidence medium)

- Seen: 3-storey red-orange brick with white trim and slate roof; 4 round columns two storeys high under a flat entablature (no pediment); 2 gabled dormers on the visible face; 6-8 step stair
- Still estimated: wing lengths follow the OSM footprint; all dimensions

- [File:UMD Stamp.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Stamp.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)

### hornbake-library (`hornbake-library`, shader, confidence high)

- Seen: 4-storey red-orange brick with limestone trim and floor string courses; monumental 6-column portico with entablature and balustrade; flat roof with stone cornice; regular punched 6/6 windows
- Still estimated: which face is the front (assumed to face the Mall); portico dimensions; all dimensions

- [File:UMD Hornbake Library.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Hornbake_Library.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)
- [File:Hornbake Library, main entrance, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:Hornbake_Library,_main_entrance,_August_21,_2006.jpg>) — User:Tomf688 — [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>)

### brendan-iribe-center (`brendan-iribe-center`, shader, confidence medium)

- Seen: tall glass curtain-wall slab (~8 floors); continuous projecting rust/copper spandrel bands at each floor; flat roof with a pale metal mechanical screen
- Still estimated: floor height 4.3 m; footprint split into OSM building parts is used as mapped; end-wall fins not modelled; all dimensions

- [File:Iribe Center UMD College Park MD.jpg](<https://commons.wikimedia.org/wiki/File:Iribe_Center_UMD_College_Park_MD.jpg>) — Blacktupelo — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)

### a-james-clark-hall (`a-james-clark-hall`, shader, confidence medium)

- Seen: 6-storey block, glass curtain wall with horizontal copper-brown louver screens; brick spine at one end
- Still estimated: louvers drawn as copper bands; brick end wing not modelled separately; all dimensions

- [File:A. James Clark Hall at street level.jpg](<https://commons.wikimedia.org/wiki/File:A._James_Clark_Hall_at_street_level.jpg>) — WrenFalcon — [CC BY 4.0](<https://creativecommons.org/licenses/by/4.0>)

### thurgood-marshall-hall (`thurgood-marshall-hall`, shader, confidence medium)

- Seen: 3-storey white-framed volume with dark-green tinted glass curtain wall; pilotis ground floor, roof pergola
- Still estimated: old Georgian hall at one end is not separately modelled; pergola not modelled; all dimensions

- [File:Thurgood Marshall Hall, University of Maryland School of Public Policy.jpg](<https://commons.wikimedia.org/wiki/File:Thurgood_Marshall_Hall,_University_of_Maryland_School_of_Public_Policy.jpg>) — UMDCommsSpecialistSPP — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)
- [File:TMH West Entrance.jpg](<https://commons.wikimedia.org/wiki/File:TMH_West_Entrance.jpg>) — UMDCommsSpecialistSPP — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)

### eppley-recreation-center (`eppley-recreation-center`, shader, confidence medium)

- Seen: dark-blue mirrored glass curtain wall in a grid of ~14 bays x 3 rows; brick piers, flat roof
- Still estimated: natatorium wing windows not modelled; all dimensions

- [File:Eppley.jpg](<https://commons.wikimedia.org/wiki/File:Eppley.jpg>) — Bknyterp — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)
- [File:ERC Natatorium.jpg](<https://commons.wikimedia.org/wiki/File:ERC_Natatorium.jpg>) — Bknyterp — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)

### jeong-h-kim-engineering-building (`jeong-h-kim-engineering-building`, shader, confidence medium)

- Seen: red brick wings with white precast trim and large glazed bays; white drum atrium at the centre
- Still estimated: drum atrium not modelled; all dimensions

- [File:2010 02 03 - 0866-0868 - College Park - Jeong H Kim Engineering Bldg (4342883632).jpg](<https://commons.wikimedia.org/wiki/File:2010_02_03_-_0866-0868_-_College_Park_-_Jeong_H_Kim_Engineering_Bldg_(4342883632).jpg>) — thisisbossi from Washington, DC, USA — [CC BY-SA 2.0](<https://creativecommons.org/licenses/by-sa/2.0>)

### clarice-smith-performing-arts-center (`clarice-smith-performing-arts-center`, shader, confidence low)

- Seen: red-brown brick with cream brick bands; mostly windowless stepped volumes, flat parapets
- Still estimated: volume heights follow the OSM footprint and inferred height; all dimensions

- [File:Clarice Smith Performing Arts Center.jpg](<https://commons.wikimedia.org/wiki/File:Clarice_Smith_Performing_Arts_Center.jpg>) — Bpaulh (talk) — [Public domain](<>)
- [File:Renovations at the entrance to the Clarice Smith Performing Arts Center 1.jpg](<https://commons.wikimedia.org/wiki/File:Renovations_at_the_entrance_to_the_Clarice_Smith_Performing_Arts_Center_1.jpg>) — Ser Amantio di Nicolao — [CC0](<http://creativecommons.org/publicdomain/zero/1.0/deed.en>)

### xfinity-center (`xfinity-center`, bespoke, confidence medium)

- Seen: red-brown brick body with cream/buff precast piers and dark tall glass slots; curved grey louvered metal roof over the arena hall; 4 round cream columns forming a deep canopied entrance; broad white concrete stair up the hillside
- Still estimated: roof span, rise and eave height; column and stair dimensions; which side is the front (assumed to face the nearest road toward the Mall); drum stair tower seen in one photo is not modelled

- [File:Comcast Center OUTSIDE.jpg](<https://commons.wikimedia.org/wiki/File:Comcast_Center_OUTSIDE.jpg>) — Greenstrat at English Wikipedia — [Public domain](<>)
- [File:Comcast Center at UMCP, main entrance, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:Comcast_Center_at_UMCP,_main_entrance,_August_21,_2006.jpg>) — User:Tomf688 — [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>)

### secu-stadium (`secu-stadium`, bespoke, confidence medium)

- Seen: open-ended bowl of red seats on two decks; black corrugated-metal west end wall with a large red M; home-side brick tower with white precast bays and suites; four corner light towers
- Still estimated: bowl size and deck heights; M logo size and position; tower length and height; light tower positions (not drawn)

- [File:Westgate entrance, SECU Stadium.jpg](<https://commons.wikimedia.org/wiki/File:Westgate_entrance,_SECU_Stadium.jpg>) — Ser Amantio di Nicolao — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)
- [File:Pano of Maryland Stadium.jpg](<https://commons.wikimedia.org/wiki/File:Pano_of_Maryland_Stadium.jpg>) — Bluesnote — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)
- [File:Byrd Stadium outside.jpg](<https://commons.wikimedia.org/wiki/File:Byrd_Stadium_outside.jpg>) — Greenstrat at English Wikipedia — [Public domain](<>)
- [File:UMD Byrd luxury.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Byrd_luxury.JPG>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)
- [File:Tyser Tower.JPG](<https://commons.wikimedia.org/wiki/File:Tyser_Tower.JPG>) — NT1952 — [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>)

### testudo-mckeldin (`testudo-mckeldin`, prop, confidence medium)

- Seen: low domed bronze shell with concentric-ring scutes (5 vertebral, 4 costal pairs, marginals); raised forward-thrust head with blunt snout; splayed scaled forelegs with claws; stepped sandstone-coloured plinth at McKeldin; polished dark granite block with a circular inset M at other sites
- Still estimated: all dimensions (no scale reference in photos); tail (not visible); plinth proportions

- [File:UMD Testudo Statue.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Testudo_Statue.JPG>) — Bgervais — [Public domain](<>)
- [File:Testudo 2.jpg](<https://commons.wikimedia.org/wiki/File:Testudo_2.jpg>) — Mark Zimmermann — [CC BY 2.0](<https://creativecommons.org/licenses/by/2.0>)
- [File:UMD Testudo McKeldin.jpg](<https://commons.wikimedia.org/wiki/File:UMD_Testudo_McKeldin.jpg>) — Bgervais — [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>)


## Procedural materials and hedges (detail pass)
All surface textures (running-bond brick with mortar, ashlar/precast, slate/shingle, membrane roof, turf, brick pavers, concrete walk, asphalt) are generated at start-up by `src/materials/textures.ts` (value noise + analytic patterns). The only external texture files are the CC0 ambientCG maps listed below (building brick, roof, stone and asphalt aggregate); no external model files are used. Other bump normals are derived in the fragment shader from the height channel. Foundation hedges, rooftop equipment, chimneys on inferred pitched roofs, inferred roof shapes, tree species placement and parapets are procedural estimates (provenance `procedural`), not OSM data.

## Doors, trees, terrain fix and building sanity pass (2026-12-01)
- **OSM refetch (Overpass).** The pipeline cache was empty in this worktree, so every query was re-run on 2026-12-01 (30 s timeouts, retries, mirror fallback; `overpass-api.de` and `overpass.kumi.systems` timed out or reset, the answers came from the `maps.mail.ru` mirror). Same bbox as before. Tree-related results inside the bbox: **23** `natural=tree` nodes, **0** `natural=tree_row` ways; areas: 48 `natural=wood`/`landuse=forest`, 1 `natural=scrub`, 11 `leisure=park`, 15 `leisure=garden` (park class), 149 `landuse=grass`, 1 golf course. OSM data © OpenStreetMap contributors, ODbL.
- **UMD tree inventories.** The UMD Arboretum and Botanical Garden publishes an online inventory ("Arboretum Explorer", arboretum.umd.edu). No open data licence or bulk download was found for it (and no ArcGIS open-data layer or OpenTreeMap instance for College Park), so **it is not used**. Re-check before using any tree inventory. Consequence: apart from the 23 mapped OSM trees, every tree in the model is placed by this project's generator and is **not surveyed**. The inspect panel labels each tree `osm`, `inferred:tree-row` (none exist in OSM here) or `inferred:procedural`.
- **USGS 3DEP request fix.** The `exportImage` tiles were requested as 128x128 px for a bbox with a 1.28 aspect ratio; the service silently resized the extent to the image aspect ratio, so every tile was registered wrongly (mean 7 m steps at tile borders, 3-7 m wrong at LeFrak, Stamp, the Chapel, Hornbake). Requests are now 128x100 px (same aspect as the bbox). Check against the USGS Elevation Point Query Service (epqs.nationalmap.gov, metres) at 6 campus points: new data within 0.1-0.8 m everywhere, old data 3-7 m off at four of them (table in PROGRESS.md). Public-domain USGS data.
- **Building sanity pass** (`pipeline/build.mjs`, `sanitiseBuildings`): five duplicate outlines are hidden (same footprint as another way/relation) and two implausible heights (OSM `height` 69.51 m and 58.76 m on unnamed M-NCPPC-sourced relations at 3711 and 3621 Campus Drive) are replaced by the footprint default; the full list with ids and reasons is in `data/world/meta.json` (`buildingChanges`) and PROGRESS.md. The Union Lane Parking Garage near Stamp is real: OSM way 23502756 `amenity=parking`, `parking=multi-storey`, name "Union Lane Parking Garage (ULG)", 4071 Fieldhouse Drive. The tall block west of Stamp is OSM way 23502754 (`name=Jones-Hill House`, `old_name=Cole Student Activities Building`, `height=41.29`, wikidata Q5142641 = Cole Field House).

## Building quality pass, Workstream A (2026-12-01)
- **CC0 textures** (ambientCG, licence CC0 1.0, https://docs.ambientcg.com/license/): `Bricks101` (https://ambientcg.com/view?id=Bricks101), `RoofingTiles003` (https://ambientcg.com/view?id=RoofingTiles003) and `Concrete034` (https://ambientcg.com/view?id=Concrete034), 1K JPG packs. `scripts/building-textures.py` resized them and converted them to WebP in `public/textures/buildings/` (brick, slate, stone, each with a packed displacement/AO/roughness map). They are recoloured per building in the shader, and the colours are estimates.
- **Commons photos added to the photo-matched records** (`data/landmarks/photo-match.json`):
  - Stamp portico with balustrade, dormers: [File:UMD Stamp.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Stamp.JPG>), Bgervais, [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>).
  - Iribe copper floor bands on the tall wing: [File:Iribe Center UMD College Park MD.jpg](<https://commons.wikimedia.org/wiki/File:Iribe_Center_UMD_College_Park_MD.jpg>), Blacktupelo, [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>).
  - Xfinity rebuild, already listed (`File:Comcast Center OUTSIDE.jpg`, Greenstrat, public domain): brick body, precast pylons with glass slots, stepped louvered roof volumes, column canopy and stair.
  - Memorial Chapel, from the photos already listed (front view, steeple): round-headed nave windows, steeple on a brick tower with a slate spire, portico on the east nave end.
- **What is estimated:** every dimension, the column orders and profiles, entablature and pediment proportions, window sizes, band depths and roof pitches. These are procedural, read by eye from the photos, not surveyed. The inspect panel keeps labelling these models photo-matched with "Still estimated" items.


## Generic building textures and architectural estimates (2026-12-01)

- ambientCG [Bricks 101](https://ambientcg.com/view?id=Bricks101), [Roofing Tiles 003](https://ambientcg.com/view?id=RoofingTiles003), and [Concrete 034](https://ambientcg.com/view?id=Concrete034) are distributed under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The committed WebP derivatives use brick colour with a displacement-derived mortar mask, packed brick OpenGL normal XY and roughness, slate colour, and concrete colour used for precast and stone-coloured trim. Conversion uses the 1K JPG sets and `scripts/building-textures.py`. The running-bond tile repeats every 1.6 m, or about 67 mm per brick course.
- Generic style assignments, generated windows, plinths, mouldings, entrance surrounds and steps, pavilions, inferred roof wings, dormers, chimneys, parapets, and rooftop equipment are procedural estimates. OSM footprints, tagged heights and roof hints retain their existing sources. Mapped entrance nodes guide placement, with doors fitted to the generated bay grid. Inferred doors use street or path proximity. Neither the material scans nor generated details document the finish or dimensions of individual campus buildings.

## Rendering quality pass (2026-12-01)

- Road aggregate: [Asphalt 001, ambientCG](https://ambientcg.com/view?id=Asphalt001), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The [1K JPG archive](https://ambientcg.com/get?file=Asphalt001_1K-JPG.zip) supplied the colour map, converted to a 512 × 512 monochrome tone mask at `public/textures/ground/asphalt-aggregate.webp`.
- Lawn grain (superseded 2026-12-03): the ambientCG Grass 001 mask (`lawn-grain.webp`) was removed. Lawns now use a procedural tileable texture (`grassTexture()` in `src/materials/textures.ts`, no external asset): blade grain and clover/dry flecks near the camera, plus two unrelated broad patch scales that tint lush vs sun-dried turf. The colours are an artistic estimate, not a survey of campus turf.

## College Park campus crop (2026-12-01 ET)

- The ODbL boundary is OSM relation 14718558, tagged `amenity=university` and `type=multipolygon`. The Overpass query requested `out geom` for the relation and searched the previous source box for `amenity=university` with a name matching “University of Maryland.” The search returned the same relation. The configured mail.ru mirror supplied the response on 2026-12-02 at 00:14:54 UTC. It is cached locally in `pipeline/cache/osm/campus-boundary.json`. [OSM relation 14718558](https://www.openstreetmap.org/relation/14718558)
- The selected outer rings are way `488114799` (McKeldin Mall and the main campus), ways `1105865364` and `1105865387` (Fraternity Row, Ritchie Coliseum and Leonardtown across Baltimore Avenue), and way `1105865396` (the nearby Graham Cracker houses). The inner ways `1105865373` and `911584147` preserve the LDS Institute inholding for building selection. Inner way `23958000` is the footprint of UMD’s Biology-Psychology Building, so its land stays in the crop. [UMD Facilities building 144](https://facilities.umd.edu/node/371)
- The remaining 43 outer member ways are listed in `data/world/meta.json` under `omittedOuterWays`. Those parcels include the golf course (`1105865374`), the distant southern parcels (`200154211` and `1105865363` among them), and other detached land holdings such as the eastern MFRI and research parcels. The model uses the main campus and the neighboring student housing and recreation parcels.
- Greek houses in the retained parcels are commonly tagged `building=yes` with the chapter in `name`, `addr:street` and `place_number` where available. UMD confirms ownership of the Fraternity Row and Graham Cracker chapter houses and distinguishes them from the private houses in Old Town. The geometry comes from OSM. [UMD chapter housing policy](https://fsl.umd.edu/housing/resources-policies) · [UMD chapter housing directory](https://fsl.umd.edu/housing)
- The 40 m polygon margin retains context for pavement, vegetation, streams, rail and mapped detail. A stricter majority-on-campus test filters buildings and parking. Local residential roads have to touch the campus itself. Vector data reuse the documented OSM source and add an Overpass strip north of the previous rectangle; query dates and bounds are in `meta.json`. The cropped 5 m heightfield reuses the corrected 128×100 public-domain USGS tiles.

## Photo recreation batch 1 · 2026-12-01 ET

The [photo batch manifest](data/buildings/refs/photo-batch1.json) records each mapped object, its reference views, exterior features and comparison pose. Commons credits were checked against API imageinfo / extmetadata. Official UMD photos without a published open licence were used as visual references with attribution to the publisher where the photographer is uncredited. The repainting and geometry are procedural. Reference thumbnails and comparisons are local review files outside this repository.

| Photo | Author or credited publisher | Licence | Used for |
| --- | --- | --- | --- |
| [Jones-Hill House exterior (June 9, 2026)](<https://umterps.com/facilities/jones-hill-house/1072>) | Mackenzie Miles / Maryland Terrapins | Copyright, visual reference only | Jones-Hill House |
| [File:Comcast Center OUTSIDE.jpg](<https://commons.wikimedia.org/wiki/File:Comcast_Center_OUTSIDE.jpg>) | Greenstrat at English Wikipedia | [Public domain](<https://commons.wikimedia.org/wiki/File:Comcast_Center_OUTSIDE.jpg#Licensing>) | XFINITY Center |
| [File:Comcast Center at UMCP, main entrance, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:Comcast_Center_at_UMCP,_main_entrance,_August_21,_2006.jpg>) | User:Tomf688 | [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>) | XFINITY Center |
| [Van Munching Hall exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-039>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Van Munching Hall |
| [File:Clarice Smith Performing Arts Center.jpg](<https://commons.wikimedia.org/wiki/File:Clarice_Smith_Performing_Arts_Center.jpg>) | Bpaulh ( talk ) | [Public domain](<https://commons.wikimedia.org/wiki/File:Clarice_Smith_Performing_Arts_Center.jpg#Licensing>) | Clarice Smith Performing Arts Center |
| [File:Renovations at the entrance to the Clarice Smith Performing Arts Center 1.jpg](<https://commons.wikimedia.org/wiki/File:Renovations_at_the_entrance_to_the_Clarice_Smith_Performing_Arts_Center_1.jpg>) | Ser Amantio di Nicolao | [CC0](<https://creativecommons.org/publicdomain/zero/1.0/deed.en>) | Clarice Smith Performing Arts Center |
| [File:UMD McKeldin Library.JPG](<https://commons.wikimedia.org/wiki/File:UMD_McKeldin_Library.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Theodore R. McKeldin Library |
| [File:McKeldin Library, front view, mid-afternoon light, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:McKeldin_Library,_front_view,_mid-afternoon_light,_August_21,_2006.jpg>) | User:Tomf688 | [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>) | Theodore R. McKeldin Library |
| [File:McKeldin Library Jan 2019.jpg](<https://commons.wikimedia.org/wiki/File:McKeldin_Library_Jan_2019.jpg>) | Meihe Chen | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Theodore R. McKeldin Library |
| [Stamp Student Union exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-163>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Adele H. Stamp Student Union |
| [File:UMD Stamp.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Stamp.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Adele H. Stamp Student Union |
| [File:Eppley.jpg](<https://commons.wikimedia.org/wiki/File:Eppley.jpg>) | Bknyterp | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Eppley Recreation Center |
| [File:ERC Natatorium.jpg](<https://commons.wikimedia.org/wiki/File:ERC_Natatorium.jpg>) | Bknyterp | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Eppley Recreation Center |
| [File:2010 02 03 - 0866-0868 - College Park - Jeong H Kim Engineering Bldg (4342883632).jpg](<https://commons.wikimedia.org/wiki/File:2010_02_03_-_0866-0868_-_College_Park_-_Jeong_H_Kim_Engineering_Bldg_(4342883632).jpg>) | thisisbossi from Washington, DC, USA | [CC BY-SA 2.0](<https://creativecommons.org/licenses/by-sa/2.0>) | Jeong H Kim Engineering Building |
| [Edward St. John Learning And Teaching Center exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-226>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Edward St. John Learning and Teaching Center |
| [File:UMD Hornbake Library.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Hornbake_Library.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Hornbake Library |
| [File:Hornbake Library, main entrance, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:Hornbake_Library,_main_entrance,_August_21,_2006.jpg>) | User:Tomf688 | [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>) | Hornbake Library |
| [Symons Hall exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-076>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Symons Hall |
| [Marie Mount Hall exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-046>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Marie Mount Hall |
| [Lefrak Hall exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-038>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | LeFrak Hall |
| [File:Iribe Center UMD College Park MD.jpg](<https://commons.wikimedia.org/wiki/File:Iribe_Center_UMD_College_Park_MD.jpg>) | Blacktupelo | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Brendan Iribe Center for Computer Science and Engineering |
| [File:TMH West Entrance.jpg](<https://commons.wikimedia.org/wiki/File:TMH_West_Entrance.jpg>) | UMDCommsSpecialistSPP | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Thurgood Marshall Hall |
| [File:Thurgood Marshall Hall, University of Maryland School of Public Policy.jpg](<https://commons.wikimedia.org/wiki/File:Thurgood_Marshall_Hall,_University_of_Maryland_School_of_Public_Policy.jpg>) | UMDCommsSpecialistSPP | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Thurgood Marshall Hall |
| [File:UMD McKeldin Jiminez.JPG](<https://commons.wikimedia.org/wiki/File:UMD_McKeldin_Jiminez.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Jimenez Hall |
| [File:UMD Tydings North.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Tydings_North.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Tydings Hall |
| [File:UMD Tydings South.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Tydings_South.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Tydings Hall |
| [File:Memorial Chapel - University of Maryland (52853210926).jpg](<https://commons.wikimedia.org/wiki/File:Memorial_Chapel_-_University_of_Maryland_(52853210926).jpg>) | Andrew Parlette from Elkridge,MD, US | [CC BY 2.0](<https://creativecommons.org/licenses/by/2.0>) | Memorial Chapel |
| [File:Memorial Chapel at UMCP, front view off-center, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:Memorial_Chapel_at_UMCP,_front_view_off-center,_August_21,_2006.jpg>) | User:Tomf688 | [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>) | Memorial Chapel |
| [File:UMD Chapel Steeple.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Chapel_Steeple.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Memorial Chapel |
| [Francis Scott Key Hall exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-048>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Francis Scott Key Hall |
| [Taliaferro Hall exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-043>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Taliaferro Hall |
| [File:McKeldin Mall sunset University Maryland College Park.jpg](<https://commons.wikimedia.org/wiki/File:McKeldin_Mall_sunset_University_Maryland_College_Park.jpg>) | Blacktupelo | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Thomas V. Miller, Jr. Administration Building |
| [File:UMCP Administration building, seen from end of reflecting pool at morning, August 21, 2006.jpg](<https://commons.wikimedia.org/wiki/File:UMCP_Administration_building,_seen_from_end_of_reflecting_pool_at_morning,_August_21,_2006.jpg>) | User:Tomf688 | [CC BY-SA 2.5](<https://creativecommons.org/licenses/by-sa/2.5>) | Thomas V. Miller, Jr. Administration Building |
| [Clarence M. Mitchell, Jr. Building exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-052>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Mitchell Building |
| [File:A. James Clark Hall at street level.jpg](<https://commons.wikimedia.org/wiki/File:A._James_Clark_Hall_at_street_level.jpg>) | WrenFalcon | [CC BY 4.0](<https://creativecommons.org/licenses/by/4.0>) | A. James Clark Hall |
| [File:UMD Shoemaker.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Shoemaker.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Shoemaker Building |
| [File:Shoemaker building snow University Maryland College Park.jpg](<https://commons.wikimedia.org/wiki/File:Shoemaker_building_snow_University_Maryland_College_Park.jpg>) | Blacktupelo | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Shoemaker Building |
| [File:Morrill Hall in the Winter.jpg](<https://commons.wikimedia.org/wiki/File:Morrill_Hall_in_the_Winter.jpg>) | Bluesnote | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Morrill Hall |
| [File:UMD Morrill.jpg](<https://commons.wikimedia.org/wiki/File:UMD_Morrill.jpg>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Morrill Hall |
| [File:UMD Morrill Hall.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Morrill_Hall.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Morrill Hall |
| [File:UMD Rossborough Inn.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Rossborough_Inn.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Rossborough Inn |
| [File:Rossborough Inn in College Park, MD.jpg](<https://commons.wikimedia.org/wiki/File:Rossborough_Inn_in_College_Park,_MD.jpg>) | Blacktupelo | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | Rossborough Inn |
| [Rossborough Inn exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-080>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Rossborough Inn |
| [File:Westgate entrance, SECU Stadium.jpg](<https://commons.wikimedia.org/wiki/File:Westgate_entrance,_SECU_Stadium.jpg>) | Ser Amantio di Nicolao | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | SECU Stadium |
| [File:View of the lower bowl of SECU stadium at night 2023.jpg](<https://commons.wikimedia.org/wiki/File:View_of_the_lower_bowl_of_SECU_stadium_at_night_2023.jpg>) | Crazycat8590 | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | SECU Stadium |
| [File:View from the upper deck of SECU stadium at night 2023.jpg](<https://commons.wikimedia.org/wiki/File:View_from_the_upper_deck_of_SECU_stadium_at_night_2023.jpg>) | Crazycat8590 | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | SECU Stadium |
| [File:Pano of Maryland Stadium.jpg](<https://commons.wikimedia.org/wiki/File:Pano_of_Maryland_Stadium.jpg>) | Bluesnote | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | SECU Stadium |
| [File:Byrd Stadium outside.jpg](<https://commons.wikimedia.org/wiki/File:Byrd_Stadium_outside.jpg>) | Greenstrat at English Wikipedia | [Public domain](<https://commons.wikimedia.org/wiki/File:Byrd_Stadium_outside.jpg#Licensing>) | SECU Stadium |
| [File:UMD Byrd luxury.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Byrd_luxury.JPG>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | SECU Stadium |
| [File:Tyser Tower.JPG](<https://commons.wikimedia.org/wiki/File:Tyser_Tower.JPG>) | NT1952 | [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0>) | SECU Stadium |
| [Chemistry Building exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-091>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Chemistry Building |
| [School Of Public Health Building exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-255>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | School of Public Health |
| [John S. Toll Physics Building exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-082>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | John S. Toll Physics |
| [Exterior of Prince Frederick Hall, a modern, multi-story brick residence hall with large windows and a lawn.](<https://reslife.umd.edu/explore-halls/residence-halls/north-hill-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Prince Frederick Hall |
| [Martin Hall exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-088>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Glenn L. Martin Hall |
| [South Campus Commons 3 exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-998>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | South Campus Commons 3 |
| [Tawes Hall exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-141>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | Tawes Fine Arts Building |
| [South Campus Commons 1 exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-996>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | South Campus Commons 1 |
| [Exterior of large brick Centreville Hall next to a grassy lawn and winding sidewalk.](<https://reslife.umd.edu/explore-halls/residence-halls/cambridge-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Centreville Hall |
| [South Campus Commons 5 exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-974>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | South Campus Commons 5 |
| [South Campus Commons 6 exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-975>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | South Campus Commons 6 |
| [Exterior of large modern brick and stone Oakland Hall with a paved walkway and clear blue sky.](<https://reslife.umd.edu/explore-halls/residence-halls/oakland-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Oakland Hall |
| [South Campus Commons 7 exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-981>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | South Campus Commons 7 |
| [Exterior of brick La Plata Hall with white door frame and people walking up the steps.](<https://reslife.umd.edu/explore-halls/residence-halls/ellicott-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | LaPlata Hall |
| [Modern, multi-story Pyon-Chen Hall with white siding, large windows, and autumn leaves in foreground.](<https://reslife.umd.edu/explore-halls/residence-halls/heritage-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Pyon Chen Hall |
| [Exterior of Ellicott Hall, a multi-story brick building with stone entrances.](<https://reslife.umd.edu/explore-halls/residence-halls/ellicott-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Ellicott Hall |
| [Exterior of brick Cumberland Hall with white pillars and autumn trees in the foreground.](<https://reslife.umd.edu/explore-halls/residence-halls/cambridge-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Cumberland Hall |
| [South Campus Commons 4 exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-999>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | South Campus Commons 4 |
| [South Campus Commons 2 exterior](<https://facilities.umd.edu/info-resources/building-inventory/bldg-997>) | University of Maryland Facilities Management (publisher, photographer uncredited) | Copyright, visual reference only | South Campus Commons 2 |
| [Exterior of brick Elkton Hall with arched white windows and green bushes in the foreground.](<https://reslife.umd.edu/explore-halls/residence-halls/denton-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Elkton Hall |
| [Exterior of brick Denton Hall with gray stone entryways and steps leading to the entrance.](<https://reslife.umd.edu/explore-halls/residence-halls/denton-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Denton Hall |
| [Exterior of brick Easton Hall with stone entryways and steps leading to the main entrance.](<https://reslife.umd.edu/explore-halls/residence-halls/denton-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Easton Hall |
| [Exterior of brick Hagerstown Hall with stone entryways and small green trees in the foreground.](<https://reslife.umd.edu/explore-halls/residence-halls/ellicott-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Hagerstown Hall |
| [Low angle of modern white Johnson-Whittle Hall with large sign above glass entrance.](<https://reslife.umd.edu/explore-halls/residence-halls/heritage-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Johnson-Whittle Hall |
| [Exterior of Queen Anne's Hall, a brick residence hall with white columns and students sitting on the front lawn.](<https://reslife.umd.edu/explore-halls/residence-halls/north-hill-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Queen Anne's Hall |
| [Exterior of brick Cambridge Hall with white pillars under a clear blue sky.](<https://reslife.umd.edu/explore-halls/residence-halls/cambridge-community>) | University of Maryland Resident Life (publisher, photographer uncredited) | Copyright, visual reference only | Cambridge Hall |
| [Bronze status of Testudo turtle in front of McKeldin Library](<https://umd.edu/student-life>) | University of Maryland (publisher, photographer uncredited) | Copyright, visual reference only | Testudo at McKeldin Library |
| [A fearlessly bronze statue of Testudo the Diamondback Turtle raises their polished nose proudly to any student looking for a little luck on their next exam.](<https://umd.edu/about/landmarks>) | University of Maryland (publisher, photographer uncredited) | Copyright, visual reference only | Testudo at McKeldin Library |
| [File:UMD Testudo Statue.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Testudo_Statue.JPG>) | Bgervais | [Public domain](<https://commons.wikimedia.org/wiki/File:UMD_Testudo_Statue.JPG#Licensing>) | Testudo at McKeldin Library |
| [File:Testudo 2.jpg](<https://commons.wikimedia.org/wiki/File:Testudo_2.jpg>) | Mark Zimmermann | [CC BY 2.0](<https://creativecommons.org/licenses/by/2.0>) | Testudo at McKeldin Library |
| [File:UMD Testudo McKeldin.jpg](<https://commons.wikimedia.org/wiki/File:UMD_Testudo_McKeldin.jpg>) | Bgervais | [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0>) | Testudo at McKeldin Library |

### Batch 1 follow-up references

| Source | Credit | Applied evidence |
| --- | --- | --- |
| [Edward St. John landscape project](https://www.jonathanceci.com/umd-cp-edward-st-john-teaching-learning-center) | Jonathan Ceci Landscape Architects | Grade changes, courtyard edges and planted roof areas. The model estimates their dimensions and roof junctions. |
| [Edward St. John design brief, p. 12](https://www.usmd.edu/BORPortal/Materials/2015/EDC/20150611/3-UniversityofMarylandInnovationDistrict.pdf#page=12) | University System of Maryland Board of Regents | Long main roof and historic brick relationship. The Facilities Management photo remains the comparison image. |
| [Clarice floor plan](https://theclarice.umd.edu/sites/default/files/files/Clarice-Smith-Center-Building-Map.pdf) | The Clarice Smith Performing Arts Center | Relative arrangement of performance spaces and the main pavilion. Exterior heights are estimated from the credited exterior photo. |
| [Van Munching clock installation](https://www.coastalclockandchime.com/university_maryland_campus) | Coastal Clock & Chime | Freestanding brick and sandstone obelisk with two clock faces. The plaza position is inferred. |
| [Thurgood Marshall Hall](https://dgi.umd.edu/news/architectural-excellence-takes-center-stage-thurgood-marshall-hall) | University of Maryland School of Public Policy | Rooftop terrace and upper reading room. The Commons exterior photos supply the canopy profile. |
| [Chemistry Research Building](https://customertools.ballinger.com/design/chemistry-research-building/) and [Wing 1 approach from Stadium Drive](https://science.umd.edu/newsletters/chem-biochem/2021-05.html) | Ballinger and University of Maryland College of Computer, Mathematical, and Natural Sciences | Research addition massing and street orientation. The credited April 2024 exterior shows the completed wing. |
| [SECU seating chart, p. 2](https://static.umterps.com/custompages/perseat/examples/demo/images/2025-26_Benefits.pdf#page=2) and [Maryland Athletics gameday guide](https://umterps.com/sports/2018/8/17/football-game-day-info-guide) | Maryland Athletics and Terrapin Club | Deck and suite relationships, end-zone color blocks, and XFINITY's south Gate A. Photographs supply visual evidence for seat finishes and west gate. |

These references informed procedural geometry. Their photographs, floor plans and diagrams were used for visual comparison only. Mapped footprints, entrance nodes and the existing terrain anchor the estimates. The terrace levels, stair dimensions and roof layouts were inferred from visible features.

[Jimenez Hall’s Facilities Management exterior photo](https://facilities.umd.edu/info-resources/building-inventory/bldg-034) shows four columns above a three-bay limestone arcade, a broad stair and white shed dormers. University of Maryland Facilities Management is the credited publisher and the photographer is uncredited. The copyrighted image was used as a visual reference. The earlier Commons photo shows Jimenez in the background.

[Maryland Athletics’ Barry P. Gossett Basketball Performance Center listing](https://umterps.com/facilities/barry-p-gossett-basketball-performance-center/1163) documents a newer neighbor to XFINITY. The neighboring mapped volume appears in the current south approach and was absent from the older comparison photos.

### Batch 1 final comparison pass, 2026-12-02

The rated views use the credited photographs in the [Batch 1 reference manifest](data/buildings/refs/photo-batch1.json). The follow-up references above informed the modeled massing at Edward St. John, Clarice, Van Munching, Thurgood Marshall and Chemistry. The dimensions in the [model specs](data/landmarks/photo-match.json) remain visual estimates.

| Source | Evidence used for the revisions |
| --- | --- |
| [McKeldin Library front elevation](https://commons.wikimedia.org/wiki/File:McKeldin_Library,_front_view,_mid-afternoon_light,_August_21,_2006.jpg) and [Tydings Hall exterior](https://commons.wikimedia.org/wiki/File:UMD_Tydings_North.JPG) | The entry decks sit above limestone arches. The wall height, amount of buried stonework and lower stair alignment are inferred. |
| [Maryland Athletics’ Jones-Hill House exterior](https://umterps.com/facilities/jones-hill-house/1072) and [Morrill Hall in winter](https://commons.wikimedia.org/wiki/File:Morrill_Hall_in_the_Winter.jpg) | Jones-Hill’s charcoal base and glazed link, and Morrill’s projecting center bay and dark tower cap. The wall returns and tower depth are estimates. |
| [UMD Facilities Management’s Taliaferro Hall exterior](https://facilities.umd.edu/info-resources/building-inventory/bldg-043) | Attic sashes and the plain cornice over the south porch. The projected attic depth and stair height are inferred. |
| [Resident Life’s Ellicott community photos](https://reslife.umd.edu/explore-halls/residence-halls/ellicott-community), [Denton community photos](https://reslife.umd.edu/explore-halls/residence-halls/denton-community), and [Oakland community photos](https://reslife.umd.edu/explore-halls/residence-halls/oakland-community) | Ellicott’s paired doors, La Plata and Easton’s off-center entries, Denton’s arched ground-floor bays and Oakland’s framed glazing. Door alignment and glazing dimensions are inferred from the photographed facades. |
| [UMD Facilities Management’s Commons 2](https://facilities.umd.edu/info-resources/building-inventory/bldg-997), [Commons 4](https://facilities.umd.edu/info-resources/building-inventory/bldg-999), [Commons 5](https://facilities.umd.edu/info-resources/building-inventory/bldg-974), and [Commons 6](https://facilities.umd.edu/info-resources/building-inventory/bldg-975) exteriors | Slate roof continuity, corner hips, dormers and the stone surround at Commons 6. The mapped footprints constrain the estimated roof plans. |
| [XFINITY exterior and entrance stairs](https://commons.wikimedia.org/wiki/File:Comcast_Center_OUTSIDE.jpg) and [Maryland Athletics’ neighboring basketball center](https://umterps.com/facilities/barry-p-gossett-basketball-performance-center/1163) | The stair flight follows the photographed Gate A approach within the present mapped passage. Stair length, grades and handrail spacing are estimated. |
| [UMD’s Testudo profile](https://umd.edu/about/landmarks) and [McKeldin Testudo](https://commons.wikimedia.org/wiki/File:UMD_Testudo_McKeldin.jpg) | Shell scute rings and highlights, lifted head and pedestal inscription. The bronze finish and surface relief are approximated procedurally. |

## Photo recreation batch 2 (2026-12-02 ET)

The [Batch 2 source register](data/buildings/refs/SOURCES-batch2.md) and
[reference manifest](data/buildings/refs/photo-batch2.json) record credits, licences, and the photographed
elevations. UMD Facilities Management, Residence Life, Residential Facilities, Maryland Athletics,
architects, and Wikimedia Commons supplied the exterior evidence. The
[runtime specs](data/buildings/specs/photo-batch2.json) link observations to the corresponding OSM
footprints and rendered parts. All reference images were used for visual comparison outside the repo.
The models use procedural geometry and the existing campus materials.

The UMD Facilities listing for Architecture Building 145 supplies the optimized exterior image used
to verify the recessed entrance and angular roof. [UMD Facilities building inventory](https://facilities.umd.edu/info-resources/building-inventory?page=5)

The Facilities exterior photo for building 297 shows the Stadium Drive booth with red-brick piers,
white painted infill and a dark gable. [UMD Facilities West Gate listing](https://facilities.umd.edu/info-resources/building-inventory?page=10)

## Edward St. John plaza (2026-12-02 ET)

A two-storey brick mass was being drawn in the paved forecourt at the McKeldin-side
entrance of the Edward St. John Learning and Teaching Center. It was OSM
[way 697457106](https://www.openstreetmap.org/way/697457106), a `building:part`
tagged `location=underground`, `layer=-1`, and `building:levels:underground=1`.
John Kastner added it on 2019-06-15 in
[changeset 71288499](https://www.openstreetmap.org/changeset/71288499) with the
comment “Update ESJ. Tried to show that part of the building is underground with
foot paths overtop.” It is a member of
[relation 9692491](https://www.openstreetmap.org/relation/9692491) (outline
[way 476961971](https://www.openstreetmap.org/way/476961971), the named ESJ
building; the above-ground massing is
[way 697457105](https://www.openstreetmap.org/way/697457105)).

The pipeline treated that part as a free-standing 10.5 m building because its
centroid sits west of the ESJ outline, so it was never parented. It is now
hidden, and the footprint is a paved `plaza` (OSM grass islands kept as holes).
The west entrance [node 6550152629](https://www.openstreetmap.org/node/6550152629)
already faces that plaza.

Sources for the open plaza, and for ESJ replacing older buildings on this site
around 2017:

- UMD Facilities Master Plan 2017–2030, accomplishments 2011–2017: “The yard east
  of H.J. Patterson Hall has been transformed into a plaza as part of the Edward
  St. John Learning and Teaching Center, which opened in spring, 2017.”
  [PDF](https://facilities.umd.edu/sites/default/files/2023-01/Master%20Plan%20Update%202017.pdf)
- [Ayers Saint Gross](https://ayerssaintgross.com/work/project/university-of-maryland-edward-st-john-learning-and-teaching-center/):
  the center stands on the former site of Shriver Hall, between Holzapfel Hall,
  Symons Hall, and Campus Drive (completed 2017).
- [TCT Cost Consultants](https://www.tctcost.com/projects/umd-edward/): demolition
  of the 30,000 GSF Shriver Laboratory and a 6,200 GSF portion of Holzapfel Hall;
  renovation of the remaining Holzapfel Hall.
- [The Diamondback, 12 August 2016](https://dbknews.com/2016/08/12/article_8f0cfcd2-8c5b-11e2-b745-0019bb30f31a-html/):
  the new building was to be constructed between Campus Drive and the historic
  front of Holzapfel facing McKeldin Mall; Shriver Hall was to be demolished.
- [UMD Provost, ESJ photos](https://provost.umd.edu/resources/esjphotos)
- [UMD Arboretum, pollinator garden](https://arboretum.umd.edu/pollinator-garden-edward-st-john-learning-and-teaching-center):
  the garden is at the southwest corner of the building, facing H.J. Patterson
  Hall and McKeldin Mall.

The correction is recorded in `pipeline/overrides.json` so a world regen keeps it.
The pipeline also hides any other `location=underground` or negative-`layer`
building or part, and no longer snaps entrance nodes to hidden footprints.

## NPCs: students, cyclists, cars and buses (src/npc, 2026-12-02)

No external assets or code. The people, bicycles and bus are self-made low-poly boxes (`src/npc/meshes.ts`) and the
cars reuse this repo's parked-car profiles (`src/detail/cars.ts`). The bus has a generic white body with a red or
dark-grey band and an amber destination panel. It carries no logos, names or Shuttle-UM livery.

Derived from the existing OSM data in `data/world/world.json.gz`:

- **Pedestrian graph:** OSM `highway=footway|path|pedestrian|steps|cycleway`. Vertices are merged where ways share
  a node, or where a way's end lies within 1.5 m of another way's vertex or segment. Segments that pass through a
  mapped building footprint are dropped, and so are components smaller than 2% of the largest.
- **Trip ends:** OSM `entrance=*` nodes snapped to building walls (`world.detail.entrances`), parking lots, named
  lawns (McKeldin Mall, Mayer Mall) and bicycle racks.
- **Vehicle graph:** OSM `highway=primary|secondary|tertiary|unclassified|residential|service`. The data uses
  `lanes`, `width` and `oneway=yes`. Lanes are offset to the right of the centreline. Crosswalks are the mapped
  `footway=crossing` lines (`world.detail.crossings`).

### ASSUMPTIONS (not verified)

None of these are UMD data. They are plausible defaults chosen for this simulation.

- **Class timetable** (`src/npc/schedule.ts`). On Mon/Wed/Fri, 50-minute classes start on the hour from 08:00, so
  changes fall at :50–:00. On Tue/Thu, 75-minute classes start at 08:00, 09:30, 11:00, 12:30, 14:00, 15:30, 17:00
  and 18:30, and changes fall in the 15-minute gaps. Walking crowds peak in a Gaussian of σ ≈ 6 min (about
  ±10 min) around the centre of each change. Between classes the level is moderate (≈ 32% of the tier cap), with a
  lunch bump to ≈ 50% at 12:15. Evening changes are damped from 18:00 to 22:00. From 01:00 to 06:00 the level is
  very low (4%). Weekends have no class peaks: 3–8% at night and ≈ 18% from 13:00 to 16:00.
- **Car traffic:** weekday peaks around 07:30–09:30 and 16:30–18:30 (100%), ≈ 50% at midday, 5–7% at night.
  Weekends peak at ≈ 26% in the early afternoon.
- **Buses:** two per route on weekdays from 06:30 to 20:00, then one until 02:00. On weekends there is one per route
  from 09:00. Real Shuttle-UM routes, timetables and stops were **not** used.
- **Bus routes:** both are loops over named campus roads, routed by shortest path between waypoints, which are the
  nearest drivable lanes to these points. Each waypoint is a 7 s stop.
  - "Campus Dr – Regents Dr – Stadium Dr": Campus Dr (west of the Mall), Campus Dr near Regents Dr, Regents Dr
    south, Stadium Dr east, Stadium Dr west.
  - "Campus Dr – Paint Branch Dr – Regents Dr": Campus Dr centre, Campus Dr east, Paint Branch Dr, Regents Dr
    south, Regents Dr north.
- **Traffic rules:** two-way roads without a `lanes` tag have two lanes when ≥ 6.5 m wide, otherwise one. Speeds are
  13/12/11/9/8.5/5.5 m/s for primary through service. Approaches from the lower-ranked road, and every residential,
  unclassified or service approach, stop at an intersection before entering (stop sign). Major-road approaches only
  yield. Cars stop for a mapped crosswalk while a walker is within 2.5 m of it. No traffic signals are modelled.
- **Vehicle lights** follow the computed sun altitude for the simulated date (`src/astro.ts`). They ramp from off at
  +4° to fully on at −6° (civil dusk). Headlights and tail lights are emissive faces, not light sources.
- **Walkers** move at 1.15–1.6 m/s and bikes at 3.6–5.6 m/s. A walker's lateral offset of up to 0.9 m from the
  path line is random.
- **Spawning.** Trips run from a door, lot or lawn to one of ~26 "hub" places near the player, or back. The hubs are
  a weighted random sample, and main entrances are weighted ×2. Crowds therefore reflect mapped doors near the
  player, not real building occupancy.

### Batch 2 independent review and redo (2026-12-02 ET)

The redo used only references already in the [Batch 2 manifest](data/buildings/refs/photo-batch2.json). No
new photos were added, and none were copied into the repository.

| Model | References compared | What the redo reads from them | Estimates |
| --- | --- | --- | --- |
| Samuel Riggs IV Alumni Center (`way/23972895`) | [File:UMD Riggs Alumni fountain.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Riggs_Alumni_fountain.JPG>), Bgervais, [CC BY 3.0 US](<https://creativecommons.org/licenses/by/3.0/us/>); UMD Facilities photo 407 (visual reference only) | Buff-brick four-storey administration wing with a steep grey roof, white dormers and a chimney; white rusticated entrance drum with arched openings; white temple-gabled alumni hall with a glazed loggia and slot windows; round fountain on brick paving | Which mapped block is the hall versus the wing (from floor area), wall heights, bay counts, court position |
| SECU Stadium Westgate (`way/980371041`) | [File:Westgate entrance, SECU Stadium.jpg](<https://commons.wikimedia.org/wiki/File:Westgate_entrance,_SECU_Stadium.jpg>), Ser Amantio di Nicolao, [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0/>) | Brick arcade with arched gates and a metal roof below the black ribbed scoreboard wall, which now rises about 10 m higher with the red M on top | Bay width, arcade height, wall height |
| SECU north upper deck (bowl `way/980371045`, framed by `way/980371039`) | [File:Byrd Stadium outside.jpg](<https://commons.wikimedia.org/wiki/File:Byrd_Stadium_outside.jpg>), Greenstrat, public domain | Raw concrete deck underside on raker columns, two open concourse levels with parapet bands, dark interior, two black steel stair towers, exposed end-zone frame | Column spacing, concourse levels, tower positions |
| SECU Tyser base, gate, ramp (`way/980371044`, `980371040`, `1183444263`) | [File:UMD Byrd luxury.JPG](<https://commons.wikimedia.org/wiki/File:UMD_Byrd_luxury.JPG>), Bgervais, [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0/>) | Low brick base under the Tyser suites, a brick gate building and a concrete ramp drum | All three parts are outside the photo, so their form is inferred from the footprints |
| Robert E. Taylor Stadium (5 ways) | [Commons panorama](<https://commons.wikimedia.org/wiki/File:Robert_E._Taylor_Stadium_at_Terrapin_Softball_Complex.jpg>), NT1952, [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0/>); UMD Facilities photo 409 (visual reference only) | Concrete bleachers with aluminum benches, red chairbacks behind home, black pipe rails, field wall, brick press box, light towers | Rows (10), rise, red-section extent, light-tower positions |
| Bob "Turtle" Smith Stadium (`way/612768251`, `1499355469`) | [File:Shipley Field.jpg](<https://commons.wikimedia.org/wiki/File:Shipley_Field.jpg>), Billcasey905, [CC BY-SA 3.0](<https://creativecommons.org/licenses/by-sa/3.0/>); UMD Facilities photo 159 (visual reference only) | Curved maroon-seat grandstand with a slate canopy on white columns; brick round-arch concourse with a slate roof | Rows, canopy height, number of arches |
| Ludwig Field stands (`way/23546057`, `613935030`, `613935202`) | [File:Ludwig Field Panorama.jpg](<https://commons.wikimedia.org/wiki/File:Ludwig_Field_Panorama.jpg>), Gregory Koch, [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0/>) | Red-seat main grandstand with a rail; aluminum bleachers across the pitch | Row counts, stand depth |
| Wicomico Hall (`way/23579433`) | UMD Facilities photo (visual reference only, already recorded) | Six-column pedimented portico centred on the hall | Portico height and depth |

The Westgate comparison thumbnail was fetched at 640 px into the external review folder. Seat colours,
row counts and every dimension listed above are estimates.

### Photo batch 3: bespoke rebuilds of the remaining score-2 records (2026-12-03 ET)

Sixteen records were rebuilt as bespoke models in `src/landmarks/models.ts`. No image was copied into the
repository. Two new Commons photos were added to the [Batch 2 manifest](data/buildings/refs/photo-batch2.json), along with
one aerial source used for viewing only (credited as "Copyright, visual reference only"):

- [File:Byrd Stadium Pano.jpg](<https://commons.wikimedia.org/wiki/File:Byrd_Stadium_Pano.jpg>), NT1952, 2010,
  [CC BY-SA 4.0](<https://creativecommons.org/licenses/by-sa/4.0/>). It was taken from the south-east end zone. The
  round SECU ramp tower (`way/1183444263`) is at its left edge.
- [File:University of Maryland Baseball - panoramio.jpg](<https://commons.wikimedia.org/wiki/File:University_of_Maryland_Baseball_-_panoramio.jpg>),
  Baseball Panoramic, 2016, [CC BY 3.0](<https://creativecommons.org/licenses/by/3.0/>). It shows the white
  columns of the Bob "Turtle" Smith Stadium gallery from the seats.
- Maryland iMAP six-inch orthoimagery
  ([SixInchImagery ImageServer](<https://mdgeodata.md.gov/imagery/rest/services/SixInch/SixInchImagery/ImageServer>), State of
  Maryland). It was used only to check roof shapes and footprints. Crops were viewed in the external review folder and were
  not copied.

| Model | References | What the model reads from them | Status and estimates |
| --- | --- | --- | --- |
| Parren Mitchell Art-Sociology (`way/23543523`) | UMD Facilities photo #146 (visual reference only); orthoimage | North plaza front: three brick storeys over a dark recessed ground-floor colonnade with piers on the building line, a name band, widely spaced upper windows, and a pale green standing-seam slope behind the parapet. The rest of the complex is drawn as flat-roofed brick blocks with skylight boxes. | Photo-verified for the plaza front. Block widths, heights and the colonnade depth are estimates. |
| Architecture Building (`way/23587113`) | UMD Facilities photo 145 (visual reference only); orthoimage | Tall blank monopitch east wing, three sawtooth bays with grey monopitch roofs and south clerestories, a recessed entrance under a concrete fascia, low ramp walls, a monopitch west wing and the flat south block | Photo-verified for the Campus Drive front. Slope directions of the rear wings come from the orthoimage. Pitches are estimates. |
| Turner Hall Visitor Center (`way/23989098`) | UMD Facilities photo 079 (visual reference only); orthoimage | Stepped east gable parapet between two stacks, oculus and red M, white six-over-six windows, white pergola with paired columns, one-storey arched wings | Photo-verified for the east front. Dormers and the far elevations are estimates. |
| Patuxent Building (`way/23958004`) | UMD Facilities photo 010 (visual reference only); orthoimage | Inner corner with the white glazed bay over the canopy and steps, brick gable blocks with white eaves, steep west gable with an oculus | Photo-verified for the north-west corner. Roof pitches are estimates. |
| Manufacturing Building (`way/24303373`) | UMD Facilities photo #148 (visual reference only); orthoimage (ridge east–west) | Black gable roof, big arched window in the west gable end, dark sloped band along the eaves, two rows of small windows | Photo-verified. The arch size and pitch are estimates. |
| E.A. Fernandez IDEA Factory (`way/964454799`, plus `way/1499355517`) | [File:IDEA Factory UMD College Park MD.jpg](<https://commons.wikimedia.org/wiki/File:IDEA_Factory_UMD_College_Park_MD.jpg>), Blacktupelo, CC BY-SA 4.0; orthoimage | Glass pavilion with a railed terrace, grey-panel tower with a green glass box in a deep white frame, exterior stair. The unnamed block behind it (`1499355517`) is drawn as the same grey tower. | The photo shows no separate brick building behind the factory, so treating `1499355517` as part of the IDEA Factory is an inference, and its inventory status was changed to matched. Proportions are estimates. |
| Regents Drive Garage (`way/23544624`) | UMD Facilities photo, bldg 202 (visual reference only); orthoimage | A concrete helix drum at the rounded north-east corner of the diagonal frontage and a concrete-framed glass stair tower. These are added to the existing deck facade. | The drum position comes from the rounded corner of the mapped outline. The radius and heights are estimates. |
| SECU ramp drum (`way/1183444263`) | Byrd Stadium Pano (above); orthoimage | Round buff tower with a big dark oculus, a brick band and a low grey conical roof beside the stand end | Partly photo-verified (edge of the photo). The height is an estimate. |
| SECU gate building (`way/980371040`) | Orthoimage and OSM (`roof:shape=gabled`, 6 m) | Brick building set into the slope, with a ridged range along the stand and a hipped pavilion on the plaza (local +z) side, matching the mapped outline | **Inferred.** No photograph was found. An earlier draft put the pavilion on the stand side, outside the footprint. Openings and colours are guesses. |
| Ludwig field house (`way/23546111`) | Ludwig Field Panorama (Gregory Koch, CC BY-SA 4.0), far left; orthoimage | Brick building under a broad grey standing-seam gable roof (ridge north–south) with four gablet vents | Small in the photo. Openings are estimates. |
| Ludwig east stand (`way/613935030`, `613935202`) | Ludwig Field Panorama; orthoimage | The panorama was taken from the east side, which has red chairback seats. Its far side shows the field house and an aluminum stand with the MARYLAND TERRAPINS press box. In the orthoimage the mapped outlines are white canopy roofs over the back of that east stand. The model has red chairback rows under a white gabled canopy. | Row count and canopy height are estimates. The red seats in front of the canopies are not mapped and were added from the orthoimage and the photo. This reading also suggests the west main stand (`23546057`, outside batch 3) may have aluminum benches rather than red seats. That was not changed here. |
| Taylor press box / clubhouse (`way/612768044`) | [Robert E. Taylor Stadium panorama](<https://commons.wikimedia.org/wiki/File:Robert_E._Taylor_Stadium_at_Terrapin_Softball_Complex.jpg>), NT1952, CC BY-SA 3.0, left part; orthoimage | Buff block raised to concourse level with strip windows toward the field, a maroon TERRAPIN SOFTBALL fascia, a brick north end, a red awning and a pergola | Matching this outline to the building in the photo depends on the camera's geotag and bearing. Heights are estimates. |
| Taylor booth (`way/612768875`) | Orthoimage and OSM (`roof:shape=gabled`, 4.1 m) | Small gabled brick building | **Inferred.** No photograph was found. The earlier hip roof conflicted with the mapped gable. |
| Taylor shed (`way/612768934`) | Orthoimage and OSM (gabled, 5.1 m) | Buff block shed under a light grey gable roof | **Inferred.** No photograph was found. The wall material is a guess. |
| Bob "Turtle" Smith gallery (`way/1499355469`) | Shipley Field.jpg (Billcasey905, CC BY-SA 3.0); the baseball panorama above; orthoimage | Covered gallery along the back of the curved grandstand: white columns, a dark flat roof and a white fascia, a brick back wall and a plaza entrance block | The back wall toward Fieldhouse Drive is not photographed, so it is an estimate. |

### Chat — ASSUMPTIONS (not verified)

- Chat limits are design choices, not measured: 200 characters per line, 60 characters in the speech bubble, sender limit one line per 700 ms and eight per 10 s, receiver flood cap ten lines per sender per 10 s, WS relay cap one per 500 ms and ten per 10 s. Log lines fade after about 9 s, bubbles after about 5 s and are hidden beyond 60 m.
- Nostr kind 24318 sits in the NIP-01 ephemeral range (20000–29999), so relays should forward but not store it. Public relay behaviour was only tested against the local mock.

## Building inspect facts (2026-12-02 ET)

The inspect card descriptions, years, renovation years and occupant lists are
short summaries of the sources stored in [`data/buildings/facts.json`](data/buildings/facts.json).
Fields are omitted when a source does not give them. Financial figures from the
inventory (replacement value, renovation cost, GSF) are not shown in the panel.

### UMD Building Inventory

The official [UMD Facilities Building Inventory](https://facilities.umd.edu/info-resources/building-inventory)
was read on 2026-12-02 (America/New_York) from listing pages `?page=0` through `?page=27`.
Each inventory record was matched to an OSM footprint by name, with a small manual
alias list for spelling variants (for example Facilities “Worcester Hall” to the
OSM name “Worchester Hall”, and “Cole Student Activities Building” to “Jones-Hill House”).
Per-building pages follow `https://facilities.umd.edu/info-resources/building-inventory/bldg-<number>`.

Used fields: year constructed, year renovated, function, and organization assignments
(shown as “Houses”). Records that could not be matched safely, including off-campus
county extension offices, were left out rather than guessed.

### Landmark dataset, OpenStreetMap and Wikidata

Where a building already has a record in [`data/landmarks/landmarks.json`](data/landmarks/landmarks.json),
its `whatsInside`, year, architect and existing citations are reused and listed under
Sources. Addresses, footprint ids and mapped heights or floor counts come from the
OSM tags already stored in the world file (© OpenStreetMap contributors). Wikidata
inception years are used only when Facilities and the landmark dataset do not give a
year; those rows cite the Wikidata item. Descriptions are marked in the panel as
summaries of the cited sources.

## UI theme (2026-12-03 ET)

The walking HUD uses original styling only: Maryland red `#E21833`, gold `#FFD200`, black and white,
set in `src/ui-theme.css`. There is no official University of Maryland logo, Testudo mark, Block M,
or other trademarked artwork.

The thin accent bar is an original geometric stripe that nods to the palettes of the Maryland
state flag (gold/black paly and red/white quarters). It is not a reproduction of the flag or of
any university mark.

Headings use the [Oswald](https://github.com/googlefonts/OswaldFont) typeface, designed by
Vernon Adams, Kalapi Gajjar and Cyreal, licensed under the SIL Open Font License 1.1. The
latin WOFF2 files are self-hosted in [`public/fonts/`](public/fonts/) with the license text.
Body UI text stays on the system UI font.

## Texture detail pass (2026-12-03)

Stylised, procedural detail only; no new downloaded assets and no new licences. All colours and wear patterns are artistic estimates, not surveyed.

- **Lawns** (`src/materials/ground.ts`, `src/materials/textures.ts`): procedural packed texture (R blade grain, G patch tone, B flecks), sampled at ~57 m and ~31 m (rotated) for patches that do not visibly repeat, and at 3.1 m / 2.3 m near the camera. Mowing-stripe contrast is slightly higher.
- **Asphalt**: second finer rotated aggregate sample, polished wheel paths, gutter grit, resurfaced patches, and chipped lane paint that takes the aggregate texture. Still CC0 ambientCG Asphalt 001 for the aggregate mask.
- **Trees** (`src/trees.ts`): each foliage triangle has baked brightness and a lush to sun-yellow hue shift (vertex colours, zero runtime cost).
- **Facades and roofs** (`src/materials/facade.ts`): faint vertical rain streaking on masonry; slate roofs get broad weathering drift and a few lighter replacement slates. Brick and mortar remain the CC0 ambientCG Bricks 101 maps.
