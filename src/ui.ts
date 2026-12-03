import type { Building } from './world';
import type { LandmarkInfo, LandmarkMatch } from './landmarks';
import type { PhotoEntry } from './landmarks/photo';
import { buildingFact, type BuildingFact } from './buildings/facts';

const el = (tag: string, css: string, html = '') => { const e = document.createElement(tag); e.style.cssText = css; e.innerHTML = html; document.body.appendChild(e); return e; };
const clockLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export class UI {
  private panel = el('div', 'position:fixed;top:242px;right:12px;width:320px;max-width:85vw;max-height:calc(100vh - 254px);overflow:auto;background:rgba(20,24,30,.88);color:#eef;font:13px/1.45 system-ui,sans-serif;padding:12px 14px;border-radius:8px;display:none;z-index:5');
  private help = el('div', 'position:fixed;inset:0;background:rgba(10,14,20,.78);color:#fff;font:15px/1.6 system-ui,sans-serif;display:none;z-index:8;align-items:center;justify-content:center;text-align:left');
  private start = el('div', 'position:fixed;inset:0;background:rgba(10,14,20,.55);color:#fff;font:16px/1.6 system-ui,sans-serif;display:none;z-index:7;align-items:center;justify-content:center;text-align:center;cursor:pointer');
  private loading = el('div', 'position:fixed;inset:0;background:#0d1520;color:#cfe;font:16px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;z-index:9', 'Loading campus data…');
  private cross = el('div', 'position:fixed;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 0 0 1px rgba(0,0,0,.5);z-index:4;pointer-events:none');
  private location = el('div', '');
  private hint = el('div', '');
  private fuel = el('div', '', '<span></span>');
  private fuelFill = this.fuel.firstElementChild as HTMLElement;
  private lastFuel = -1;
  private locationName = document.createElement('div');
  private locationTime = document.createElement('time');
  private locationPlace = document.createElement('div');
  private locationMinute = NaN;
  private fps: HTMLElement | null = null;
  private frames = 0; private last = performance.now();
  onInspectClose?: () => void;
  constructor(showFps: boolean, debugFly: boolean) {
    this.location.dataset.walkLocation = '';
    this.locationName.dataset.walkName = '';
    this.locationPlace.textContent = 'College Park, MD';
    this.locationPlace.dataset.walkPlace = '';
    this.location.append(this.locationName, this.locationTime, this.locationPlace);
    this.hint.dataset.walkHint = '';
    this.hint.textContent = 'WASD move · Shift run · Space jetpack · Enter chat · V camera · M map';
    this.panel.dataset.inspectPanel = '';
    this.cross.dataset.walkCrosshair = '';
    this.help.dataset.walkHelp = '';
    this.fuel.dataset.jetFuel = '';
    this.fuel.hidden = true;
    this.fuel.setAttribute('role', 'meter');
    this.fuel.setAttribute('aria-label', 'Jet fuel');
    this.fuel.setAttribute('aria-valuemin', '0');
    this.fuel.setAttribute('aria-valuemax', '100');
    this.panel.addEventListener('click', event => {
      if ((event.target as HTMLElement).closest('[data-inspect-close]')) {
        this.hideInspect();
        this.onInspectClose?.();
      }
    });
    this.help.innerHTML = `<div style="background:rgba(30,36,46,.95);padding:22px 30px;border-radius:10px;max-width:520px">
      <h2 style="margin:0 0 8px">UMD College Park – true-scale walk</h2>
      <b>Mouse</b> look (click to capture the pointer, <b>Esc</b> releases)<br><b>W A S D</b> / arrows walk (5.5 m/s) · <b>Shift</b> run (14 m/s)<br>
      <b>E</b> or <b>click</b> (while standing still) inspect the building under the crosshair<br>
      <b>T</b> teleport to one of the 32 landmarks (type to filter, ↑↓ Enter) · <b>M</b> toggle minimap<br>
      <b>Space</b> jetpack · <b>V</b> switch camera · <b>H</b> toggle this help<br>
      ${debugFly ? '<b>F</b> fly/noclip at 30 m/s (Space up, C down, Shift 90 m/s)<br>' : ''}
      <small style="opacity:.75">URL: <code>?at=&lt;landmark-id&gt;</code> · <code>?pos=x,z,yaw</code> · <code>?q=low|med|high</code> · <code>?fps=1</code></small><br>
      <small style="opacity:.75">Buildings come from OpenStreetMap; heights marked “inferred” are estimates. Terrain: USGS 3DEP.</small></div>`;
    this.start.innerHTML = `<div><div style="font-size:26px;font-weight:600">UMD College Park</div>Click to start · press <b>H</b> for help</div>`;
    if (showFps) this.fps = el('div', 'position:fixed;right:8px;bottom:58px;background:rgba(0,0,0,.6);color:#9f9;font:12px monospace;padding:3px 7px;border-radius:4px;z-index:6');
    if (this.fps) this.fps.dataset.walkFps = '';
    addEventListener('keydown', (e) => { if (e.code === 'KeyH' && (e.target as HTMLElement | null)?.tagName !== 'INPUT') this.help.style.display = this.help.style.display === 'flex' ? 'none' : 'flex'; });
  }
  ready(autostart: boolean) { this.loading.style.display = 'none'; if (!autostart) this.start.style.display = 'flex'; }
  setJetFuel(fuel: number, visible: boolean) {
    if (this.fuel.hidden === visible) this.fuel.hidden = !visible;
    if (fuel === this.lastFuel) return;
    this.lastFuel = fuel;
    this.fuelFill.style.transform = `scaleX(${fuel})`;
    this.fuel.setAttribute('aria-valuenow', String(Math.round(fuel * 100)));
  }
  setLocation(name: string, date: Date) {
    if (this.locationName.textContent !== name) this.locationName.textContent = name;
    const minute = Math.floor(date.getTime() / 60_000);
    if (minute !== this.locationMinute) {
      this.locationMinute = minute;
      const text = clockLabel.format(date);
      if (this.locationTime.textContent !== text) this.locationTime.textContent = text;
    }
  }
  progress(msg: string) { this.loading.textContent = msg; }
  /** Clear text when WebGL cannot be created (nothing else can render). */
  noWebGL() {
    this.loading.style.display = 'flex'; this.loading.style.color = '#fcc'; this.loading.style.textAlign = 'center'; this.loading.style.padding = '24px';
    this.loading.innerHTML = '<div><b>WebGL is not available in this browser, so the 3D campus cannot be shown.</b><br>Enable hardware acceleration / WebGL in your browser settings, update your graphics drivers, or try a recent Chrome, Edge, Firefox or Safari on a desktop.</div>';
  }
  failed(msg: string) { this.loading.innerHTML = 'Failed to load: ' + esc(msg); this.loading.style.color = '#f99'; }
  onStartClick(cb: () => void) { this.start.addEventListener('click', cb); }
  setLocked(l: boolean) { if (l) this.start.style.display = 'none'; }
  tick() {
    this.frames++; const t = performance.now();
    if (this.fps && t - this.last > 500) { this.fps.textContent = `${Math.round((this.frames * 1000) / (t - this.last))} fps`; this.frames = 0; this.last = t; }
  }
  hideInspect() { this.panel.style.display = 'none'; }
  private panelHtml(body: string) { this.panel.style.display = 'block'; this.panel.innerHTML = '<button type="button" data-inspect-close aria-label="Close inspection">×</button>' + body; }
  private link(url: string, label: string): string {
    return /^https?:\/\//.test(url) ? `<a style="color:#8cf" target="_blank" rel="noopener" href="${esc(url)}">${esc(label)}</a>` : esc(label);
  }
  private factRow(label: string, value: string): string {
    return `<tr><th>${esc(label)}</th><td>${value}</td></tr>`;
  }
  /** Height and floors only when mapped or cited, never an inferred default. */
  private knownSize(b: Building, floors?: number | null): string | undefined {
    const mapped = b.heightSource.startsWith('osm:') || b.heightSource.startsWith('landmark:');
    const levels = b.levels ?? floors ?? undefined;
    const bits: string[] = [];
    if (mapped) bits.push(`${b.height >= 10 ? b.height.toFixed(0) : b.height.toFixed(1)} m`);
    if (levels != null && (mapped || b.levels != null)) bits.push(`${levels} floor${levels === 1 ? '' : 's'}`);
    return bits.length ? bits.join(' · ') : undefined;
  }
  private typeLabel(b: Building, fact?: BuildingFact): string | undefined {
    const fn = fact?.function;
    if (fn === 'Library') return 'Library';
    if (fn === 'Administrative') return 'Administrative building';
    if (fn === 'Academic - General Purpose' || fn === 'Academic - Special') return 'Academic building';
    const t = b.type;
    const labels: Record<string, string> = {
      university: 'University building', dormitory: 'Residence hall', apartments: 'Apartments',
      stadium: 'Stadium', garage: 'Parking garage', office: 'Office', retail: 'Retail',
      public: 'Public building', shed: 'Shed', barn: 'Barn', greenhouse: 'Greenhouse',
      shelter: 'Shelter', service: 'Service building',
    };
    return labels[t];
  }
  private sourcesList(items: { title: string; url?: string; note?: string }[]): string {
    const lis = items.map((s) => {
      const title = s.url ? this.link(s.url, s.title) : esc(s.title);
      const note = s.note ? ` <span style="opacity:.55">${esc(s.note)}</span>` : '';
      return `<li>${title}${note}</li>`;
    }).join('');
    return `<details data-inspect-sources><summary>Sources</summary><ul>${lis}</ul></details>`;
  }
  private sourcesFrom(b: Building, fact?: BuildingFact, lm?: LandmarkInfo | null, extra: { title: string; url?: string; note?: string }[] = []): string {
    const items: { title: string; url?: string; note?: string }[] = [];
    const seen = new Set<string>();
    const add = (title: string, url?: string, note?: string) => {
      const k = (url || title).toLowerCase();
      if (seen.has(k)) return;
      seen.add(k);
      items.push({ title, url, note });
    };
    for (const s of fact?.sources ?? []) {
      const fields = s.fields?.length ? `${s.fields.join(', ')}; accessed ${s.accessed}` : `accessed ${s.accessed}`;
      add(s.title, s.url, `(${fields})`);
    }
    if (lm) for (const s of lm.match.landmark.sources) {
      add(s.title, s.url, `(${s.fields.join(', ')}; accessed ${s.accessed})`);
    }
    add(`OpenStreetMap · ${b.osm}/${b.id}`, `https://www.openstreetmap.org/${b.osm}/${b.id}`, '(footprint' + (b.addr ? ', address' : '') + (b.heightSource.startsWith('osm:') ? ', height and floors' : '') + ')');
    if (b.wikidata) add(`Wikidata · ${b.wikidata}`, `https://www.wikidata.org/wiki/${b.wikidata}`);
    for (const s of extra) add(s.title, s.url, s.note);
    if (lm) {
      for (const p of lm.match.landmark.referencePhotos) {
        add(p.title.replace(/^File:/, ''), p.pageUrl, `· ${p.author} · ${p.license.shortName}`);
      }
      if (lm.model.note) add(`Model: ${lm.model.note}${lm.model.kind === 'generic-extrusion' ? '' : ' (estimate)'}`);
    }
    return this.sourcesList(items);
  }
  /** Append a sourced or provenance line to the open inspect card's Sources list. */
  private appendSource(html: string) {
    const list = this.panel.querySelector('[data-inspect-sources] ul');
    if (list) list.insertAdjacentHTML('beforeend', html);
    else this.panel.insertAdjacentHTML('beforeend', this.sourcesList([{ title: html }]));
  }
  /** Model provenance and exterior reference credits, filed under Sources. */
  showFacadeProvenance(b: Building, info?: { style: number; roof: string; parapet: boolean; hedge: boolean }, photo?: PhotoEntry | null) {
    const a = (u: string, t: string) => this.link(u, t);
    if (photo) {
      const credits = photo.photos.map((p) => `<li>${a(p.pageUrl, p.title.replace(/^File:/, ''))} · ${esc(p.author.replace(/<[^>]+>/g, ''))} · ${p.licenseUrl ? a(p.licenseUrl, p.license) : esc(p.license)}</li>`).join('');
      const notes: string[] = [];
      if (photo.seen.length) notes.push(`Seen in photos: ${photo.seen.join('; ')}`);
      if (photo.estimated.length) notes.push(`Still estimated: ${photo.estimated.join('; ')}`);
      this.appendSource(`<li>Model: photo-matched (${esc(photo.confidence)} confidence)${notes.length ? ` — ${esc(notes.join(' · '))}` : ''}</li>${credits}`);
    } else if (info) {
      const names = ['brick, traditional trim', 'brick, modern bands', 'precast panels', 'glass curtain wall', 'open parking structure', '', '', '', '', 'plain wall'];
      const facade = names[info.style] ?? 'styled';
      this.appendSource(`<li>Model: procedural (generic estimate) — ${esc(facade)}; bays, floors, windows and doors are generated from the footprint and height${info.hedge ? '; foundation hedge is procedural' : ''}. Roof: ${esc(info.roof)}${info.roof.includes('inferred') ? ' (inferred, not mapped)' : ''}.</li>`);
    }
  }
  private photoHtml(photo: PhotoEntry): string {
    const a = (u: string, t: string) => this.link(u, t);
    const credits = photo.photos.map((p) => `<li>${a(p.pageUrl, p.title.replace(/^File:/, ''))} · ${esc(p.author.replace(/<[^>]+>/g, ''))} · ${p.licenseUrl ? a(p.licenseUrl, p.license) : esc(p.license)}</li>`).join('');
    return `<details data-inspect-sources><summary>Sources</summary><ul><li>Model: photo-matched (${esc(photo.confidence)} confidence)</li>${credits}</ul></details>`;
  }
  showProp(m: LandmarkMatch, label: string, hit?: { distance: number }, photo?: PhotoEntry | null) {
    const l = m.landmark;
    const rows = [
      l.yearBuilt != null ? this.factRow('Year built', String(l.yearBuilt)) : '',
    ].join('');
    const sources: { title: string; url?: string; note?: string }[] = l.sources.map((s) => ({ title: s.title, url: s.url, note: `(${s.fields.join(', ')}; accessed ${s.accessed})` }));
    for (const p of l.referencePhotos) sources.push({ title: p.title.replace(/^File:/, ''), url: p.pageUrl, note: `· ${p.author} · ${p.license.shortName}` });
    if (photo) {
      for (const p of photo.photos) sources.push({ title: p.title.replace(/^File:/, ''), url: p.pageUrl, note: `· ${p.author.replace(/<[^>]+>/g, '')} · ${p.license}` });
      sources.push({ title: `Model: photo-matched (${photo.confidence} confidence) (estimate)` });
    } else {
      sources.push({ title: `${label} (estimate)` });
    }
    this.panelHtml(
      `<div class="inspect-name">${esc(l.name)}</div>` +
      (label ? `<p class="inspect-desc">${esc(label)}</p>` : '') +
      (rows ? `<table class="inspect-facts">${rows}</table>` : '') +
      this.sourcesList(sources),
    );
  }
  showDetail(it: { kind: string; label: string; id?: number; osm?: string; tags?: Record<string, string>; prov: string; notes: string[] }, distance?: number) {
    const inferred = it.prov.startsWith('inferred');
    const rows = [
      it.id != null && it.osm
        ? this.factRow('OpenStreetMap', this.link(`https://www.openstreetmap.org/${it.osm}/${it.id}`, `${it.osm}/${it.id}`))
        : this.factRow('OSM id', 'none'),
    ].join('');
    const sources: { title: string; url?: string; note?: string }[] = [];
    if (it.id != null && it.osm) sources.push({ title: `OpenStreetMap · ${it.osm}/${it.id}`, url: `https://www.openstreetmap.org/${it.osm}/${it.id}`, note: '(OSM survey data)' });
    else sources.push({ title: 'Not a mapped OpenStreetMap feature' });
    sources.push({ title: `Provenance: ${it.prov}` });
    this.panelHtml(
      `<div class="inspect-name">${esc(it.label)}</div>` +
      (it.notes.length ? `<p class="inspect-desc">${it.notes.map(esc).join(' ')}</p>` : '') +
      `<table class="inspect-facts">${rows}</table>` +
      this.sourcesList(sources),
    );
    void distance;
    void inferred;
  }
  showInspect(b: Building | null, hit?: { distance: number }, lm?: LandmarkInfo | null, parent?: Building | null) {
    if (!b) { this.panelHtml('<span style="opacity:.7">No building here.</span>'); return; }
    const fact = buildingFact(b, parent);
    const l = lm?.match.landmark;
    const title = l?.name ?? fact?.name ?? b.name;
    const desc = fact?.description;
    const year = fact?.yearBuilt ?? l?.yearBuilt;
    const renov = fact?.yearRenovated ?? (l?.yearsRenovated.length ? l.yearsRenovated[l.yearsRenovated.length - 1] : undefined);
    const houses = fact?.houses ?? l?.whatsInside;
    const addr = b.addr;
    const size = this.knownSize(b, l?.floors);
    const architect = fact?.architect ?? l?.architect;
    const type = this.typeLabel(b, fact);
    const rows = [
      year != null ? this.factRow('Year built', String(year) + (renov != null ? ` (renovated ${renov})` : '')) : '',
      houses ? this.factRow('Houses', esc(houses)) : '',
      addr ? this.factRow('Address', esc(addr)) : '',
      size ? this.factRow('Height', esc(size)) : '',
      architect ? this.factRow('Architect', esc(architect)) : '',
      !desc && type ? this.factRow('Type', esc(type)) : '',
    ].join('');
    const body =
      `<div class="inspect-name">${title ? esc(title) : '<span style="opacity:.7">Unnamed building</span>'}</div>` +
      (desc ? `<p class="inspect-desc">${esc(desc)}</p><p class="inspect-summary-note">Summary of the sources below.</p>` : '') +
      (rows ? `<table class="inspect-facts">${rows}</table>` : '') +
      this.sourcesFrom(b, fact, lm);
    this.panelHtml(body);
    void hit;
  }
}
