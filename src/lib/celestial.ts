import type { CelestialTimes, NightInterval } from '../types/tide';

const RAD = Math.PI / 180;
const MINUTES_PER_DAY = 1440;
const MS_PER_MINUTE = 60_000;
const MS_PER_DAY = 86_400_000;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY_RAD = RAD * 23.4397;
const SUN_HORIZON_RAD = -0.833 * RAD;
const MOON_HORIZON_RAD = 0.133 * RAD;
const SCAN_STEP_MINUTES = 15;
const BISECTION_ITERATIONS = 12;
const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

interface SolarCrossing {
  kind: 'sunrise' | 'sunset';
  minute: number;
}

function emptyCelestialTimes(): CelestialTimes {
  return {
    sunriseMinute: null,
    sunriseLabel: null,
    sunsetMinute: null,
    sunsetLabel: null,
    moonriseMinute: null,
    moonriseLabel: null,
    nightIntervals: [],
  };
}

function parseDateKey(dateKey: string): { year: number; month: number; day: number } | null {
  const match = DATE_KEY_PATTERN.exec(dateKey);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

function formatMinuteLabel(minute: number): string {
  const clamped = Math.min(MINUTES_PER_DAY - 1, Math.max(0, Math.round(minute)));
  const hours = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mins = String(clamped % 60).padStart(2, '0');
  return `${hours}:${mins}`;
}

function clampUnit(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

function toDays(ms: number): number {
  return ms / MS_PER_DAY - 0.5 + J1970 - J2000;
}

function siderealTime(days: number, lw: number): number {
  return RAD * (280.16 + 360.9856235 * days) - lw;
}

function astroRefraction(altitudeRad: number): number {
  const h = altitudeRad < 0 ? 0 : altitudeRad;
  return 0.0002967 / Math.tan(h + 0.00312536 / (h + 0.08901179));
}

function solarAltitudeOffset(ms: number, lw: number, phi: number): number {
  const d = toDays(ms);
  const meanAnomaly = RAD * (357.5291 + 0.98560028 * d);
  const center =
    RAD *
    (1.9148 * Math.sin(meanAnomaly) +
      0.02 * Math.sin(2 * meanAnomaly) +
      0.0003 * Math.sin(3 * meanAnomaly));
  const eclipticLongitude = meanAnomaly + center + RAD * 102.9372 + Math.PI;
  const rightAscension = Math.atan2(
    Math.sin(eclipticLongitude) * Math.cos(OBLIQUITY_RAD),
    Math.cos(eclipticLongitude),
  );
  const declination = Math.asin(clampUnit(Math.sin(eclipticLongitude) * Math.sin(OBLIQUITY_RAD)));
  const hourAngle = siderealTime(d, lw) - rightAscension;
  const altitude = Math.asin(
    clampUnit(
      Math.sin(phi) * Math.sin(declination) +
        Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle),
    ),
  );
  return altitude - SUN_HORIZON_RAD;
}

function lunarAltitudeOffset(ms: number, lw: number, phi: number): number {
  const d = toDays(ms);
  const meanLongitude = RAD * (218.316 + 13.176396 * d);
  const meanAnomaly = RAD * (134.963 + 13.064993 * d);
  const meanDistance = RAD * (93.272 + 13.22935 * d);
  const eclipticLongitude = meanLongitude + RAD * 6.289 * Math.sin(meanAnomaly);
  const eclipticLatitude = RAD * 5.128 * Math.sin(meanDistance);
  const rightAscension = Math.atan2(
    Math.sin(eclipticLongitude) * Math.cos(OBLIQUITY_RAD) -
      Math.tan(eclipticLatitude) * Math.sin(OBLIQUITY_RAD),
    Math.cos(eclipticLongitude),
  );
  const declination = Math.asin(
    clampUnit(
      Math.sin(eclipticLatitude) * Math.cos(OBLIQUITY_RAD) +
        Math.cos(eclipticLatitude) * Math.sin(OBLIQUITY_RAD) * Math.sin(eclipticLongitude),
    ),
  );
  const hourAngle = siderealTime(d, lw) - rightAscension;
  const geometricAltitude = Math.asin(
    clampUnit(
      Math.sin(phi) * Math.sin(declination) +
        Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle),
    ),
  );
  const apparentAltitude = geometricAltitude + astroRefraction(geometricAltitude);
  return apparentAltitude - MOON_HORIZON_RAD;
}

