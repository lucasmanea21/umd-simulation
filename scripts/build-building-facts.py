#!/usr/bin/env python3
"""Build data/buildings/facts.json from the UMD Facilities inventory, landmarks.json, OSM names and Wikidata.

Descriptions are short summaries of the cited sources. Years and department lists
are copied from those sources; fields are omitted when a source does not give them.
Re-run after refreshing /tmp/umd-facts/facilities.json (see the script header in-repo).
"""
from __future__ import annotations

import gzip
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ACCESSED = "2026-12-02"
FACILITIES_PATH = Path("/tmp/umd-facts/facilities.json")
WIKIDATA_PATHS = [
    Path("/tmp/umd-facts/wikidata-bbox.json"),
    Path("/tmp/umd-facts/wikidata.json"),
]

# Facilities inventory number or exact uppercase name -> OSM name, for cases
# the automatic matcher cannot resolve safely (spelling variants, short names).
MANUAL = {
    "035": "Theodore R. McKeldin Library",
    "036": "Plant Science Building",
    "042": "Tydings Hall",
    "051": "Worchester Hall",  # OSM spelling; Facilities uses Worcester
    "052": "Mitchell Building",
    "054": "Preinkert Field House",
    "079": "Turner Hall Visitor Center",
    "082": "John S. Toll Physics",
    "089": "Engineering Laboratory Building",
    "103": "Animal Science Service Building",
    "115": "A V Williams Building",
    "140": "UMD Health Center",
    "141": "Tawes Fine Arts Building",
    "146": "Parren Mitchell Art-Sociology Building",
    "159": "Shipley Field at Bob \"Turtle\" Smith Stadium",
    "162": "Jones-Hill House",
    "163": "Adele H. Stamp Student Union",
    "225": "Jeong H Kim Engineering Building",
    "255": "School of Public Health",
    "413": "Biosciences Research Building",
    "432": "Brendan Iribe Center for Computer Science and Engineering",
    "433": "Thurgood Marshall Hall",
    "436": "Yahentamitsi Dining Hall",
    "809": "University of Maryland Police Department",
    "401": "South Gate",
}

DROP_ORGS = {"state supported", "auxiliary", "outside agencies"}
MAINT_RE = re.compile(
    r"operations\s*&\s*maintenance|\bo&m\b|building & landscape maintenance|real estate|vp administration",
    re.I,
)
CODE_RE = re.compile(r"^[A-Z0-9]{2,8}$")

FUNCTION_PHRASE = {
    "Library": "library",
    "Academic - General Purpose": "academic building",
    "Academic - Special": "academic building",
    "Administrative": "administrative building",
    "Graduate Housing Apartments": "residential building",
    "Non Academic": "campus building",
    "Auxiliary": "campus building",
}


def ascii_fold(s: str) -> str:
    return unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode()


def tokens(s: str) -> list[str]:
    s = ascii_fold(s).lower().replace("&", " and ")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    drop = {"the", "of", "and", "at", "for", "jr", "sr"}
    return [t for t in s.split() if t not in drop and t not in {"building", "bldg"}]


def key(s: str) -> str:
    return " ".join(tokens(s))


ACRONYMS = {
    "umiacs", "ica", "dit", "uhc", "mlaw", "cesar", "dhr", "nasa", "stem", "rotc",
    "usda",
}

