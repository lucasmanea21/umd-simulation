// Time-of-day density for NPCs, as functions of SimTime. Everything here is an ASSUMPTION (see SOURCES.md, NPC section):
// a UMD-like class grid and generic traffic peaks, not measured campus data. All functions return 0..1 of the tier cap.
import type { SimTime } from './clock';
import { solarPosition } from '../astro';

const MWF_STARTS = Array.from({ length: 12 }, (_, i) => 8 * 60 + i * 60);           // 8:00 .. 19:00, 50 min
const TUTH_STARTS = [480, 570, 660, 750, 840, 930, 1020, 1110];                     // 8:00 9:30 11:00 12:30 14:00 15:30 17:00 18:30, 75 min
/** Centres (minutes of day) of the class-change windows: midpoint between one class ending and the next starting. */
export function classChanges(weekday: number): number[] {
  if (weekday === 0 || weekday === 6) return [];
  const [starts, len] = weekday === 2 || weekday === 4 ? [TUTH_STARTS, 75] : [MWF_STARTS, 50];
  const out = [starts[0] - 5];                       // arrivals before the first block
  for (let i = 0; i < starts.length; i++) {
    const end = starts[i] + len, next = starts[i + 1];
    out.push(next === undefined ? end + 3 : (end + next) / 2);
  }
  return out;
}

const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Piecewise-linear lookup over [hour, value] knots (wraps at 24 h). */
function knots(h: number, k: [number, number][]) {
  for (let i = 0; i + 1 < k.length; i++) if (h >= k[i][0] && h <= k[i + 1][0]) {
    const t = (h - k[i][0]) / (k[i + 1][0] - k[i][0] || 1);
    return k[i][1] + (k[i + 1][1] - k[i][1]) * t;
  }
  return k[k.length - 1][1];
}

/** Background (between-change) share of walking students on a weekday. */
const WEEKDAY_BASE: [number, number][] = [[0, 0.1], [1, 0.04], [6, 0.04], [7.5, 0.2], [8, 0.32], [11.5, 0.32], [12.25, 0.5], [13.5, 0.36], [17, 0.3], [19, 0.24], [22, 0.14], [24, 0.1]];
const WEEKEND_BASE: [number, number][] = [[0, 0.08], [2, 0.03], [8, 0.03], [10, 0.08], [13, 0.18], [16, 0.18], [18, 0.12], [22, 0.08], [24, 0.08]];

export function studentDensity(t: Pick<SimTime, 'hours' | 'weekday'>): number {
  const h = t.hours, wd = t.weekday;
  if (wd === 0 || wd === 6) return knots(h, WEEKEND_BASE);
  const m = h * 60;
  let peak = 0;
  for (const c of classChanges(wd)) peak = Math.max(peak, Math.exp(-0.5 * ((m - c) / 6) ** 2)); // ±10 min crowd around each change
  const evening = 1 - smooth(18, 22, h) * 0.55;                                                   // later changes are smaller
  const base = knots(h, WEEKDAY_BASE);
  return Math.min(1, base + (1 - base) * peak * evening * 0.92);
}

const WEEKDAY_CARS: [number, number][] = [[0, 0.07], [5, 0.05], [6.5, 0.3], [7.5, 0.85], [8.25, 1], [9.5, 0.75], [10.5, 0.48], [15.5, 0.55], [16.5, 0.85], [17.25, 1], [18.5, 0.75], [20, 0.35], [22, 0.18], [24, 0.07]];
const WEEKEND_CARS: [number, number][] = [[0, 0.09], [5, 0.04], [9, 0.14], [12, 0.26], [15, 0.27], [19, 0.18], [24, 0.09]];
export function carDensity(t: Pick<SimTime, 'hours' | 'weekday'>): number {
  return knots(t.hours, t.weekday === 0 || t.weekday === 6 ? WEEKEND_CARS : WEEKDAY_CARS);
}
/** Buses per route: frequent weekday service, thinner evenings and weekends, none in the small hours. */
export function busesPerRoute(t: Pick<SimTime, 'hours' | 'weekday'>): number {
  const h = t.hours, we = t.weekday === 0 || t.weekday === 6;
  if (h < 6.5 || h >= 24) return h < 2 && !we ? 1 : 0;
  if (we) return h > 9 ? 1 : 0;
  return h < 20 ? 2 : 1;
}
/** Night factor for vehicle lights (0 day .. 1 night) from the sun's altitude at the simulated date (src/astro.ts):
 *  lamps are fully on below civil dusk (-6 deg) and off above +4 deg. */
export function nightFactor(t: Pick<SimTime, 'date'>): number {
  return 1 - smooth(-6, 4, solarPosition(t.date).altitude);
}