function refineCrossingMinute(
  evaluate: (minute: number) => number,
  startMinute: number,
  endMinute: number,
  isRising: boolean,
): number {
  let low = startMinute;
  let high = endMinute;
  for (let i = 0; i < BISECTION_ITERATIONS; i += 1) {
    const mid = (low + high) / 2;
    const value = evaluate(mid);
    if ((value >= 0) === isRising) {
      high = mid;
    } else {
      low = mid;
    }
  }
  return (low + high) / 2;
}

function normalizeEventMinute(crossing: number): number | null {
  if (!Number.isFinite(crossing) || crossing < 0 || crossing >= MINUTES_PER_DAY) {
    return null;
  }
  return Math.min(MINUTES_PER_DAY - 1, Math.max(0, Math.round(crossing)));
}

function buildNightIntervals(startsInNight: boolean, crossings: SolarCrossing[]): NightInterval[] {
  const intervals: NightInterval[] = [];
  let isNight = startsInNight;
  let cursor = 0;

  for (const event of crossings) {
    const minute = Math.min(MINUTES_PER_DAY, Math.max(0, event.minute));
    if (isNight && minute > cursor) {
      intervals.push({ startMinute: cursor, endMinute: minute });
    }
    isNight = event.kind === 'sunset';
    cursor = Math.max(cursor, minute);
  }

  if (isNight && MINUTES_PER_DAY > cursor) {
    intervals.push({ startMinute: cursor, endMinute: MINUTES_PER_DAY });
  }

  return intervals;
}

export function computeCelestialTimes(
  latitude: number,
  longitude: number,
  dateKey: string,
  utcOffsetSeconds: number,
): CelestialTimes {
  const parsed = parseDateKey(dateKey);
  if (
    !parsed ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !Number.isFinite(utcOffsetSeconds) ||
    Math.abs(latitude) > 90
  ) {
    return emptyCelestialTimes();
  }

  const localMidnightUtcMs =
    Date.UTC(parsed.year, parsed.month - 1, parsed.day) - utcOffsetSeconds * 1000;
  const lw = RAD * -longitude;
  const phi = RAD * latitude;

  const evalSun = (minute: number): number =>
    solarAltitudeOffset(localMidnightUtcMs + minute * MS_PER_MINUTE, lw, phi);
  const evalMoon = (minute: number): number =>
    lunarAltitudeOffset(localMidnightUtcMs + minute * MS_PER_MINUTE, lw, phi);

  const startsInNight = evalSun(0) < 0;
  const solarCrossings: SolarCrossing[] = [];
  let sunriseMinute: number | null = null;
  let sunsetMinute: number | null = null;
  let moonriseMinute: number | null = null;

  let prevSun = evalSun(0);
  let prevMoon = evalMoon(0);

  for (let m0 = 0; m0 < MINUTES_PER_DAY; m0 += SCAN_STEP_MINUTES) {
    const m1 = m0 + SCAN_STEP_MINUTES;
    const currSun = evalSun(m1);
    const currMoon = evalMoon(m1);

    if (prevSun < 0 && currSun >= 0) {
      const minute = normalizeEventMinute(refineCrossingMinute(evalSun, m0, m1, true));
      if (minute !== null) {
        solarCrossings.push({ kind: 'sunrise', minute });
        if (sunriseMinute === null) {
          sunriseMinute = minute;
        }
      }
    } else if (prevSun >= 0 && currSun < 0) {
      const minute = normalizeEventMinute(refineCrossingMinute(evalSun, m0, m1, false));
      if (minute !== null) {
        solarCrossings.push({ kind: 'sunset', minute });
        if (sunsetMinute === null) {
          sunsetMinute = minute;
        }
      }
    }

    if (moonriseMinute === null && prevMoon < 0 && currMoon >= 0) {
      moonriseMinute = normalizeEventMinute(refineCrossingMinute(evalMoon, m0, m1, true));
    }

    prevSun = currSun;
    prevMoon = currMoon;
  }

  return {
    sunriseMinute,
    sunriseLabel: sunriseMinute === null ? null : formatMinuteLabel(sunriseMinute),
    sunsetMinute,
    sunsetLabel: sunsetMinute === null ? null : formatMinuteLabel(sunsetMinute),
    moonriseMinute,
    moonriseLabel: moonriseMinute === null ? null : formatMinuteLabel(moonriseMinute),
    nightIntervals: buildNightIntervals(startsInNight, solarCrossings),
  };
}