def titleize(s: str) -> str:
    specials = {
        "libraries": "University Libraries",
        "resident rooms": "resident rooms",
        "res facilities - resident rooms": "resident rooms",
        "university health center": "University Health Center",
        "dining services": "Dining Services",
        "graduate school": "Graduate School",
        "sr vp academic affairs & provost": "Office of the Senior Vice President and Provost",
        "vp student affairs": "Student Affairs",
        "vp research": "Office of the Vice President for Research",
        "office of the registrar main": "Office of the Registrar",
        "director's office / admin": "Intercollegiate Athletics",
        "laboratory animal resources": "Laboratory Animal Resources",
        "a. james clark school of engineering": "A. James Clark School of Engineering",
        "college of computer, math & natural sciences": "College of Computer, Mathematical, and Natural Sciences",
    }
    low = re.sub(r"\s+", " ", s.lower().strip())
    low = low.replace("/", " / ")
    if low in specials:
        return specials[low]
    # strip a leading "Res Facilities - " so residence-hall assignments read cleanly
    low = re.sub(r"^res facilities\s*-\s*", "", low)
    if low in specials:
        return specials[low]
    small = {"and", "of", "the", "for", "at", "in", "on", "de", "da"}
    out = []
    words = s.replace("/", " / ").split()
    for i, raw in enumerate(words):
        raw = raw.strip()
        if not raw:
            continue
        letters = re.sub(r"[^A-Za-z]", "", raw)
        lw = letters.lower()
        if lw in ACRONYMS:
            out.append(letters.upper())
        elif i > 0 and raw.lower() in small:
            out.append(raw.lower())
        elif re.fullmatch(r"[A-Za-z]\.", raw) or lw in {"jr", "sr"}:
            out.append((letters[:1] + "." if lw not in {"jr", "sr"} else letters[:1].upper() + letters[1:].lower() + ("." if raw.endswith(".") else "")))
        else:
            word = raw.lower()
            out.append(word[:1].upper() + word[1:])
    return " ".join(out)


def pretty_org(org: str) -> str | None:
    raw = org.strip()
    if raw.lower() in DROP_ORGS:
        return None
    if MAINT_RE.search(raw):
        return None
    segs = [s.strip() for s in raw.split("-") if s.strip()]
    while segs and CODE_RE.fullmatch(segs[0]):
        segs.pop(0)
    if not segs:
        return None
    return titleize(" - ".join(segs))


def year_of(text: str | None) -> int | None:
    if not text:
        return None
    m = re.search(r"(1[7-9]\d{2}|20\d{2})", text)
    return int(m.group(1)) if m else None


def houses_from(assignments: list[dict]) -> str | None:
    scored = []
    for a in assignments:
        name = pretty_org(a.get("org") or "")
        if not name:
            continue
        area = 0
        if m := re.search(r"([\d,]+)", a.get("area") or ""):
            area = int(m.group(1).replace(",", ""))
        scored.append((area, name))
    if not scored:
        # fall back to maintenance / leftover orgs if nothing else
        for a in assignments:
            org = (a.get("org") or "").strip()
            if org.lower() in DROP_ORGS:
                continue
            name = titleize(re.sub(r"^([A-Z0-9]{2,8}-)+", "", org))
            if name:
                scored.append((0, name))
    if not scored:
        return None
    scored.sort(reverse=True)
    # Prefer academic / named units over back-office assignments when both exist.
    back_office = re.compile(r"reprograph|procurement|busi services|general operating|field support", re.I)
    academic = [s for s in scored if not back_office.search(s[1])]
    if len(academic) >= 2:
        scored = academic
    # Keep the main occupants; cap at 5 names.
    names = []
    seen = set()
    for _, n in scored:
        k = n.lower()
        if k in seen:
            continue
        seen.add(k)
        names.append(n)
        if len(names) == 5:
            break
    if not names:
        return None
    if len(names) == 1:
        return names[0]
    if len(names) == 2:
        return f"{names[0]} and {names[1]}"
    return ", ".join(names[:-1]) + f", and {names[-1]}"


def article(phrase: str) -> str:
    return "an" if re.match(r"^[aeiou]", phrase, re.I) else "a"


def function_phrase(fn: str | None, houses: str | None, name: str) -> str:
    if houses and re.search(r"resident rooms", houses, re.I):
        return "residence hall"
    if re.search(r"dining hall|the diner|\bdiner\b", name, re.I):
        return "dining hall"
    if re.search(r"stadium|arena|coliseum|field house|xfinity center", name, re.I):
        return "athletics venue"
    if re.search(r"garage|parking", name, re.I):
        return "parking garage"
    if re.search(r"student union", name, re.I):
        return "student union"
    if re.search(r"recreation center", name, re.I):
        return "recreation center"
    return FUNCTION_PHRASE.get(fn or "", "campus building")


