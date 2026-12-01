import type { Building } from './world';

const el = (tag: string, css: string, html = '') => { const e = document.createElement(tag); e.style.cssText = css; e.innerHTML = html; document.body.appendChild(e); return e; };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export class UI {
  private panel = el('div', 'position:fixed;top:12px;right:12px;width:280px;max-width:80vw;background:rgba(20,24,30,.88);color:#eef;font:13px/1.45 system-ui,sans-serif;padding:12px 14px;border-radius:8px;display:none;z-index:5');
  private help = el('div', 'position:fixed;inset:0;background:rgba(10,14,20,.78);color:#fff;font:15px/1.6 system-ui,sans-serif;display:none;z-index:8;align-items:center;justify-content:center;text-align:left');
  private start = el('div', 'position:fixed;inset:0;background:rgba(10,14,20,.55);color:#fff;font:16px/1.6 system-ui,sans-serif;display:none;z-index:7;align-items:center;justify-content:center;text-align:center;cursor:pointer');
  private loading = el('div', 'position:fixed;inset:0;background:#0d1520;color:#cfe;font:16px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;z-index:9', 'Loading campus data…');
  private cross = el('div', 'position:fixed;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 0 0 1px rgba(0,0,0,.5);z-index:4;pointer-events:none');
  private fps: HTMLElement | null = null;
  private frames = 0; private last = performance.now();
  constructor(showFps: boolean) {
    this.help.innerHTML = `<div style="background:rgba(30,36,46,.95);padding:22px 30px;border-radius:10px;max-width:520px">
      <h2 style="margin:0 0 8px">UMD College Park – true-scale walk</h2>
      <b>Mouse</b> look (click to capture the pointer, <b>Esc</b> releases)<br><b>W A S D</b> / arrows walk (1.4 m/s) · <b>Shift</b> run (4 m/s)<br>
      <b>E</b> or <b>click</b> (while standing still) inspect the building under the crosshair<br><b>H</b> toggle this help<br>
      <small style="opacity:.75">Buildings come from OpenStreetMap; heights marked “inferred” are estimates. Terrain: USGS 3DEP.</small></div>`;
    this.start.innerHTML = `<div><div style="font-size:26px;font-weight:600">UMD College Park</div>Click to start · press <b>H</b> for help</div>`;
    if (showFps) this.fps = el('div', 'position:fixed;left:8px;top:8px;background:rgba(0,0,0,.6);color:#9f9;font:12px monospace;padding:3px 7px;border-radius:4px;z-index:6');
    addEventListener('keydown', (e) => { if (e.code === 'KeyH') this.help.style.display = this.help.style.display === 'flex' ? 'none' : 'flex'; });
  }
  ready(autostart: boolean) { this.loading.style.display = 'none'; if (!autostart) this.start.style.display = 'flex'; }
  failed(msg: string) { this.loading.innerHTML = 'Failed to load: ' + esc(msg); this.loading.style.color = '#f99'; }
  onStartClick(cb: () => void) { this.start.addEventListener('click', cb); }
  setLocked(l: boolean) { if (l) this.start.style.display = 'none'; }
  tick() {
    this.frames++; const t = performance.now();
    if (this.fps && t - this.last > 500) { this.fps.textContent = `${Math.round((this.frames * 1000) / (t - this.last))} fps`; this.frames = 0; this.last = t; }
  }
  hideInspect() { this.panel.style.display = 'none'; }
  showInspect(b: Building | null, hit?: { distance: number }) {
    if (!b) { this.panel.style.display = 'block'; this.panel.innerHTML = '<span style="opacity:.7">No building under the crosshair.</span>'; return; }
    const inferred = b.heightSource === 'inferred:default';
    const src = b.heightSource === 'osm:height' ? 'OSM <code>height</code> tag' : b.heightSource === 'osm:levels' ? `OSM <code>building:levels</code> × 3.5 m${b.roofLevels ? ' + roof' : ''}` : `<b style="color:#ffc857">inferred</b> (default${b.defaultNote ? ': ' + esc(b.defaultNote) : ''})`;
    const row = (k: string, v: string) => `<tr><td style="opacity:.65;padding-right:10px;vertical-align:top">${k}</td><td>${v}</td></tr>`;
    const url = `https://www.openstreetmap.org/${b.osm}/${b.id}`;
    this.panel.style.display = 'block';
    this.panel.innerHTML = `<div style="font-size:16px;font-weight:600;margin-bottom:6px">${b.name ? esc(b.name) : '<span style="opacity:.7">Unnamed building</span>'}</div><table style="border-collapse:collapse">` +
      row('OSM id', `<a style="color:#8cf" target="_blank" rel="noopener" href="${url}">${b.osm}/${b.id}</a>`) +
      row('Height', `${b.height.toFixed(1)} m${inferred ? ' <span style="background:#ffc857;color:#222;border-radius:3px;padding:0 4px;font-size:11px">inferred</span>' : ''}`) +
      row('Height source', src) +
      (b.levels != null ? row('Levels', String(b.levels) + (b.roofLevels ? ` (+${b.roofLevels} roof)` : '')) : '') +
      (b.minHeight ? row('Min height', b.minHeight + ' m (elevated part)') : '') +
      (b.ref ? row('UMD bldg no.', esc(b.ref)) : '') +
      (b.addr ? row('Address', esc(b.addr)) : '') +
      row('Type', esc(b.type) + (b.part ? ' (building:part)' : '')) +
      (b.inherited?.length ? row('Note', 'name/ref/address inherited from the enclosing building outline') : '') +
      (hit ? row('Distance', hit.distance.toFixed(0) + ' m') : '') + '</table>';
  }
}
