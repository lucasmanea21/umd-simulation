// Basic touch controls: drag on the left half of the screen to walk (up = forward), drag on the right half to look.
import type { Player } from '../player';

export const isTouchDevice = () => (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;

export function installTouch(player: Player, host: HTMLElement) {
  const act = new Map<number, { side: 'move' | 'look'; x: number; y: number; ox: number; oy: number }>();
  const opts = { passive: false } as AddEventListenerOptions;
  const sync = () => { let f = 0, s = 0; for (const t of act.values()) if (t.side === 'move') { f = Math.max(-1, Math.min(1, (t.oy - t.y) / 50)); s = Math.max(-1, Math.min(1, (t.x - t.ox) / 50)); } player.touchFwd = f; player.touchStrafe = s; };
  host.addEventListener('touchstart', (e) => { e.preventDefault(); for (const t of Array.from(e.changedTouches)) act.set(t.identifier, { side: t.clientX < innerWidth / 2 ? 'move' : 'look', x: t.clientX, y: t.clientY, ox: t.clientX, oy: t.clientY }); sync(); }, opts);
  host.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) { const a = act.get(t.identifier); if (!a) continue; if (a.side === 'look') player.look(-(t.clientX - a.x) * 0.005, -(t.clientY - a.y) * 0.005); a.x = t.clientX; a.y = t.clientY; }
    sync();
  }, opts);
  const end = (e: TouchEvent) => { for (const t of Array.from(e.changedTouches)) act.delete(t.identifier); sync(); };
  host.addEventListener('touchend', end); host.addEventListener('touchcancel', end);
}