def summarize(display: str, fac: dict | None, landmark: dict | None, houses: str | None) -> str | None:
    """1–3 sentence summary. Prefer the landmark 'whatsInside' sentence, then Facilities facts."""
    parts: list[str] = []
    inside = (landmark or {}).get("whatsInside") or ""
    year = year_of((fac or {}).get("yearConstructed")) or (landmark or {}).get("yearBuilt")
    renov = year_of((fac or {}).get("yearRenovated"))
    if (landmark or {}).get("yearsRenovated") and not renov:
        yrs = landmark["yearsRenovated"]
        if yrs:
            renov = yrs[-1] if isinstance(yrs, list) else yrs
    fn = (fac or {}).get("function")
    kind = function_phrase(fn, houses, display)

    if inside:
        text = inside.strip()
        if text[-1] not in ".!?":
            text += "."
        # Avoid repeating the name if the source already starts with it.
        if not re.match(re.escape(display.split(",")[0]), text, re.I):
            parts.append(f"{display} {text[0].lower() + text[1:]}" if text[0].isupper() and not text.startswith(("A ", "An ", "The ")) else f"{display} is home to {text[0].lower() + text[1:]}")
            # The above can get clumsy. Simpler: lead with the name as a separate clause only when needed.
            # Re-do more carefully below.
        else:
            parts.append(text)
    # Rebuild first sentence more carefully.
    parts = []
    if inside:
        text = inside.strip()
        if text[-1] not in ".!?":
            text += "."
        # Landmark blurbs already describe the interior; introduce the building and year first.
        lead = f"{display} is {article(kind)} {kind} on the University of Maryland, College Park campus"
        if year:
            lead += f", constructed in {year}"
            if renov:
                lead += f" and renovated in {renov}"
        lead += "."
        # If the blurb is already a complete description, use it as sentence 1 and add year as sentence 2.
        if re.match(r"^(The |This )", text):
            parts.append(text)
            if year:
                y = f"It was constructed in {year}"
                if renov:
                    y += f" and renovated in {renov}"
                parts.append(y + ".")
        else:
            parts.append(lead)
            parts.append(text)
    elif fac:
        lead = f"{display} is {article(kind)} {kind} on the University of Maryland, College Park campus"
        if year:
            lead += f", constructed in {year}"
            if renov:
                lead += f" and renovated in {renov}"
        lead += "."
        parts.append(lead)
        if houses and "resident rooms" in houses.lower():
            parts.append("It contains resident rooms.")
        elif houses:
            parts.append(f"It houses {houses}.")
        elif fn == "Library":
            parts.append("The university lists its function as a library.")
    else:
        return None
    return " ".join(parts).strip()


def load_wikidata() -> dict[str, dict]:
    """Map lowercase label / Q-id -> {year, article, qid, floors}."""
    out: dict[str, dict] = {}
    for path in WIKIDATA_PATHS:
        if not path.exists():
            continue
        data = json.loads(path.read_text())
        for b in data.get("results", {}).get("bindings", []):
            qid = b["item"]["value"].split("/")[-1]
            label = b.get("itemLabel", {}).get("value") or qid
            year = year_of(b.get("inception", {}).get("value"))
            rec = {
                "qid": qid,
                "label": label,
                "year": year,
                "floors": year_of(b.get("floors", {}).get("value")) if False else (
                    int(float(b["floors"]["value"])) if b.get("floors") and re.match(r"^\d", b["floors"]["value"]) else None
                ),
                "article": b.get("article", {}).get("value"),
            }
            out[qid] = rec
            out[key(label)] = rec
    return out


