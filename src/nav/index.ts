// Navigation: landmark teleport list (T), minimap (M), fly/noclip (F), deep links (?at=<landmark-id>, ?pos=x,z,yaw), touch fallback.
import type { Player } from '../player';
import type { World } from '../world';
import type { Landmarks } from '../landmarks';
import type { CollisionGrid } from '../buildings';
import { buildSpots, type Spot } from './spots';
import { Minimap } from './minimap';
import { installTouch, isTouchDevice } from './touch';

/** ?pos=x,z,yaw: local metres (x east, z south of McKeldin Mall centre); yaw in radians as player.yaw (0 faces north/-z, +π/2 faces west), or degrees with a "d" suffix (e.g. 90d). */
export function parsePos(v: string | null): { x: number; z: number; yaw: number } | null {
  if (!v) return null;
  const p = v.split(',').map((s) => s.trim()); if (p.length < 2 || p.length > 3) return null;
  const x = Number(p[0]), z = Number(p[1]); if (!p[0] || !p[1] || !Number.isFinite(x) || !Number.isFinite(z)) return null;
  let yaw = 0;
  if (p[2]) { const d = p[2].endsWith('d'); yaw = Number(d ? p[2].slice(0, -1) : p[2]); if (!Number.isFinite(yaw)) return null; if (d) yaw = (yaw * Math.PI) / 180; }
  return { x, z, yaw };
}

export class Nav {
  readonly spots: Spot[];
  readonly minimap: Minimap;
  private list: HTMLDivElement; private input: HTMLInputElement; private rows: HTMLDivElement;
  private shown: Spot[] = []; private sel = 0; open = false;
  private tag: HTMLDivElement;
  constructor(world: World, lm: Landmarks, grid: CollisionGrid, private player: Player, host: HTMLElement) {
    this.spots = buildSpots(world, lm, grid);
    this.minimap = new Minimap(world, (i) => lm.match.byBuilding.has(i));
    this.list = document.createElement('div');
    this.list.setAttribute('data-nav-list', ''); this.list.style.cssText = 'position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:340px;max-width:92vw;background:rgba(20,26,34,.96);color:#eef;font:13px/1.4 system-ui,sans-serif;border-radius:8px;padding:10px;z-index:9;display:none;box-shadow:0 4px 24px rgba(0,0,0,.5)';
    this.list.innerHTML = '<div style="font-weight:600;margin-bottom:6px">Go to landmark <span style="opacity:.6;font-weight:400">↑↓ Enter · Esc closes</span></div>';
    this.input = document.createElement('input'); this.input.type = 'text'; this.input.placeholder = 'type to filter…'; this.input.autocomplete = 'off'; this.input.spellcheck = false;
    this.input.style.cssText = 'width:100%;box-sizing:border-box;margin-bottom:6px;padding:4px 6px;background:#0f141a;color:#fff;border:1px solid #456;border-radius:4px;font:inherit';
    this.rows = document.createElement('div'); this.rows.style.cssText = 'max-height:56vh;overflow:auto';
    this.list.append(this.input, this.rows); document.body.appendChild(this.list);
    this.input.addEventListener('input', () => { this.sel = 0; this.render(); });
    this.input.addEventListener('keydown', (e) => this.onListKey(e));
    this.tag = document.createElement('div');
    this.tag.style.cssText = 'position:fixed;right:10px;bottom:30px;background:rgba(0,0,0,.55);color:#9df;font:12px system-ui,sans-serif;padding:3px 8px;border-radius:4px;z-index:5;display:none;pointer-events:none';
    document.body.appendChild(this.tag);
    addEventListener('keydown', (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      if (e.code === 'KeyT') { e.preventDefault(); this.setOpen(!this.open); }
      else if (e.code === 'KeyM') this.minimap.toggle();
      else if (e.code === 'KeyF') this.toggleFly();
    });
    if (isTouchDevice()) {
      installTouch(player, host);
      const note = document.createElement('div');
      note.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);max-width:90vw;background:rgba(20,26,34,.9);color:#fff;font:13px/1.4 system-ui,sans-serif;padding:8px 12px;border-radius:8px;z-index:9;text-align:center';
      note.textContent = 'Best on desktop with keyboard + mouse. Touch: drag the left half to walk, the right half to look.';
      document.body.appendChild(note); setTimeout(() => note.remove(), 9000);
    }
  }
  /** Spot lookup by landmark id. */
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
    if (at) { if (this.spot(at.trim().toLowerCase()) && this.teleport(at.trim().toLowerCase())) return 'at'; console.warn(`?at=${at}: unknown landmark id (press T for the list)`); }
    const p = parsePos(params.get('pos'));
    if (p) { this.player.spawn(p.x, p.z, p.yaw); return 'pos'; }
    if (params.get('pos')) console.warn('?pos= expects x,z[,yaw]');
    return null;
  }
  toggleFly() { const f = this.player.toggleFly(); this.tag.textContent = 'fly / noclip (F to exit) · Space up · C down'; this.tag.style.display = f ? 'block' : 'none'; return f; }
  setOpen(o: boolean) {
    this.open = o; this.list.style.display = o ? 'block' : 'none'; this.player.setBlocked(o);
    if (o) { try { document.exitPointerLock(); } catch { /* */ } this.input.value = ''; this.sel = 0; this.render(); this.input.focus(); }
    else this.input.blur();
  }
  private render() {
    const q = this.input.value.trim().toLowerCase();
    this.shown = this.spots.filter((s) => !q || s.name.toLowerCase().includes(q) || s.id.includes(q));
    this.sel = Math.min(this.sel, Math.max(0, this.shown.length - 1));
    this.rows.innerHTML = '';
    this.shown.forEach((s, i) => {
      const r = document.createElement('div'); r.textContent = s.name; r.title = s.id + (s.basis === 'approx-latlon' ? ' (position from the landmark dataset coordinate, no OSM match)' : '');
      r.style.cssText = `padding:3px 6px;border-radius:4px;cursor:pointer;${i === this.sel ? 'background:#35557a' : ''}`;
      r.addEventListener('mousedown', (e) => { e.preventDefault(); this.pick(s); });
      r.addEventListener('mousemove', () => { if (this.sel !== i) { this.sel = i; this.highlight(); } });
      this.rows.appendChild(r);
    });
    if (!this.shown.length) this.rows.innerHTML = '<div style="opacity:.7;padding:3px 6px">No match</div>';
  }
  private highlight() { Array.from(this.rows.children).forEach((c, i) => ((c as HTMLElement).style.background = i === this.sel ? '#35557a' : '')); (this.rows.children[this.sel] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' }); }
  private pick(s: Spot) { this.teleport(s.id); this.setOpen(false); }
  private onListKey(e: KeyboardEvent) {
    if (e.code === 'Escape') { this.setOpen(false); e.preventDefault(); }
    else if (e.code === 'ArrowDown') { this.sel = Math.min(this.shown.length - 1, this.sel + 1); this.highlight(); e.preventDefault(); }
    else if (e.code === 'ArrowUp') { this.sel = Math.max(0, this.sel - 1); this.highlight(); e.preventDefault(); }
    else if (e.code === 'Enter' && this.shown[this.sel]) { this.pick(this.shown[this.sel]); e.preventDefault(); }
  }
  update() { this.minimap.update(this.player.pos.x, this.player.pos.z, this.player.yaw); }
}
