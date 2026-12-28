import { describe, expect, it } from 'vitest';
import { computeCelestialTimes } from './celestial';

const TIME_LABEL_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function minutesToCheck(hh: number, mm: number): number {
  return hh * 60 + mm;
}

function expectConsistentLabel(label: string | null, minute: number | null): void {
  expect(minute).not.toBeNull();
  expect(label).toMatch(TIME_LABEL_RE);
  const [hh, mm] = (label ?? '').split(':').map(Number);
  expect((hh ?? -1) * 60 + (mm ?? -1)).toBe(minute);
}

describe('computeCelestialTimes', () => {
  it('computes Rio de Janeiro sunrise, sunset, moonrise, and night intervals for 2026-12-27 (UTC-3)', () => {
    const result = computeCelestialTimes(-22.9068, -43.1729, '2026-12-27', -3 * 3600);

    // Almanac (timeanddate.com) for Rio de Janeiro on 2026-12-27 (BRT, UTC-3):
    // Sunrise ~05:08, Sunset ~18:40, Moonrise ~21:58
    expectConsistentLabel(result.sunriseLabel, result.sunriseMinute);
    expectConsistentLabel(result.sunsetLabel, result.sunsetMinute);
    expectConsistentLabel(result.moonriseLabel, result.moonriseMinute);

    expect(Math.abs((result.sunriseMinute ?? 0) - minutesToCheck(5, 8))).toBeLessThanOrEqual(5);
    expect(Math.abs((result.sunsetMinute ?? 0) - minutesToCheck(18, 40))).toBeLessThanOrEqual(5);
    expect(Math.abs((result.moonriseMinute ?? 0) - minutesToCheck(21, 58))).toBeLessThanOrEqual(5);

    expect(result.nightIntervals).toEqual([
      { startMinute: 0, endMinute: result.sunriseMinute },
      { startMinute: result.sunsetMinute, endMinute: 1440 },
    ]);
  });

  it('computes London sunrise, sunset, moonrise, and night intervals for 2026-06-21 (UTC+0)', () => {
    const result = computeCelestialTimes(51.5074, -0.1278, '2026-06-21', 0);

    // Almanac reference for London on 2026-06-21 (UTC+0):
    // Sunrise ~03:43 UTC, Sunset ~20:21 UTC, Moonrise ~11:41 UTC
    expectConsistentLabel(result.sunriseLabel, result.sunriseMinute);
    expectConsistentLabel(result.sunsetLabel, result.sunsetMinute);
    expectConsistentLabel(result.moonriseLabel, result.moonriseMinute);

    expect(Math.abs((result.sunriseMinute ?? 0) - minutesToCheck(3, 43))).toBeLessThanOrEqual(5);
    expect(Math.abs((result.sunsetMinute ?? 0) - minutesToCheck(20, 21))).toBeLessThanOrEqual(5);
    expect(Math.abs((result.moonriseMinute ?? 0) - minutesToCheck(11, 41))).toBeLessThanOrEqual(5);

    expect(result.nightIntervals).toEqual([
      { startMinute: 0, endMinute: result.sunriseMinute },
      { startMinute: result.sunsetMinute, endMinute: 1440 },
    ]);
  });

  it('computes Sydney sunrise, sunset, moonrise, and night intervals for 2026-12-27 (UTC+11)', () => {
    const result = computeCelestialTimes(-33.8688, 151.2093, '2026-12-27', 11 * 3600);

    // Almanac (timeanddate.com / sunrise-sunset.org) for Sydney on 2026-12-27 (AEDT, UTC+11):
    // Sunrise ~05:43, Sunset ~20:08, Moonrise ~22:53
    expectConsistentLabel(result.sunriseLabel, result.sunriseMinute);
    expectConsistentLabel(result.sunsetLabel, result.sunsetMinute);
    expectConsistentLabel(result.moonriseLabel, result.moonriseMinute);

    expect(Math.abs((result.sunriseMinute ?? 0) - minutesToCheck(5, 43))).toBeLessThanOrEqual(5);
    expect(Math.abs((result.sunsetMinute ?? 0) - minutesToCheck(20, 8))).toBeLessThanOrEqual(5);
    expect(Math.abs((result.moonriseMinute ?? 0) - minutesToCheck(22, 53))).toBeLessThanOrEqual(5);

    expect(result.nightIntervals).toEqual([
      { startMinute: 0, endMinute: result.sunriseMinute },
      { startMinute: result.sunsetMinute, endMinute: 1440 },
    ]);
  });

  it('finds at least one day without moonrise during a 30-day lunar sweep', () => {
    const noMoonriseDays = Array.from({ length: 30 }, (_, offset) => {
      const date = new Date(Date.UTC(2026, 11, 2 + offset));
      const dateKey = date.toISOString().slice(0, 10);
      return computeCelestialTimes(-22.9068, -43.1729, dateKey, -3 * 3600);
    }).filter((day) => day.moonriseMinute === null && day.moonriseLabel === null);

    expect(noMoonriseDays.length).toBeGreaterThanOrEqual(1);
  });

  it('returns empty nightIntervals for polar day in Tromso (2026-06-21, UTC+2)', () => {
    const result = computeCelestialTimes(69.65, 18.96, '2026-06-21', 2 * 3600);

    expect(result.sunriseMinute).toBeNull();
    expect(result.sunriseLabel).toBeNull();
    expect(result.sunsetMinute).toBeNull();
    expect(result.sunsetLabel).toBeNull();
    expect(result.nightIntervals).toEqual([]);
  });

  it('returns full-day nightInterval for polar night in Tromso (2026-12-21, UTC+1)', () => {
    const result = computeCelestialTimes(69.65, 18.96, '2026-12-21', 1 * 3600);

    expect(result.sunriseMinute).toBeNull();
    expect(result.sunriseLabel).toBeNull();
    expect(result.sunsetMinute).toBeNull();
    expect(result.sunsetLabel).toBeNull();
    expect(result.nightIntervals).toEqual([{ startMinute: 0, endMinute: 1440 }]);
  });

  it('handles high-latitude midnight-crossing night interval in Reykjavik (2026-06-21, UTC+0)', () => {
    const result = computeCelestialTimes(64.1466, -21.9426, '2026-06-21', 0);

    // Sun sets just after 00:00 UTC and rises before 03:00 UTC, leaving a single night band.
    expect(result.sunsetMinute).not.toBeNull();
    expect(result.sunriseMinute).not.toBeNull();
    expect((result.sunsetMinute ?? 0)).toBeLessThan(result.sunriseMinute ?? 0);
    expect(result.nightIntervals).toEqual([
      { startMinute: result.sunsetMinute, endMinute: result.sunriseMinute },
    ]);
  });

  it('degrades cleanly without NaN for malformed dateKey or invalid coordinates', () => {
    const empty = {
      sunriseMinute: null,
      sunriseLabel: null,
      sunsetMinute: null,
      sunsetLabel: null,
      moonriseMinute: null,
      moonriseLabel: null,
      nightIntervals: [],
    };

    expect(computeCelestialTimes(-22.9068, -43.1729, '', -10800)).toEqual(empty);
    expect(computeCelestialTimes(-22.9068, -43.1729, 'not-a-date', -10800)).toEqual(empty);
    expect(computeCelestialTimes(-22.9068, -43.1729, '2026-13-01', -10800)).toEqual(empty);
    expect(computeCelestialTimes(-22.9068, -43.1729, '2026-02-30', -10800)).toEqual(empty);
    expect(computeCelestialTimes(-22.9068, -43.1729, '2026-1-5', -10800)).toEqual(empty);
    expect(computeCelestialTimes(-22.9068, -43.1729, '2026-12-27T00:00Z', -10800)).toEqual(empty);
    expect(computeCelestialTimes(Number.NaN, -43.1729, '2026-12-27', -10800)).toEqual(empty);
    expect(computeCelestialTimes(-22.9068, Number.POSITIVE_INFINITY, '2026-12-27', -10800)).toEqual(empty);
    expect(computeCelestialTimes(-22.9068, -43.1729, '2026-12-27', Number.NaN)).toEqual(empty);
    expect(computeCelestialTimes(91, -43.1729, '2026-12-27', -10800)).toEqual(empty);
    expect(computeCelestialTimes(-90.1, -43.1729, '2026-12-27', -10800)).toEqual(empty);
  });

  it('produces matching minute labels for all computed events across leap day and poles', () => {
    const leapDay = computeCelestialTimes(0, 0, '2028-02-29', 0);
    expectConsistentLabel(leapDay.sunriseLabel, leapDay.sunriseMinute);
    expectConsistentLabel(leapDay.sunsetLabel, leapDay.sunsetMinute);

    const northPole = computeCelestialTimes(90, 0, '2026-06-21', 0);
    expect(northPole.nightIntervals).toEqual([]);
    expect(northPole.sunriseMinute).toBeNull();
    expect(northPole.sunsetMinute).toBeNull();
  });
});
