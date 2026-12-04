// Navigation: Places teleport list (T), minimap (M), fly/noclip (F when ?fly=1), deep links (?at=<id>, ?pos=x,z,yaw).
import type { Player } from '../player';
import type { World } from '../world';
import type { Landmarks } from '../landmarks';
import type { CollisionGrid } from '../buildings';
import { buildSpots, uncoveredNamedBuildings, type Spot } from './spots';
import { placeMatches } from './places';
import { Minimap } from './minimap';

/** ?pos=x,z,yaw: local metres (x east, z south of McKeldin Mall centre); yaw in radians as player.yaw (0 faces north/-z, +π/2 faces west), or degrees with a "d" suffix (e.g. 90d). */
export function parsePos(v: string | null): { x: number; z: number; yaw: number } | null {
  if (!v) return null;
  const p = v.split(',').map((s) => s.trim()); if (p.length < 2 || p.length > 3) return null;
  const x = Number(p[0]), z = Number(p[1]); if (!p[0] || !p[1] || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  let yaw = 0;
  if (p[2]) { const d = p[2].endsWith('d'); yaw = Number(d ? p[2].slice(0, -1) : p[2]); if (!Number.isFinite(yaw)) return null; if (d) yaw = (yaw * Math.PI) / 180; }
  return { x, z, yaw };
}

export class Nav extends EventTarget {
  readonly spots: Spot[];
  readonly minimap: Minimap;
  /** Named buildings with a footprint that did not get a Places row (should be empty). */
  readonly missingNamed: { id: number; name: string }[];
  private list: HTMLDivElement; private input: HTMLInputElement; private rows: HTMLDivElement;
  private shown: Spot[] = []; private sel = 0; open = false;
  private tag: HTMLDivElement;
  constructor(world: World, lm: Landmarks, grid: CollisionGrid, private player: Player) {
    super();
    this.spots = buildSpots(world, lm, grid);
    this.missingNamed = uncoveredNamedBuildings(world, this.spots);
    this.minimap = new Minimap(world, (i) => lm.match.byBuilding.has(i));
    this.list = document.createElement('div');
    this.list.setAttribute('data-nav-list', ''); this.list.className = 'nav-list'; this.list.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:360px;max-width:92vw;z-index:9;display:none';
    this.list.innerHTML = '<div class="nav-list-title">Places <span data-nav-keys style="opacity:.6;font-weight:400">↑↓ Enter · Esc closes</span></div>';
    this.input = document.createElement('input'); this.input.type = 'text'; this.input.placeholder = 'Search buildings…'; this.input.autocomplete = 'off'; this.input.spellcheck = false;
    this.input.setAttribute('aria-label', 'Search places');
    this.input.className = 'nav-input'; this.input.style.cssText = 'width:100%;box-sizing:border-box;margin-bottom:6px;padding:6px 8px';
    this.rows = document.createElement('div'); this.rows.style.cssText = 'max-height:56vh;overflow:auto';
    this.rows.dataset.navRows = '';
    const close = document.createElement('button');
    close.type = 'button'; close.dataset.navClose = ''; close.textContent = '×';
    close.setAttribute('aria-label', 'Close places');
    close.addEventListener('click', () => this.setOpen(false));
    this.list.prepend(close);
    this.list.append(this.input, this.rows); document.body.appendChild(this.list);
    this.input.addEventListener('input', () => { this.sel = 0; this.render(); });
    this.input.addEventListener('keydown', (e) => this.onListKey(e));
    this.tag = document.createElement('div');
    this.tag.dataset.navFlyHint = '';
    this.tag.hidden = true;
    this.tag.textContent = 'fly / noclip (F to exit) · Space up · C down';
    this.tag.style.cssText = 'position:fixed;right:10px;bottom:30px;font:12px system-ui,sans-serif;padding:3px 8px;border-radius:4px;z-index:5;pointer-events:none';
    document.body.appendChild(this.tag);
    addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if (e.code === 'KeyT') { e.preventDefault(); this.setOpen(!this.open); }
      else if (e.code === 'KeyM') this.minimap.toggle();
      else if (e.code === 'KeyF' && !this.player.blocked) this.toggleFly();
    });

  }
  /** Spot lookup by place id. */
  spot(id: string) { return this.spots.find((s) => s.id === id); }
  teleport(id: string): boolean {
    const s = this.spot(id); if (!s) return false;
    this.player.spawn(s.x, s.z, s.yaw);
    const u = new URL(location.href); u.searchParams.set('at', id); u.searchParams.delete('pos');
    try { history.replaceState(null, '', u); } catch { /* sandboxed */ }
    return true;
  }
  /** Apply ?at= / ?pos= (at wins). Returns what was applied, or null. */
  applyParams(params: URLSearchParams): string | null {
    const at = params.get('at');
    if (at) { if (this.spot(at.trim().toLowerCase()) && this.teleport(at.trim().toLowerCase())) return 'at'; console.warn(`?at=${at}: unknown place id (press T for the list)`); }
    const p = parsePos(params.get('pos'));
    if (p) { this.player.spawn(p.x, p.z, p.yaw); return 'pos'; }
    if (params.get('pos')) console.warn('?pos= expects x,z[,yaw]');
    return null;
  }
  toggleFly() {
    const flying = this.player.toggleFly();
    this.tag.hidden = !flying;
    return flying;
  }
  setOpen(o: boolean, focus = true) {
    this.open = o; this.list.style.display = o ? 'block' : 'none'; this.player.setBlocked(o);
    if (o) { try { document.exitPointerLock(); } catch { /* */ } this.input.value = ''; this.sel = 0; this.render(); if (focus) this.input.focus(); }
    else this.input.blur();
  }
  private render() {
    const q = this.input.value.trim().toLowerCase();
    this.shown = this.spots.filter((s) => placeMatches(s.name, s.id, s.aliases, s.group, q));
    this.sel = Math.min(this.sel, Math.max(0, this.shown.length - 1));
    this.rows.innerHTML = '';
    let last = '';
    this.shown.forEach((s, i) => {
      if (s.group !== last) {
        last = s.group;
        const h = document.createElement('div');
        h.className = 'nav-group';
        h.textContent = s.group;
        this.rows.appendChild(h);
      }
      const r = document.createElement('div');
      r.textContent = s.name;
      r.title = [s.id, ...s.aliases.filter((a) => a.toLowerCase() !== s.name.toLowerCase())].join(' · ');
      r.className = 'nav-row' + (i === this.sel ? ' is-selected' : '');
      r.style.cursor = 'pointer';
      r.dataset.navRow = '';
      r.dataset.spotId = s.id;
      r.addEventListener('click', () => this.pick(s));
      r.addEventListener('mousemove', () => { if (this.sel !== i) { this.sel = i; this.highlight(); } });
      this.rows.appendChild(r);
    });
    if (!this.shown.length) this.rows.innerHTML = '<div class="nav-empty">No match</div>';
  }
  private highlight() {
    const rows = [...this.rows.querySelectorAll('.nav-row')];
    rows.forEach((c, i) => c.classList.toggle('is-selected', i === this.sel));
    (rows[this.sel] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' });
  }
  private pick(s: Spot) { this.teleport(s.id); this.setOpen(false); }
  private onListKey(e: KeyboardEvent) {
    if (e.code === 'Escape') { this.setOpen(false); e.preventDefault(); }
    else if (e.code === 'ArrowDown') { this.sel = Math.min(this.shown.length - 1, this.sel + 1); this.highlight(); e.preventDefault(); }
    else if (e.code === 'ArrowUp') { this.sel = Math.max(0, this.sel - 1); this.highlight(); e.preventDefault(); }
    else if (e.code === 'Enter' && this.shown[this.sel]) { this.pick(this.shown[this.sel]); e.preventDefault(); }
  }
  update() { this.minimap.update(this.player.pos.x, this.player.pos.z, this.player.yaw); }
}
