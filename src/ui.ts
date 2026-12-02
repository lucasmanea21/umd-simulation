import type { Building } from './world';
import type { LandmarkInfo, LandmarkMatch } from './landmarks';
import type { PhotoEntry } from './landmarks/photo';

const el = (tag: string, css: string, html = '') => { const e = document.createElement(tag); e.style.cssText = css; e.innerHTML = html; document.body.appendChild(e); return e; };
const clockLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export class UI {
  private panel = el('div', 'position:fixed;top:12px;right:12px;width:320px;max-width:85vw;max-height:88vh;overflow:auto;background:rgba(20,24,30,.88);color:#eef;font:13px/1.45 system-ui,sans-serif;padding:12px 14px;border-radius:8px;display:none;z-index:5');
  private help = el('div', 'position:fixed;inset:0;background:rgba(10,14,20,.78);color:#fff;font:15px/1.6 system-ui,sans-serif;display:none;z-index:8;align-items:center;justify-content:center;text-align:left');
  private start = el('div', 'position:fixed;inset:0;background:rgba(10,14,20,.55);color:#fff;font:16px/1.6 system-ui,sans-serif;display:none;z-index:7;align-items:center;justify-content:center;text-align:center;cursor:pointer');
  private loading = el('div', 'position:fixed;inset:0;background:#0d1520;color:#cfe;font:16px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;z-index:9', 'Loading campus data…');
  private cross = el('div', 'position:fixed;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 0 0 1px rgba(0,0,0,.5);z-index:4;pointer-events:none');
  private location = el('div', '');
  private fuel = el('div', '', '<span></span>');
  private fuelFill = this.fuel.firstElementChild as HTMLElement;
  private lastFuel = -1;
  private locationName = document.createElement('div');
  private locationTime = document.createElement('time');
  private locationMinute = NaN;
  private fps: HTMLElement | null = null;
  private frames = 0; private last = performance.now();
  onInspectClose?: () => void;
  constructor(showFps: boolean, debugFly: boolean) {
    this.location.dataset.walkLocation = '';
    this.location.append(this.locationName, this.locationTime);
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
      <b>T</b> teleport to one of the 32 landmarks (type to filter, ↑↓ Enter) · <b>M</b> minimap<br>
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
  /** Landmark metadata block: facts that carry a value, sources with the fields they back, Commons photo credits. */
  private landmarkHtml(info: LandmarkInfo): string {
    const l = info.match.landmark, a = (u: string, t: string) => /^https?:\/\//.test(u) ? `<a style="color:#8cf" target="_blank" rel="noopener" href="${esc(u)}">${esc(t)}</a>` : esc(t);
    const row = (k: string, v: string) => `<tr><td style="opacity:.65;padding-right:10px;vertical-align:top">${k}</td><td>${v}</td></tr>`;
    const chip = (t: string, bg = '#ffc857') => ` <span style="background:${bg};color:#222;border-radius:3px;padding:0 4px;font-size:11px">${t}</span>`;
    const rows = [
      l.yearBuilt != null ? row('Built', String(l.yearBuilt) + (l.yearsRenovated.length ? ` (renovated ${l.yearsRenovated.join(', ')})` : '')) : '',
      l.architect ? row('Architect', esc(l.architect)) : '', l.style ? row('Style', esc(l.style)) : '',
      l.umdBuildingNumber ? row('UMD bldg no.', esc(l.umdBuildingNumber)) : '',
      l.floors != null ? row('Floors', `${l.floors} <span style="opacity:.6">(OSM levels)</span>`) : '',
      l.whatsInside ? row('Inside', esc(l.whatsInside)) : '',
      l.notableFeatures.length ? row('Features', l.notableFeatures.map(esc).join('; ')) : '',
    ].join('');
    const srcs = l.sources.map((s) => `<li>${a(s.url, s.title)} <span style="opacity:.55">(${esc(s.fields.join(', '))}; accessed ${esc(s.accessed)})</span></li>`).join('');
    const photos = l.referencePhotos.map((p) => `<li>${a(p.pageUrl, p.title.replace(/^File:/, ''))} · ${esc(p.author)} · ${a(p.license.url, p.license.shortName)}</li>`).join('');
    return `<div style="margin:8px 0 4px;padding-top:6px;border-top:1px solid rgba(255,255,255,.2)"><b>Landmark</b> <span style="opacity:.7">(matched by ${info.match.method === 'osm-id' ? 'OSM id' : info.match.method})</span>${l.confidence === 'low' ? chip('low confidence') : ''}` +
      (info.match.nameMismatch ? `<div style="color:#ffc857;font-size:12px">OSM names this feature “${esc(info.match.nameMismatch)}”; matched by OSM id from the landmark dataset.</div>` : '') +
      `<table style="border-collapse:collapse;margin-top:4px">${rows}${row('Model', esc(info.model.note) + (info.model.kind === 'generic-extrusion' ? '' : chip('estimate')))}</table>` +
      (l.notes.length ? `<div style="font-size:12px;opacity:.8;margin-top:4px">${l.notes.map(esc).join('<br>')}</div>` : '') +
      `<details style="margin-top:4px"><summary style="cursor:pointer">Sources (${l.sources.length})</summary><ul style="margin:4px 0;padding-left:16px;font-size:12px">${srcs}</ul></details>` +
      `<details><summary style="cursor:pointer">Photo credits (${l.referencePhotos.length}, Wikimedia Commons)</summary><ul style="margin:4px 0;padding-left:16px;font-size:12px">${photos || '<li style="opacity:.7">No verified free-licence reference photo.</li>'}</ul></details></div>`;
  }
  /** Model provenance and exterior reference credits, appended to the building table. */
  showFacadeProvenance(b: Building, info?: { style: number; roof: string; parapet: boolean; hedge: boolean }, photo?: PhotoEntry | null) {
    const link = document.querySelector(`a[href="https://www.openstreetmap.org/${b.osm}/${b.id}"]`);
    const table = link?.closest('table') as HTMLTableElement | null; if (!table) return;
    const a = (u: string, t: string) => `<a style="color:#8cf" target="_blank" rel="noopener" href="${esc(u)}">${esc(t)}</a>`;
    const chip = (t: string, bg: string) => ` <span style="background:${bg};color:#222;border-radius:3px;padding:0 4px;font-size:11px">${t}</span>`;
    const add = (k: string, v: string) => { const r = table.insertRow(); r.insertCell().textContent = k; r.insertCell().innerHTML = v; r.cells[0].style.cssText = 'opacity:.65;padding-right:10px;vertical-align:top'; };
    if (photo) {
      add('Model provenance', chip('photo-matched', '#9be37d') + chip(photo.confidence + ' confidence', '#ffc857'));
      add('Seen in photos', photo.seen.map(esc).join('; '));
      add('Still estimated', photo.estimated.map(esc).join('; '));
      add('Photo sources', photo.photos.map((p) => `${a(p.pageUrl, p.title.replace(/^File:/, ''))} · ${esc(p.author.replace(/<[^>]+>/g, ''))} · ${p.licenseUrl ? a(p.licenseUrl, p.license) : esc(p.license)}`).join('<br>'));
    } else if (info) {
      const names = ['brick, traditional trim', 'brick, modern bands', 'precast panels', 'glass curtain wall', 'open parking structure', '', '', '', '', 'plain wall'];
      add('Model provenance', 'procedural (generic estimate)' + chip('procedural', '#ffc857'));
      add('Facade', `${esc(names[info.style] ?? 'styled')}; bays, floors, windows and doors are generated from the footprint and height${info.hedge ? '; foundation hedge is procedural' : ''}`);
      add('Roof', esc(info.roof) + (info.roof.includes('inferred') ? ' (inferred, not mapped)' : ''));
    }
  }
  private photoHtml(photo: PhotoEntry): string {
    const a = (u: string, t: string) => `<a style="color:#8cf" target="_blank" rel="noopener" href="${esc(u)}">${esc(t)}</a>`;
    return `<div style="margin:8px 0 4px;padding-top:6px;border-top:1px solid rgba(255,255,255,.2)"><b>Model provenance</b> <span style="background:#9be37d;color:#222;border-radius:3px;padding:0 4px;font-size:11px">photo-matched</span> <span style="background:#ffc857;color:#222;border-radius:3px;padding:0 4px;font-size:11px">${photo.confidence} confidence</span><div style="font-size:12px;margin-top:4px"><b>Seen in photos:</b> ${photo.seen.map(esc).join('; ')}<br><b>Still estimated:</b> ${photo.estimated.map(esc).join('; ')}</div><ul style="margin:4px 0;padding-left:16px;font-size:12px">${photo.photos.map((p) => `<li>${a(p.pageUrl, p.title.replace(/^File:/, ''))} · ${esc(p.author.replace(/<[^>]+>/g, ''))} · ${p.licenseUrl ? a(p.licenseUrl, p.license) : esc(p.license)}</li>`).join('')}</ul></div>`;
  }
  showProp(m: LandmarkMatch, label: string, hit?: { distance: number }, photo?: PhotoEntry | null) {
    const info: LandmarkInfo = { match: m, model: { kind: 'bespoke-arena-roof', note: label } };
    this.panelHtml(`<div style="font-size:16px;font-weight:600;margin-bottom:6px">${esc(m.landmark.name)}</div><div style="font-size:12px">${esc(label)} ${'<span style="background:#ffc857;color:#222;border-radius:3px;padding:0 4px;font-size:11px">estimate</span>'}</div>${hit ? `<div style="opacity:.7">Distance ${hit.distance.toFixed(0)} m</div>` : ''}` + (photo ? this.photoHtml(photo) : '') + this.landmarkHtml(info));
  }
  showDetail(it: { kind: string; label: string; id?: number; osm?: string; tags?: Record<string, string>; prov: string; notes: string[] }, distance?: number) {
    const row = (k: string, v: string) => `<tr><td style="opacity:.65;padding-right:10px;vertical-align:top">${k}</td><td>${v}</td></tr>`;
    const inferred = it.prov.startsWith('inferred');
    const chip = inferred ? ' <span style="background:#ffc857;color:#222;border-radius:3px;padding:0 4px;font-size:11px">' + esc(it.prov) + '</span>' : '';
    const tags = Object.entries(it.tags ?? {}).map(([k, v]) => `<code>${esc(k)}=${esc(String(v))}</code>`).join(' ');
    this.panelHtml(`<div style="font-size:16px;font-weight:600;margin-bottom:6px">${esc(it.label)}${chip}</div><table style="border-collapse:collapse">` +
      (it.id != null && it.osm ? row('OSM id', `<a style="color:#8cf" target="_blank" rel="noopener" href="https://www.openstreetmap.org/${it.osm}/${it.id}">${it.osm}/${it.id}</a>`) : row('OSM id', '<b style="color:#ffc857">none</b> (not a mapped feature)')) +
      row('Provenance', inferred ? 'inferred (' + esc(it.prov) + ')' : 'OSM survey data') +
      (tags ? row('Tags', tags) : '') + (distance != null ? row('Distance', distance.toFixed(0) + ' m') : '') +
      '</table>' + it.notes.map((n) => `<div style="font-size:12px;opacity:.8;margin-top:4px">${esc(n)}</div>`).join(''));
  }
  showInspect(b: Building | null, hit?: { distance: number }, lm?: LandmarkInfo | null) {
    if (!b) { this.panelHtml('<span style="opacity:.7">No building here.</span>'); return; }
    const inferred = b.heightSource === 'inferred:default', fromLm = b.heightSource.startsWith('landmark:');
    const lmUrl = fromLm ? b.heightSource.slice(9) : '';
    const src = b.heightSource === 'osm:height' ? 'OSM <code>height</code> tag' : b.heightSource === 'osm:levels' ? `OSM <code>building:levels</code> × 3.5 m${b.roofLevels ? ' + roof' : ''}` :
      fromLm ? `landmark dataset, value from <a style="color:#8cf" target="_blank" rel="noopener" href="${esc(lmUrl)}">${esc(lmUrl.replace(/^https?:\/\//, '').slice(0, 48))}</a>${b.heightBeforeLandmark ? ` <span style="opacity:.6">(was ${b.heightBeforeLandmark.height.toFixed(1)} m, ${esc(b.heightBeforeLandmark.source)})</span>` : ''}` :
      `<b style="color:#ffc857">inferred</b> (default${b.defaultNote ? ': ' + esc(b.defaultNote) : ''})`;
    const row = (k: string, v: string) => `<tr><td style="opacity:.65;padding-right:10px;vertical-align:top">${k}</td><td>${v}</td></tr>`;
    const url = `https://www.openstreetmap.org/${b.osm}/${b.id}`;
    const title = lm ? lm.match.landmark.name : b.name;
    this.panelHtml(`<div style="font-size:16px;font-weight:600;margin-bottom:6px">${title ? esc(title) : '<span style="opacity:.7">Unnamed building</span>'}</div><table style="border-collapse:collapse">` +
      row('OSM id', `<a style="color:#8cf" target="_blank" rel="noopener" href="${url}">${b.osm}/${b.id}</a>`) +
      row('Height', `${b.height.toFixed(1)} m${inferred ? ' <span style="background:#ffc857;color:#222;border-radius:3px;padding:0 4px;font-size:11px">inferred</span>' : ''}`) +
      row('Height source', src) +
      (b.levels != null ? row('Levels', String(b.levels) + (b.roofLevels ? ` (+${b.roofLevels} roof)` : '')) : '') +
      (b.minHeight ? row('Min height', b.minHeight + ' m (elevated part)') : '') +
      (b.ref ? row('UMD bldg no.', esc(b.ref)) : '') +
      (b.addr ? row('Address', esc(b.addr)) : '') +
      row('Type', esc(b.type) + (b.part ? ' (building:part)' : '')) +
      (b.inherited?.length ? row('Note', 'name/ref/address inherited from the enclosing building outline') : '') +
      (hit ? row('Distance', hit.distance.toFixed(0) + ' m') : '') + '</table>' + (lm ? this.landmarkHtml(lm) : ''));
  }
}
