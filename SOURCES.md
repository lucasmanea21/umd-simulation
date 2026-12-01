# Sources and licenses

| Data | Source | License | Used for |
|---|---|---|---|
| Building footprints, heights/levels tags, roads, paths, water, trees, landuse | OpenStreetMap via Overpass API (https://overpass-api.de/) | ODbL 1.0, © OpenStreetMap contributors | world geometry |
| Terrain | USGS 3D Elevation Program (3DEP), 1/3 arc-second or 1 m DEM (https://www.usgs.gov/3d-elevation-program) | Public domain (US Government) | ground heightfield |

Landmark metadata and reference photos (Wikimedia Commons, per-file licenses) are added by the landmarks slice.
List every file, its URL, author and license here.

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
No external assets or datasets were added.

## Street furniture and campus detail (slice 6)

OpenStreetMap via Overpass (ODbL 1.0, © OpenStreetMap contributors), same mirrors/caching as the rest of the pipeline, queries `detailNodes` and `detailWays` in `pipeline/fetch.mjs`:
`highway=street_lamp|crossing` nodes, `amenity=bench|waste_basket|bicycle_parking|fountain` nodes/ways, `tourism=artwork`, `man_made=flagpole`, `leisure=picnic_table`, `barrier=bollard|gate` nodes,
`barrier=fence|wall|hedge|retaining_wall` lines, `entrance=*` nodes (kept only when within 1.2 m of a building outline), `footway=crossing` ways. Pitch/track sport tags and parking `parking`/`surface`/`capacity` tags are read from the already-fetched `leisure` and `parking` queries.
Fetched 2026-12-01 (see `data/world/meta.json` `osmFetched`). Furniture models, door panels, zebra stripes, sport-line layouts, stall striping and the Mall lamp scatter are procedural project code; no external assets.
Provenance tags: `osm` (mapped feature), `inferred:layout` (sport lines / stall stripes generated from an OSM outline and tags, not surveyed), `inferred:scatter` (synthetic lamps along McKeldin Mall paths, not surveyed).
Default barrier heights (fence 1.5 m, wall 0.9 m, retaining wall 1.0 m, hedge 1.1 m) are inferred unless the OSM `height` tag exists. Brick path colour is an art-direction choice keyed on `surface=paving_stones|bricks|sett|pavers` or proximity (14 m) to the McKeldin Mall lawn polygon (OSM way 27643847).
## Slice 3b landmark detail

- The landmark inventory supplies the building facts and Commons photo credits. The Commons file descriptions identify subjects and views. The slice uses file-page text and metadata only, with no photo downloads or runtime image assets.
- Stamp’s brick and four-column portico are documented in the [UMD conference program](https://ceee.umd.edu/sites/default/files/GL2024_Program_Updated2024Aug8.pdf#page=45). The Georgian Revival label describes the model’s interpretation. The Clarice describes its [Grand Pavilion entrance](https://theclarice.umd.edu/visit-us/venues). The inventory links these references beside the existing campus sources.
- Iribe cladding follows the mapped building parts. The stadium field and Mall fountain trace the [Capital One Field outline](https://www.openstreetmap.org/way/143300298) and the [ODK Fountain water outline](https://www.openstreetmap.org/way/66574557). The [UMD Arboretum fountain record](https://arboretum.umd.edu/omicron-delta-kappa-odk-fountain) documents the five tiers.
- Facade layouts, roofs, stadium structures and field markings, steeple stage proportions, statue and plinth, and fountain rim and spillways are procedurally modelled estimates. Model notes appear in the inspect panel alongside the input footprint and height provenance.

## Slice 7: crossing nodes and navigation
- `highway=crossing` nodes (503 inside the modelled rectangle, 503 returned by Overpass) fetched 2026-12-01 with `[out:json][timeout:60]; (node["highway"="crossing"](38.9795,-76.9575,38.9985,-76.9245);); out;` via `pipeline/patch-crossing-nodes.mjs` (same query family as `detailNodes`; same ODbL licence and attribution). Stored in `world.json.gz` as `detail.crossingNodes` with `crossing` / `markings` tags. Stripe direction and length come from the nearest road centreline and width in the same dataset: inferred, not surveyed.
- Teleport standing points (`src/nav/spots.ts`) are computed from the matched OSM footprints (or the landmark dataset's `approxLatLon` if unmatched); they are a convenience, not a surveyed position.
## Slice 3c campus facade classification

The classifier uses the committed OpenStreetMap building snapshot credited above.
Its core-campus polygon is an approximation in local metres drawn from that map.
The generic styles use OSM use, names, facade materials and colours, roof shape,
and footprint and height cues. The loader does not currently carry construction dates
in the committed snapshot. The classifier accepts a `start_date` tag when present.
Heuristic style labels describe procedural models. Landmark style claims retain
the inventory's field-level source links. No datasets or assets were added.
