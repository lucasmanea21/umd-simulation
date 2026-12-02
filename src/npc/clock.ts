// Simulation clock for the NPC system. Implements the shared contract of src/clock.ts (owned by the lighting branch)
// so this file can later become `export * from '../clock'` without touching callers.
//   default            real current time in America/New_York (Intl, DST-aware)
//   ?t=HH:MM           override NY local clock time and freeze it
//   ?t=HH:MM&tick=1    start at that time and advance in real time
//   ?day=sun..sat      override the weekday (default: today's real NY weekday)
export interface SimTime { date: Date; hours: number; weekday: number; minutesOfDay: number; override: boolean }

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour12: false, weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });

function nyParts(ms: number) {
  let hour = 0, minute = 0, second = 0, weekday = 0;
  for (const p of fmt.formatToParts(new Date(ms))) {
    if (p.type === 'hour') hour = Number(p.value) % 24;
    else if (p.type === 'minute') minute = Number(p.value);
    else if (p.type === 'second') second = Number(p.value);
    else if (p.type === 'weekday') weekday = DAYS.indexOf(p.value.slice(0, 3).toLowerCase());
  }
  return { minutes: hour * 60 + minute + second / 60 + (ms % 1000) / 60000, weekday };
}

function parseParams(search: string) {
  const q = new URLSearchParams(search);
  const m = /^(\d{1,2}):(\d{2})$/.exec(q.get('t') ?? '');
  const t = m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null;
  const d = DAYS.indexOf((q.get('day') ?? '').slice(0, 3).toLowerCase());
  return { t, day: d >= 0 ? d : null, tick: q.get('tick') === '1' };
}

const params = parseParams(typeof location === 'undefined' ? '' : location.search);
const startMs = Date.now();

export function simTime(nowMs: number = Date.now()): SimTime {
  const real = nyParts(nowMs);
  let minutes = real.minutes, weekday = params.day ?? real.weekday;
  if (params.t !== null) {
    minutes = params.t + (params.tick ? (nowMs - startMs) / 60000 : 0);
    const days = Math.floor(minutes / 1440);
    minutes -= days * 1440;
    weekday = (((params.day ?? nyParts(startMs).weekday) + days) % 7 + 7) % 7;
  }
  const date = new Date(nowMs + (minutes - real.minutes) * 60000);
  return { date, hours: minutes / 60, weekday, minutesOfDay: minutes, override: params.t !== null || params.day !== null };
}
