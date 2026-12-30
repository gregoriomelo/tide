import { describe, expect, it } from 'vitest';
import type { MarineApiResponse } from '../types/tide';
import {
  buildTideForecast,
  formatDuration,
  formatHeight,
  formatWave,
  formatWaveRange,
  getCityLocalNow,
  interpolateSpline,
  interpolateWave,
} from './tideMath';

function makeHourlyTimes(startDate: string, totalHours: number): string[] {
  const startMs = Date.parse(`${startDate}T00:00:00Z`);
  return Array.from({ length: totalHours }, (_, hour) => {
    const d = new Date(startMs + hour * 3600 * 1000);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:00`;
  });
}

/**
 * Builds a 72-hour synthetic response (past_days=1, forecast_days=2) centered on 2026-12-26.
 * Tide height follows: offset + amplitude * sin(2 * pi * (t - phaseHours) / 12)
 * where t is hours since 2026-12-26T00:00 local time.
 * With phaseHours = 0:
 *   Highs at 03:00 (180), 15:00 (900)
 *   Lows  at 09:00 (540), 21:00 (1260)
 */
function makeSinusoidalResponse(options?: {
  amplitude?: number;
  phaseHours?: number;
  utcOffsetSeconds?: number;
  timezoneAbbreviation?: string;
  startDate?: string;
  totalHours?: number;
  waveFn?: (hourIndex: number) => number | null;
  heightOverride?: (hourIndex: number, computed: number) => number | null;
}): MarineApiResponse {
  const amplitude = options?.amplitude ?? 0.5;
  const phaseHours = options?.phaseHours ?? 0;
  const utcOffsetSeconds = options?.utcOffsetSeconds ?? -10800; // GMT-3
  const timezoneAbbreviation = options?.timezoneAbbreviation ?? 'GMT-3';
  const startDate = options?.startDate ?? '2026-12-25';
  const totalHours = options?.totalHours ?? 72;

  const time = makeHourlyTimes(startDate, totalHours);
  const sea_level_height_msl = time.map((_, i) => {
    const t = i - 24;
    const computed = amplitude * Math.sin((2 * Math.PI * (t - phaseHours)) / 12);
    return options?.heightOverride ? options.heightOverride(i, computed) : computed;
  });
  const wave_height = time.map((_, i) =>
    options?.waveFn ? options.waveFn(i) : 0.3 + 0.1 * Math.cos((2 * Math.PI * i) / 24),
  );

  return {
    latitude: -22.91,
    longitude: -43.17,
    utc_offset_seconds: utcOffsetSeconds,
    timezone: 'America/Sao_Paulo',
    timezone_abbreviation: timezoneAbbreviation,
    hourly: {
      time,
      sea_level_height_msl,
      wave_height,
    },
  };
}

function localToUtcMs(isoLocal: string, utcOffsetSeconds: number): number {
  return Date.parse(`${isoLocal}Z`) - utcOffsetSeconds * 1000;
}

describe('getCityLocalNow', () => {
  it('handles cross-timezone date rollover into the next day', () => {
    const nowMs = Date.parse('2026-12-26T22:00:00Z');
    const result = getCityLocalNow(39600, nowMs); // UTC+11

    expect(result).toEqual({
      dateKey: '2026-12-27',
      minuteOfDay: 540,
      timeLabel: '09:00',
    });
  });

  it('handles negative UTC offset rolling back to the previous day', () => {
    const nowMs = Date.parse('2026-12-27T01:15:00Z');
    const result = getCityLocalNow(-10800, nowMs); // UTC-3

    expect(result).toEqual({
      dateKey: '2026-12-26',
      minuteOfDay: 1335,
      timeLabel: '22:15',
    });
  });
});

describe('interpolateSpline', () => {
  it('uses Catmull-Rom cubic interpolation when four consecutive points are valid', () => {
    const values = [0, 1, 1, 0];
    const mid = interpolateSpline(values, 1.5);

    expect(mid).not.toBeNull();
    // Catmull-Rom peaks above the flat chord (1.0) at 1.125
    expect(mid).toBeCloseTo(1.125, 6);
  });

  it('falls back to linear interpolation when outer neighbors are null or out of bounds', () => {
    expect(interpolateSpline([null, 0, 2, 4], 1.25)).toBeCloseTo(0.5, 6);
    expect(interpolateSpline([0, 2, 4, null], 1.5)).toBeCloseTo(3, 6);
    expect(interpolateSpline([0, 2], 0.5)).toBeCloseTo(1, 6);
  });

  it('returns null instead of NaN for out-of-bounds or missing bracketing samples', () => {
    expect(interpolateSpline([1, 2, 3], -0.5)).toBeNull();
    expect(interpolateSpline([1, 2, 3], 2.5)).toBeNull();
    expect(interpolateSpline([null, 1, 2], 0.5)).toBeNull();
    expect(interpolateSpline([null, null], 0.5)).toBeNull();
  });

  it('returns exact valid sample at integer indices', () => {
    expect(interpolateSpline([null, 0.42, null], 1)).toBeCloseTo(0.42, 6);
  });
});

describe('interpolateWave', () => {
  it('linearly interpolates between two valid surrounding hourly points', () => {
    expect(interpolateWave([0.2, 0.6], 0.25)).toBeCloseTo(0.3, 6);
  });

  it('falls back to the nearest valid point within ±1 hour', () => {
    expect(interpolateWave([0.2, null, 0.8], 0.4)).toBeCloseTo(0.2, 6);
    expect(interpolateWave([null, 0.5, null], 0.2)).toBeCloseTo(0.5, 6);
    expect(interpolateWave([null, 0.5, null], 1.9)).toBeCloseTo(0.5, 6);
  });

  it('returns null when no valid point lies within ±1 hour', () => {
    expect(interpolateWave([0.2, null, null, null], 1.5)).toBeNull();
    expect(interpolateWave([null, null, null], 1)).toBeNull();
  });
});

describe('formatHeight', () => {
  it('formats chart-datum heights in meters without leading plus and with Unicode minus', () => {
    expect(formatHeight(1.3, 'm')).toBe('1.30 m');
    expect(formatHeight(0.2, 'm')).toBe('0.20 m');
    expect(formatHeight(0, 'm')).toBe('0.00 m');
    expect(formatHeight(-0.001, 'm')).toBe('0.00 m');
    expect(formatHeight(-0.05, 'm')).toBe('\u22120.05 m');
  });

  it('formats chart-datum heights in feet using 3.28084 and 1 decimal without leading plus', () => {
    expect(formatHeight(1.3, 'ft')).toBe('4.3 ft');
    expect(formatHeight(0, 'ft')).toBe('0.0 ft');
    expect(formatHeight(-0.05, 'ft')).toBe('\u22120.2 ft');
  });
});

describe('formatWave', () => {
  it('formats wave heights with 1 decimal for meters and feet', () => {
    expect(formatWave(0.3, 'm')).toBe('~ 0.3 m waves');
    expect(formatWave(0.3, 'ft')).toBe('~ 1.0 ft waves');
  });
});

describe('formatWaveRange', () => {
  it('formats distinct wave bounds with an en-dash in meters and feet', () => {
    expect(formatWaveRange(0.4, 1.1, 'm')).toBe('0.4\u20131.1 m');
    expect(formatWaveRange(0.4, 1.1, 'ft')).toBe('1.3\u20133.6 ft');
  });

  it('collapses bounds that round to the same 1-decimal value', () => {
    expect(formatWaveRange(0.58, 0.62, 'm')).toBe('0.6 m');
    expect(formatWaveRange(0.6, 0.6, 'm')).toBe('0.6 m');
  });
});

describe('formatDuration', () => {
  it('formats minutes, exact hours, and mixed hours and minutes', () => {
    expect(formatDuration(45)).toBe('45m');
    expect(formatDuration(60)).toBe('1h');
    expect(formatDuration(135)).toBe('2h 15m');
  });
});

describe('buildTideForecast', () => {
  it('detects today High/Low turns within ±2 min, stage, past/upcoming flags, and 145 curve points', () => {
    const response = makeSinusoidalResponse();
    // 2026-12-26 11:00 local: between Low (09:00) and High (15:00) -> Rising
    const nowMs = localToUtcMs('2026-12-26T11:00:00', response.utc_offset_seconds);
    const forecast = buildTideForecast(response, nowMs);

    expect(forecast).not.toBeNull();
    if (!forecast) return;

    expect(forecast.dayOffset).toBe(0);
    expect(forecast.dateKey).toBe('2026-12-26');
    expect(forecast.displayDateLabel).toBe('Sat, Dec 26');
    expect(forecast.timezoneAbbreviation).toBe('GMT-3');
    expect(forecast.nowMinuteOfDay).toBe(660);
    expect(forecast.nowTimeLabel).toBe('11:00');
    expect(forecast.stage).toBe('Rising');

    // Curve covers 00:00..24:00 every 10 minutes (145 points)
    expect(forecast.curvePoints).toHaveLength(145);
    expect(forecast.curvePoints[0]?.minuteOfDay).toBe(0);
    expect(forecast.curvePoints[0]?.timeLabel).toBe('00:00');
    expect(forecast.curvePoints[144]?.minuteOfDay).toBe(1440);
    expect(forecast.curvePoints[144]?.timeLabel).toBe('24:00');

    // Extrema expected at 03:00 (180), 09:00 (540), 15:00 (900), 21:00 (1260)
    expect(forecast.extremes).toHaveLength(4);
    const expected = [
      { type: 'High', minute: 180, isPast: true },
      { type: 'Low', minute: 540, isPast: true },
      { type: 'High', minute: 900, isPast: false },
      { type: 'Low', minute: 1260, isPast: false },
    ] as const;

    expected.forEach((exp, idx) => {
      const actual = forecast.extremes[idx];
      expect(actual).toBeDefined();
      expect(actual?.type).toBe(exp.type);
      expect(Math.abs((actual?.minuteOfDay ?? -999) - exp.minute)).toBeLessThanOrEqual(2);
      expect(actual?.isPast).toBe(exp.isPast);
      expect(actual?.isTomorrow).toBe(false);
    });

    expect(forecast.nextTurn?.type).toBe('High');
    expect(forecast.nextTurn?.isTomorrow).toBe(false);
    expect(Math.abs((forecast.nextTurn?.minutesFromNow ?? -999) - 240)).toBeLessThanOrEqual(2);

    // Falling check at 17:00 local (between 15:00 High and 21:00 Low)
    const fallingForecast = buildTideForecast(
      response,
      localToUtcMs('2026-12-26T17:00:00', response.utc_offset_seconds),
    );
    expect(fallingForecast?.stage).toBe('Falling');
  });

  it('classifies stage as High or Low when now is within ±15 minutes of a local extreme', () => {
    const response = makeSinusoidalResponse();
    const nearHigh = buildTideForecast(
      response,
      localToUtcMs('2026-12-26T14:50:00', response.utc_offset_seconds),
    );
    const nearLow = buildTideForecast(
      response,
      localToUtcMs('2026-12-26T09:12:00', response.utc_offset_seconds),
    );

    expect(nearHigh?.stage).toBe('High');
    expect(nearLow?.stage).toBe('Low');
  });

  it('advances nextTurn to the subsequent extreme when now is within ±15 minutes before an extreme', () => {
    const response = makeSinusoidalResponse();
    // 14:50 is 10 minutes before the 15:00 High; nextTurn must be the 21:00 Low (minute 1260).
    const forecast = buildTideForecast(
      response,
      localToUtcMs('2026-12-26T14:50:00', response.utc_offset_seconds),
    );

    expect(forecast?.stage).toBe('High');
    expect(forecast?.nextTurn?.type).toBe('Low');
    expect(forecast?.nextTurn?.isTomorrow).toBe(false);
    expect(Math.abs((forecast?.nextTurn?.minuteOfDay ?? -999) - 1260)).toBeLessThanOrEqual(2);
    expect(Math.abs((forecast?.nextTurn?.minutesFromNow ?? -999) - 370)).toBeLessThanOrEqual(2);
  });

  it('resolves nextTurn to tomorrow first extreme late at night with isTomorrow true', () => {
    const response = makeSinusoidalResponse();
    // Last today extreme is Low at 21:00; tomorrow first is High at 03:00 (195 min from 23:45)
    const nowMs = localToUtcMs('2026-12-26T23:45:00', response.utc_offset_seconds);
    const forecast = buildTideForecast(response, nowMs);

    expect(forecast).not.toBeNull();
    expect(forecast?.extremes.every((e) => e.isPast)).toBe(true);
    expect(forecast?.nextTurn?.type).toBe('High');
    expect(forecast?.nextTurn?.isTomorrow).toBe(true);
    expect(forecast?.nextTurn?.minutesFromNow).toBeGreaterThan(0);
    expect(Math.abs((forecast?.nextTurn?.minutesFromNow ?? 0) - 195)).toBeLessThanOrEqual(2);
    expect(Math.abs((forecast?.nextTurn?.minuteOfDay ?? -999) - 180)).toBeLessThanOrEqual(2);
  });

  it('returns null for inland data where all sea_level_height_msl values are null', () => {
    const response = makeSinusoidalResponse({
      heightOverride: () => null,
    });
    const nowMs = localToUtcMs('2026-12-26T12:00:00', response.utc_offset_seconds);

    expect(buildTideForecast(response, nowMs)).toBeNull();
  });

  it('handles isolated boundary null values without producing NaN', () => {
    const response = makeSinusoidalResponse({
      heightOverride: (i, computed) =>
        i === 0 || i === 1 || i === 24 || i === 48 || i === 70 || i === 71 ? null : computed,
    });
    const nowMs = localToUtcMs('2026-12-26T12:00:00', response.utc_offset_seconds);
    const forecast = buildTideForecast(response, nowMs);

    expect(forecast).not.toBeNull();
    if (!forecast) return;

    expect(Number.isNaN(forecast.currentHeightMeters)).toBe(false);
    expect(Number.isNaN(forecast.minHeightMeters)).toBe(false);
    expect(Number.isNaN(forecast.maxHeightMeters)).toBe(false);
    expect(forecast.curvePoints.length).toBeGreaterThan(0);
    expect(forecast.curvePoints.every((p) => Number.isFinite(p.heightMeters))).toBe(true);
    expect(forecast.extremes.every((e) => Number.isFinite(e.heightMeters))).toBe(true);
  });

  it('builds a complete forecast with null waves when all wave_height values are null', () => {
    const response = makeSinusoidalResponse({
      waveFn: () => null,
    });
    const nowMs = localToUtcMs('2026-12-26T11:00:00', response.utc_offset_seconds);
    const forecast = buildTideForecast(response, nowMs);

    expect(forecast).not.toBeNull();
    if (!forecast) return;

    expect(forecast.currentWaveMeters).toBeNull();
    expect(forecast.minWaveMeters).toBeNull();
    expect(forecast.maxWaveMeters).toBeNull();
    expect(forecast.extremes.length).toBe(4);
    expect(forecast.extremes.every((e) => e.waveMeters === null)).toBe(true);
    expect(forecast.nextTurn?.waveMeters).toBeNull();
    expect(forecast.curvePoints.every((p) => p.waveMeters === null)).toBe(true);
  });

  it('filters out tiny ripples below 0.02 m prominence', () => {
    const time = makeHourlyTimes('2026-12-25', 72);
    const bell = [0.05, 0.2, 0.4, 0.5, 0.4, 0.2, 0.05];
    const sea_level_height_msl = time.map((_, i) => {
      // Smooth real High centered at 2026-12-26 03:00 (i=27) and Low at 21:00 (i=45)
      if (i >= 24 && i <= 30) return bell[i - 24] ?? 0;
      if (i >= 42 && i <= 48) return -(bell[i - 42] ?? 0);
      // Tiny ripple inside a flat region (well below 0.02 m prominence)
      if (i === 35) return 0.005;
      if (i === 36) return -0.005;
      if (i === 37) return 0.005;
      return 0;
    });
    const response: MarineApiResponse = {
      latitude: -22.91,
      longitude: -43.17,
      utc_offset_seconds: -10800,
      timezone: 'America/Sao_Paulo',
      timezone_abbreviation: 'GMT-3',
      hourly: {
        time,
        sea_level_height_msl,
        wave_height: time.map(() => null),
      },
    };
    const nowMs = localToUtcMs('2026-12-26T11:00:00', response.utc_offset_seconds);
    const forecast = buildTideForecast(response, nowMs);

    expect(forecast?.extremes).toHaveLength(2);
    expect(forecast?.extremes[0]?.type).toBe('High');
    expect(forecast?.extremes[1]?.type).toBe('Low');
  });

  it('classifies stage as High/Low when within ±15m of tomorrow midnight extreme', () => {
    // phaseHours = -2.917 -> High at ~00:05 tomorrow (minute 1445)
    const response = makeSinusoidalResponse({ phaseHours: -3 + 5 / 60 });
    const nowMs = localToUtcMs('2026-12-26T23:55:00', response.utc_offset_seconds);
    const forecast = buildTideForecast(response, nowMs);

    expect(forecast?.stage).toBe('High');
    expect(forecast?.nextTurn?.type).toBe('Low');
    expect(forecast?.nextTurn?.isTomorrow).toBe(true);
  });

  it('builds tomorrow forecast with dayOffset 1, 145 curve points, tomorrow extremes, and wave bounds', () => {
    const response = makeSinusoidalResponse({
      totalHours: 96,
      waveFn: (i) => {
        // Hours 48..72 correspond to 2026-12-27 00:00..24:00
        if (i < 48 || i > 72) return 0.9;
        return 0.4 + (0.7 * (i - 48)) / 24;
      },
    });
    // 2026-12-26 11:00 local -> tomorrow is 2026-12-27
    const nowMs = localToUtcMs('2026-12-26T11:00:00', response.utc_offset_seconds);
    const forecast = buildTideForecast(response, nowMs, 1);

    expect(forecast).not.toBeNull();
    if (!forecast) return;

    expect(forecast.dayOffset).toBe(1);
    expect(forecast.dateKey).toBe('2026-12-27');
    expect(forecast.displayDateLabel).toBe('Sun, Dec 27');
    expect(forecast.curvePoints).toHaveLength(145);
    expect(forecast.curvePoints[0]?.minuteOfDay).toBe(0);
    expect(forecast.curvePoints[0]?.timeLabel).toBe('00:00');
    expect(forecast.curvePoints[144]?.minuteOfDay).toBe(1440);
    expect(forecast.curvePoints[144]?.timeLabel).toBe('24:00');

    expect(forecast.extremes).toHaveLength(4);
    const expected = [
      { type: 'High', minute: 180, minutesFromNow: 960 },
      { type: 'Low', minute: 540, minutesFromNow: 1320 },
      { type: 'High', minute: 900, minutesFromNow: 1680 },
      { type: 'Low', minute: 1260, minutesFromNow: 2040 },
    ] as const;

    expected.forEach((exp, idx) => {
      const actual = forecast.extremes[idx];
      expect(actual?.type).toBe(exp.type);
      expect(Math.abs((actual?.minuteOfDay ?? -999) - exp.minute)).toBeLessThanOrEqual(2);
      expect(actual?.isPast).toBe(false);
      expect(actual?.isTomorrow).toBe(false);
      expect(actual?.minutesFromNow).toBeGreaterThan(0);
      expect(Math.abs((actual?.minutesFromNow ?? -999) - exp.minutesFromNow)).toBeLessThanOrEqual(
        2,
      );
    });

    expect(forecast.nextTurn).toEqual(forecast.extremes[0]);
    expect(Number.isNaN(forecast.currentHeightMeters)).toBe(false);
    expect(forecast.minWaveMeters).toBeCloseTo(0.4, 5);
    expect(forecast.maxWaveMeters).toBeCloseTo(1.1, 5);
  });

  it('computes tomorrow relative to utc_offset_seconds across timezone rollover', () => {
    const positiveResponse = makeSinusoidalResponse({
      startDate: '2026-12-26',
      totalHours: 96,
      utcOffsetSeconds: 39600, // UTC+11
      timezoneAbbreviation: 'AEDT',
    });
    // 2026-12-26T22:00Z is 2026-12-27 09:00 local -> tomorrow is 2026-12-28
    const positiveForecast = buildTideForecast(
      positiveResponse,
      Date.parse('2026-12-26T22:00:00Z'),
      1,
    );
    expect(positiveForecast?.dayOffset).toBe(1);
    expect(positiveForecast?.dateKey).toBe('2026-12-28');
    expect(positiveForecast?.displayDateLabel).toBe('Mon, Dec 28');

    const negativeResponse = makeSinusoidalResponse({
      startDate: '2026-12-25',
      totalHours: 96,
      utcOffsetSeconds: -10800, // UTC-3
      timezoneAbbreviation: 'GMT-3',
    });
    // 2026-12-27T01:15Z is 2026-12-26 22:15 local -> tomorrow is 2026-12-27
    const negativeForecast = buildTideForecast(
      negativeResponse,
      Date.parse('2026-12-27T01:15:00Z'),
      1,
    );
    expect(negativeForecast?.dayOffset).toBe(1);
    expect(negativeForecast?.dateKey).toBe('2026-12-27');
    expect(negativeForecast?.displayDateLabel).toBe('Sun, Dec 27');
  });

  it('returns null wave bounds for tomorrow when all wave_height values are null', () => {
    const response = makeSinusoidalResponse({
      totalHours: 96,
      waveFn: () => null,
    });
    const nowMs = localToUtcMs('2026-12-26T11:00:00', response.utc_offset_seconds);
    const forecast = buildTideForecast(response, nowMs, 1);

    expect(forecast).not.toBeNull();
    expect(forecast?.minWaveMeters).toBeNull();
    expect(forecast?.maxWaveMeters).toBeNull();
    expect(forecast?.currentWaveMeters).toBeNull();
  });

  it('returns null for dayOffset 1 when tomorrow has no valid tide samples', () => {
    const response = makeSinusoidalResponse({
      totalHours: 48, // only 2026-12-25 and 2026-12-26
    });
    const nowMs = localToUtcMs('2026-12-26T11:00:00', response.utc_offset_seconds);

    expect(buildTideForecast(response, nowMs, 1)).toBeNull();
  });
});