def main() -> None:
    facilities = json.loads(FACILITIES_PATH.read_text())
    landmarks = json.loads((ROOT / "data/landmarks/landmarks.json").read_text())
    world = json.load(gzip.open(ROOT / "data/world/world.json.gz", "rt"))
    wikidata = load_wikidata()

    osm_visible = [b for b in world["buildings"] if not b.get("part") and not b.get("hidden")]
    osm_by_key: dict[str, list[dict]] = defaultdict(list)
    osm_by_name: dict[str, list[dict]] = defaultdict(list)
    for b in world["buildings"]:
        name = b.get("name")
        if not name:
            continue
        osm_by_name[name].append(b)
        # Prefer visible non-part footprints for automatic matching.
        if not b.get("part") and not b.get("hidden"):
            osm_by_key[key(name)].append(b)
    # If a name exists only as a hidden outline or as parts, still allow a match.
    for b in world["buildings"]:
        name = b.get("name")
        if not name:
            continue
        if key(name) not in osm_by_key:
            osm_by_key[key(name)].append(b)

    lm_by_osm: dict[str, dict] = {}
    lm_by_key: dict[str, dict] = {}
    for lm in landmarks:
        if lm.get("kind") == "building" or lm.get("whatsInside") or lm.get("yearBuilt"):
            for oid in lm.get("osmIds") or []:
                lm_by_osm[oid] = lm
            lm_by_key[key(lm["name"])] = lm
            for a in lm.get("aliases") or []:
                lm_by_key[key(a)] = lm

    def find_osm(fac: dict) -> list[dict]:
        # Off-campus extension / county offices share tokens with campus halls; skip them.
        if re.search(r"\b(county extension|extension building|extension office)\b", fac["name"], re.I):
            return []
        if fac["number"] in MANUAL:
            return osm_by_name.get(MANUAL[fac["number"]], [])
        k = key(fac["name"])
        if k in osm_by_key:
            return osm_by_key[k]
        # Unique distinctive-token overlap, only when two or more distinctive tokens agree.
        ft = set(k.split())
        if not ft:
            return []
        generic = {"hall", "house", "center", "centre", "library", "stadium", "garage", "parking",
                   "dining", "field", "lab", "laboratory", "annex", "complex", "facility", "services",
                   "science", "sciences", "engineering", "arts", "campus", "south", "north", "hill",
                   "east", "west", "water", "treatment", "shop", "storage"}
        scores: dict[str, tuple[int, list[dict]]] = {}
        for ok, blds in osm_by_key.items():
            ot = set(ok.split())
            inter = ft & ot
            distinctive = inter - generic
            if len(distinctive) < 2:
                continue
            sc = 2 * len(distinctive) + len(inter)
            scores[ok] = (sc, blds)
        if not scores:
            # A single rare token (e.g. "mckeldin", "tydings") may uniquely identify a building.
            unique = []
            distinctive = ft - generic
            for tok in distinctive:
                hits = [ok for ok in osm_by_key if tok in ok.split()]
                if len(hits) == 1:
                    unique.append(hits[0])
            unique = list(dict.fromkeys(unique))
            if len(unique) == 1:
                return osm_by_key[unique[0]]
            return []
        best = max(v[0] for v in scores.values())
        winners = [name for name, (sc, _) in scores.items() if sc == best]
        if len(winners) == 1 and best >= 4:
            return scores[winners[0]][1]
        return []

    # Map each OSM footprint to a facilities record (one fac can cover several same-name footprints).
    fac_for: dict[int, dict] = {}
    fac_exact: set[int] = set()
    matched_fac = 0
    for fac in facilities:
        hits = find_osm(fac)
        if not hits:
            continue
        matched_fac += 1
        exact = fac["number"] in MANUAL or key(fac["name"]) == key(hits[0].get("name") or "")
        for b in hits:
            if b["id"] in fac_exact and not exact:
                continue
            if b["id"] in fac_for and not exact:
                continue
            fac_for[b["id"]] = fac
            if exact:
                fac_exact.add(b["id"])

    records = []
    seen_osm: set[str] = set()

    def add_record(b: dict, fac: dict | None, lm: dict | None) -> None:
        osm_key = f"{b['osm']}/{b['id']}"
        if osm_key in seen_osm:
            return
        seen_osm.add(osm_key)
        display = (lm or {}).get("name") or b.get("name")
        if not display:
            return
        houses = houses_from((fac or {}).get("assignments") or [])
        # Prefer landmark whatsInside for houses when facilities didn't yield occupant names,
        # but keep facilities houses when present (departments).
        desc = summarize(display, fac, lm, houses)
        year = year_of((fac or {}).get("yearConstructed")) or (lm or {}).get("yearBuilt")
        renov = year_of((fac or {}).get("yearRenovated"))
        wd = None
        if b.get("wikidata") and b["wikidata"] in wikidata:
            wd = wikidata[b["wikidata"]]
        elif key(display) in wikidata:
            wd = wikidata[key(display)]
        if year is None and wd and wd.get("year"):
            year = wd["year"]
        sources = []
        fields_fac = []
        if fac:
            if year_of(fac.get("yearConstructed")):
                fields_fac.append("yearBuilt")
            if renov:
                fields_fac.append("yearRenovated")
            if houses:
                fields_fac.append("houses")
            if fac.get("function"):
                fields_fac.append("function")
            if desc:
                fields_fac.append("description")
            sources.append({
                "title": f"UMD Building Inventory • {fac['number']} {titleize(fac['name'])}",
                "url": fac["url"],
                "accessed": ACCESSED,
                "fields": fields_fac or ["inventory record"],
            })
        if lm:
            for s in lm.get("sources") or []:
                sources.append({
                    "title": s["title"],
                    "url": s["url"],
                    "accessed": s.get("accessed", ACCESSED),
                    "fields": s.get("fields") or [],
                })
        if wd and year and not year_of((fac or {}).get("yearConstructed")) and not (lm or {}).get("yearBuilt"):
            sources.append({
                "title": f"Wikidata • {wd['qid']} ({wd['label']})",
                "url": f"https://www.wikidata.org/wiki/{wd['qid']}",
                "accessed": ACCESSED,
                "fields": ["yearBuilt"],
            })
        if wd and wd.get("article") and (lm and lm.get("whatsInside") or desc) and any("wikipedia.org" in (s.get("url") or "") for s in ((lm or {}).get("sources") or [])):
            pass  # already cited via landmark sources
        rec = {
            "osm": osm_key,
            "name": display,
            "description": desc,
            "yearBuilt": year,
            "yearRenovated": renov,
            "houses": houses,
            "function": (fac or {}).get("function"),
            "architect": (lm or {}).get("architect"),
            "style": (lm or {}).get("style"),
            "umdBuildingNumber": (fac or {}).get("number") or (lm or {}).get("umdBuildingNumber"),
            "wikidata": b.get("wikidata") or (wd or {}).get("qid"),
            "sources": sources,
        }
        # Drop empty optional fields
        for k in list(rec):
            if rec[k] in (None, "", [], {}):
                del rec[k]
        if "description" in rec or "yearBuilt" in rec or "houses" in rec:
            records.append(rec)

    # Include hidden parent outlines and named parts so inspect lookup works when
    # the visible mesh is a part or the outline was replaced by rendered parts.
    osm_candidates = [
        b for b in world["buildings"]
        if b.get("name") and (not b.get("hidden") or b.get("name"))
    ]
    for b in osm_candidates:
        osm_key = f"{b['osm']}/{b['id']}"
        fac = fac_for.get(b["id"])
        if fac is None and b.get("name"):
            # Parts/hidden outlines often share the parent name; reuse a same-name match.
            for sib in osm_by_name.get(b["name"], []):
                if sib["id"] in fac_for:
                    fac = fac_for[sib["id"]]
                    break
        lm = lm_by_osm.get(osm_key) or (lm_by_key.get(key(b["name"])) if b.get("name") else None)
        if fac or (lm and (lm.get("whatsInside") or lm.get("yearBuilt") or lm.get("kind") == "building")):
            add_record(b, fac, lm)

    # Also emit records for landmark buildings whose OSM id is a hidden/part? already covered if visible.

    records.sort(key=lambda r: (r["name"], r["osm"]))
    with_desc = sum(1 for r in records if r.get("description"))
    with_year = sum(1 for r in records if r.get("yearBuilt"))
    with_houses = sum(1 for r in records if r.get("houses"))
    unique_names = len({r["name"] for r in records})

    out = {
        "accessed": ACCESSED,
        "sourceNote": (
            "Facts compiled from the UMD Facilities Building Inventory (pages accessed "
            f"{ACCESSED}), the project's landmark dataset, OpenStreetMap tags, and Wikidata. "
            "Descriptions are short summaries of those cited sources. Fields are omitted when a "
            "source does not give them. Financial figures from the inventory are not included."
        ),
        "buildings": records,
    }
    dest = ROOT / "data/buildings/facts.json"
    dest.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
    print(f"wrote {dest}  records={len(records)} unique_names={unique_names} "
          f"with_description={with_desc} with_year={with_year} with_houses={with_houses} "
          f"facilities_matched={matched_fac}")


if __name__ == "__main__":
    main()
