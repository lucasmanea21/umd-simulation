export interface SimTime {
  date: Date;
  hours: number; // fractional local hour in America/New_York
  weekday: number; // 0 = Sun, 6 = Sat in America/New_York
  minutesOfDay: number;
  override: boolean;
}

const zone = 'America/New_York';
const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const formatter = new Intl.DateTimeFormat('en-US', {
  timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'short',
  hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23',
});
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const requestedTime = /^(\d{2}):(\d{2})$/.exec(params.get('t') ?? '');
const hour = Number(requestedTime?.[1]), minute = Number(requestedTime?.[2]);
const hasTime = hour < 24 && minute < 60;
const weekday = weekdays.indexOf((params.get('day') ?? '').toLowerCase());
const tick = params.get('tick') === '1';
const override = hasTime || weekday >= 0;
const dayMs = 86_400_000;
let anchor: { real: number; simulated: number } | undefined;

function localParts(ms: number) {
  const parts = Object.fromEntries(formatter.formatToParts(ms).map(({ type, value }) => [type, value]));
  return {
    day: Date.UTC(+parts.year, +parts.month - 1, +parts.day),
    time: (+parts.hour * 3600 + +parts.minute * 60 + +parts.second) * 1000 + ((ms % 1000) + 1000) % 1000,
    weekday: weekdays.indexOf(parts.weekday.toLowerCase()),
  };
}

function localAsUtc(ms: number) {
  const local = localParts(ms);
  return local.day + local.time;
}

function resolveWallTime(wall: number) {
  const earlier = wall - (localAsUtc(wall - dayMs) - (wall - dayMs));
  const later = wall - (localAsUtc(wall + dayMs) - (wall + dayMs));
  // Choose the earlier occurrence in a fall fold, or advance through a spring gap.
  if (localAsUtc(earlier) === wall) return Math.min(earlier, localAsUtc(later) === wall ? later : earlier);
  return localAsUtc(later) === wall ? later : Math.max(earlier, later);
}

export function simTime(nowMs = Date.now()): SimTime {
  let ms = nowMs;
  if (override) {
    if (!hasTime || !anchor) {
      const local = localParts(nowMs);
      const day = local.day + (weekday < 0 ? 0 : weekday - local.weekday) * dayMs;
      const wall = day + (hasTime ? (hour * 60 + minute) * 60_000 : local.time);
      ms = !hasTime && day === local.day ? nowMs : resolveWallTime(wall);
      if (hasTime) anchor = { real: nowMs, simulated: ms };
    }
    if (anchor) ms = anchor.simulated + (tick ? nowMs - anchor.real : 0);
  }
  const local = localParts(ms);
  const minutesOfDay = local.time / 60_000;
  return { date: new Date(ms), hours: minutesOfDay / 60, weekday: local.weekday, minutesOfDay, override };
}
