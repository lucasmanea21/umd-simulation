// College Park geometric positions. Angles returned in degrees, azimuth clockwise from north.
const rad = Math.PI / 180;
const latitude = 38.986 * rad;
const longitude = -76.943;
const sin = (d: number) => Math.sin(d * rad);
const cos = (d: number) => Math.cos(d * rad);
const wrap = (d: number) => ((d % 360) + 360) % 360;

function horizontal(hourAngle: number, declination: number, distance?: number) {
  const [sh, ch] = [Math.sin(hourAngle), Math.cos(hourAngle)];
  const [sd, cd] = [Math.sin(declination), Math.cos(declination)];
  const [sl, cl] = [Math.sin(latitude), Math.cos(latitude)];
  // The world projection uses east +X and south +Z.
  const x = -cd * sh;
  const y = sl * sd + cl * cd * ch - (distance ? 1 / distance : 0);
  const z = sl * cd * ch - cl * sd;
  const length = Math.hypot(x, y, z);
  return {
    altitude: Math.atan2(y, Math.hypot(x, z)) / rad,
    azimuth: wrap(Math.atan2(x, -z) / rad),
    direction: [x / length, y / length, z / length] as const,
  };
}

export function solarPosition(date: Date) {
  // Julian centuries from J2000, then NOAA/Meeus apparent longitude and equation of time.
  const days = date.getTime() / 86_400_000 - 10957.5;
  const t = days / 36525;
  const meanLongitude = wrap(280.46646 + t * (36000.76983 + t * 0.0003032));
  const meanAnomaly = wrap(357.52911 + t * (35999.05029 - t * 0.0001537));
  const eccentricity = 0.016708634 - t * (0.000042037 + t * 0.0000001267);
  const center = sin(meanAnomaly) * (1.914602 - t * (0.004817 + t * 0.000014))
    + sin(2 * meanAnomaly) * (0.019993 - t * 0.000101) + sin(3 * meanAnomaly) * 0.000289;
  const node = 125.04 - 1934.136 * t;
  const apparentLongitude = meanLongitude + center - 0.00569 - 0.00478 * sin(node);
  const obliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60
    + 0.00256 * cos(node);
  const declination = Math.asin(sin(obliquity) * sin(apparentLongitude));
  const y = Math.tan(obliquity * rad / 2) ** 2;
  const equationOfTime = 4 / rad * (
    y * sin(2 * meanLongitude) - 2 * eccentricity * sin(meanAnomaly)
    + 4 * eccentricity * y * sin(meanAnomaly) * cos(2 * meanLongitude)
    - 0.5 * y * y * sin(4 * meanLongitude) - 1.25 * eccentricity ** 2 * sin(2 * meanAnomaly)
  );
  const utcMinutes = (date.getTime() % 86_400_000) / 60_000;
  const hourAngle = wrap(utcMinutes / 4 + longitude + equationOfTime / 4 - 180) * rad;
  return { ...horizontal(hourAngle, declination), eclipticLongitude: apparentLongitude, obliquity };
}

export function lunarPosition(date: Date, sun = solarPosition(date)) {
  // Low-precision orbital elements and largest lunar perturbations from Paul Schlyter.
  const days = date.getTime() / 86_400_000 - 10956;
  const node = wrap(125.1228 - 0.0529538083 * days);
  const periapsis = wrap(318.0634 + 0.1643573223 * days);
  const anomaly = wrap(115.3654 + 13.0649929509 * days);
  const solarAnomaly = wrap(356.047 + 0.9856002585 * days);
  const solarMeanLongitude = solarAnomaly + 282.9404 + 0.0000470935 * days;
  const elongation = wrap(anomaly + periapsis + node - solarMeanLongitude);
  const latitudeArgument = anomaly + periapsis;
  const eccentricity = 0.0549, inclination = 5.1454;
  const eccentricAnomaly = anomaly + eccentricity / rad * sin(anomaly) * (1 + eccentricity * cos(anomaly));
  const orbitX = cos(eccentricAnomaly) - eccentricity;
  const orbitY = Math.sqrt(1 - eccentricity ** 2) * sin(eccentricAnomaly);
  const argument = Math.atan2(orbitY, orbitX) / rad + periapsis;
  const a = cos(argument), b = sin(argument) * cos(inclination);
  const lon = node + Math.atan2(b, a) / rad
    - 1.274 * sin(anomaly - 2 * elongation) + 0.658 * sin(2 * elongation) - 0.186 * sin(solarAnomaly);
  const lat = Math.asin(sin(argument) * sin(inclination)) / rad - 0.173 * sin(latitudeArgument - 2 * elongation);
  const distance = 60.2666 * Math.hypot(orbitX, orbitY) - 0.58 * cos(anomaly - 2 * elongation) - 0.46 * cos(2 * elongation);
  const x = cos(lon) * cos(lat), y = sin(lon) * cos(lat), z = sin(lat);
  const rightAscension = Math.atan2(y * cos(sun.obliquity) - z * sin(sun.obliquity), x);
  const declination = Math.asin(y * sin(sun.obliquity) + z * cos(sun.obliquity));
  const sidereal = wrap(280.46061837 + 360.98564736629 * (days - 1.5) + longitude) * rad;
  return {
    ...horizontal(sidereal - rightAscension, declination, distance),
    illuminated: (1 - cos(lat) * cos(lon - sun.eclipticLongitude)) / 2,
  };
}
