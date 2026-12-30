import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { StationRecord, StationTidePayload, WaveApiResponse } from '../types/tide';
import { parseNavyTable } from './stationApi';
import { buildStationTideForecast, getDayBounds, zoneOffsetMinutes } from './stationTide';

const stations613 = JSON.parse(
  readFileSync('public/data/stations/6-13.json', 'utf8'),
) as StationRecord[];
const rioStation = stations613[5];
if (!rioStation) {
  throw new Error('Missing Rio de Janeiro station record at public/data/stations/6-13.json[5]');
}
const rioTableText = readFileSync('public/data/tables/rio-de-janeiro.txt', 'utf8');
const rioPayload: StationTidePayload = {
  station: rioStation,
  stationName: 'Rio de Janeiro',
  distanceKm: 2.4,
  table: parseNavyTable(rioTableText),
};

function makeWaveData(
  startLocalIso: string,
  totalHours: number,
  utcOffsetSeconds: number,
  waveFn: (hour: number) => number | null,
): WaveApiResponse {
  const startMs = Date.parse(`${startLocalIso}Z`);
  const time = Array.from({ length: totalHours }, (_, i) => {
    const d = new Date(startMs + i * 3_600_000);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}T${hh}:00`;
  });
  return {
    utc_offset_seconds: utcOffsetSeconds,
    hourly: {
      time,
      wave_height: time.map((_, i) => waveFn(i)),
    },
  };
}

describe('stationTide', () => {
  describe('zoneOffsetMinutes and getDayBounds', () => {
    it('computes fixed UTC-3 offset and 24h day bounds for America/Sao_Paulo', () => {
      const ms = Date.parse('2026-12-30T15:00:00Z');
      expect(zoneOffsetMinutes(ms, 'America/Sao_Paulo')).toBe(-180);

      const [start, end] = getDayBounds(ms, 'America/Sao_Paulo');
      expect(start).toBe(Date.parse('2026-12-30T03:00:00Z'));
      expect(end).toBe(Date.parse('2026-12-31T03:00:00Z'));
      expect(end - start).toBe(24 * 3_600_000);
    });

    it('handles DST spring-forward (23h) and fall-back (25h) in America/New_York', () => {
      // Spring forward: 2026-03-08 (EST -300 -> EDT -240)
      const springMs = Date.parse('2026-03-08T16:00:00Z');
      expect(zoneOffsetMinutes(Date.parse('2026-03-08T06:00:00Z'), 'America/New_York')).toBe(-300);
      expect(zoneOffsetMinutes(Date.parse('2026-03-08T08:00:00Z'), 'America/New_York')).toBe(-240);
      const [springStart, springEnd] = getDayBounds(springMs, 'America/New_York');
      expect(springStart).toBe(Date.parse('2026-03-08T05:00:00Z'));
      expect(springEnd).toBe(Date.parse('2026-03-09T04:00:00Z'));
      expect(springEnd - springStart).toBe(23 * 3_600_000);

      // Fall back: 2026-11-01 (EDT -240 -> EST -300)
      const fallMs = Date.parse('2026-11-01T16:00:00Z');
      const [fallStart, fallEnd] = getDayBounds(fallMs, 'America/New_York');
      expect(fallStart).toBe(Date.parse('2026-11-01T04:00:00Z'));
      expect(fallEnd).toBe(Date.parse('2026-11-02T05:00:00Z'));
      expect(fallEnd - fallStart).toBe(25 * 3_600_000);
    });

    it('keeps day bounds on the target local date for midnight DST spring-forward (America/Havana)', () => {
      // America/Havana jumps 2026-03-08 00:00 CST (-05:00) -> 01:00 CDT (-04:00)
      const [mar7Start, mar7End] = getDayBounds(Date.parse('2026-03-07T17:00:00Z'), 'America/Havana');
      expect(mar7Start).toBe(Date.parse('2026-03-07T05:00:00Z'));
      expect(mar7End).toBe(Date.parse('2026-03-08T05:00:00Z'));
      expect(mar7End - mar7Start).toBe(24 * 3_600_000);

      const [mar8Start, mar8End] = getDayBounds(Date.parse('2026-03-08T17:00:00Z'), 'America/Havana');
      expect(mar8Start).toBe(Date.parse('2026-03-08T05:00:00Z'));
      expect(mar8End).toBe(Date.parse('2026-03-09T04:00:00Z'));
      expect(mar8End - mar8Start).toBe(23 * 3_600_000);

      // Confirm mar8Start formats as 2026-03-08 (not 2026-03-07 23:00 CST)
      const localDate = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Havana',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(mar8Start));
      expect(localDate).toBe('2026-03-08');
    });
  });

  describe('buildStationTideForecast (Rio de Janeiro parity)', () => {
    it('uses official Marinha do Brasil table on 2027-01-01 with exact extremes', () => {
      const nowMs = Date.parse('2027-01-01T12:00:00-03:00');
      const forecast = buildStationTideForecast(rioPayload, null, nowMs, 0);

      expect(forecast).not.toBeNull();
      if (!forecast) return;

      expect(forecast.dateKey).toBe('2027-01-01');
      expect(forecast.displayDateLabel).toBe('Fri, Jan 1');
      expect(forecast.stationName).toBe('Rio de Janeiro');
      expect(forecast.stationDistanceKm).toBe(2.4);
      expect(forecast.stationSource).toBe('Marinha do Brasil');
      expect(forecast.utcOffsetSeconds).toBe(-10800);
      expect(forecast.curvePoints).toHaveLength(145);
      expect(forecast.curvePoints.every((p) => Number.isFinite(p.heightMeters))).toBe(true);

      expect(forecast.extremes.map((e) => ({
        timeLabel: e.timeLabel,
        heightMeters: Number(e.heightMeters.toFixed(2)),
        type: e.type,
      }))).toEqual([
        { timeLabel: '04:51', heightMeters: 0.52, type: 'Low' },
        { timeLabel: '08:47', heightMeters: 0.86, type: 'High' },
        { timeLabel: '16:57', heightMeters: 0.52, type: 'Low' },
        { timeLabel: '21:21', heightMeters: 0.94, type: 'High' },
      ]);

      expect(forecast.stage).toBe('Falling');
      expect(forecast.nextTurn?.timeLabel).toBe('16:57');
      expect(forecast.nextTurn?.type).toBe('Low');
      expect(forecast.nextTurn?.isTomorrow).toBe(false);
    });

    it('uses official Marinha do Brasil table on 2027-01-02 (full table bracket)', () => {
      const nowMs = Date.parse('2027-01-01T12:00:00-03:00');
      const forecast = buildStationTideForecast(rioPayload, null, nowMs, 1);

      expect(forecast).not.toBeNull();
      if (!forecast) return;

      expect(forecast.dayOffset).toBe(1);
      expect(forecast.dateKey).toBe('2027-01-02');
      expect(forecast.extremes.map((e) => ({
        timeLabel: e.timeLabel,
        heightMeters: Number(e.heightMeters.toFixed(2)),
        type: e.type,
      }))).toEqual([
        { timeLabel: '05:51', heightMeters: 0.55, type: 'Low' },
        { timeLabel: '09:59', heightMeters: 0.87, type: 'High' },
        { timeLabel: '17:55', heightMeters: 0.44, type: 'Low' },
        { timeLabel: '22:59', heightMeters: 0.94, type: 'High' },
      ]);
      expect(forecast.nextTurn).toEqual(forecast.extremes[0]);
    });

    it('uses @neaps/tide-predictor harmonic engine with chart datum z0 on 2026-12-30', () => {
      const nowMs = Date.parse('2026-12-30T15:30:00-03:00');
      const forecast = buildStationTideForecast(rioPayload, null, nowMs, 0);

      expect(forecast).not.toBeNull();
      if (!forecast) return;

      expect(forecast.dateKey).toBe('2026-12-30');
      expect(forecast.displayDateLabel).toBe('Wed, Dec 30');
      expect(forecast.curvePoints).toHaveLength(145);
      expect(forecast.minHeightMeters).toBeGreaterThanOrEqual(0.1);
      expect(forecast.maxHeightMeters).toBeLessThanOrEqual(1.4);
      expect(forecast.currentHeightMeters).toBeGreaterThan(0);
      expect(forecast.extremes.length).toBeGreaterThanOrEqual(4);
      expect(forecast.stage).toBe('Rising');
      expect(forecast.nextTurn?.type).toBe('High');
      expect(forecast.nextTurn?.timeLabel).toBe('19:02');
      expect(forecast.nextTurn?.isTomorrow).toBe(false);
    });

    it('applies height ratio and time offsets cleanly for secondary stations', () => {
      const basePayload: StationTidePayload = {
        station: {
          tz: 'America/Sao_Paulo',
          src: 'TICON-4',
          z0: rioStation.z0,
          lo: rioStation.lo,
          hi: rioStation.hi,
          c: rioStation.c,
        },
        stationName: 'Reference Port',
        distanceKm: 1,
        table: null,
      };
      const secondaryPayload: StationTidePayload = {
        station: {
          ...basePayload.station,
          off: {
            height: { high: 1.1, low: 0.9, type: 'ratio' },
            time: { high: 15, low: -10 },
          },
        },
        stationName: 'Secondary Port',
        distanceKm: 5,
        table: null,
      };

      const nowMs = Date.parse('2026-12-30T12:00:00-03:00');
      const base = buildStationTideForecast(basePayload, null, nowMs, 0);
      const secondary = buildStationTideForecast(secondaryPayload, null, nowMs, 0);

      expect(base).not.toBeNull();
      expect(secondary).not.toBeNull();
      if (!base || !secondary) return;

      const baseFirstLow = base.extremes.find((e) => e.type === 'Low');
      const secFirstLow = secondary.extremes.find((e) => e.type === 'Low');
      const baseFirstHigh = base.extremes.find((e) => e.type === 'High');
      const secFirstHigh = secondary.extremes.find((e) => e.type === 'High');

      expect(baseFirstLow && secFirstLow).toBeTruthy();
      expect(baseFirstHigh && secFirstHigh).toBeTruthy();
      if (baseFirstLow && secFirstLow) {
        expect(secFirstLow.minuteOfDay - baseFirstLow.minuteOfDay).toBe(-10);
        expect(secFirstLow.heightMeters).toBeCloseTo(baseFirstLow.heightMeters * 0.9, 2);
      }
      if (baseFirstHigh && secFirstHigh) {
        expect(secFirstHigh.minuteOfDay - baseFirstHigh.minuteOfDay).toBe(15);
        expect(secFirstHigh.heightMeters).toBeCloseTo(baseFirstHigh.heightMeters * 1.1, 2);
      }
    });

    it('sorts secondary-station extremes chronologically and picks the right nextTurn with asymmetric time offsets', () => {
      const asymmetricPayload: StationTidePayload = {
        station: {
          tz: 'America/Sao_Paulo',
          src: 'TICON-4',
          z0: rioStation.z0,
          lo: rioStation.lo,
          hi: rioStation.hi,
          c: rioStation.c,
          off: {
            height: { high: 1.0, low: 1.0, type: 'ratio' },
            time: { high: -388, low: -661 },
          },
        },
        stationName: 'Asymmetric Secondary Port',
        distanceKm: 12,
        table: null,
      };

      const nowMs = Date.parse('2026-12-30T10:00:00-03:00');
      const forecast = buildStationTideForecast(asymmetricPayload, null, nowMs, 0);

      expect(forecast).not.toBeNull();
      if (!forecast) return;

      expect(forecast.extremes.length).toBeGreaterThanOrEqual(4);
      for (let i = 1; i < forecast.extremes.length; i += 1) {
        const prev = forecast.extremes[i - 1];
        const curr = forecast.extremes[i];
        expect(curr && prev && curr.minuteOfDay >= prev.minuteOfDay).toBe(true);
      }

      const expectedNext = forecast.extremes.find((e) => e.minutesFromNow > 15);
      expect(expectedNext).toBeDefined();
      expect(forecast.nextTurn?.timeLabel).toBe(expectedNext?.timeLabel);
      expect(forecast.nextTurn?.type).toBe(expectedNext?.type);
    });

    it('handles DST transition day and tomorrow across Australia/Sydney', () => {
      const sydneyPayload: StationTidePayload = {
        station: {
          tz: 'Australia/Sydney',
          src: 'TICON-4',
          z0: 0.9,
          lo: 0.0,
          hi: 2.0,
          c: [
            ['M2', 0.55, 240],
            ['S2', 0.14, 265],
            ['K1', 0.16, 120],
          ],
        },
        stationName: 'Sydney',
        distanceKm: 3.1,
        table: null,
      };

      // 2026-04-04 22:00 UTC is 2026-04-05 09:00 AEDT (fall-back 25h day in Sydney!)
      const nowMs = Date.parse('2026-04-04T22:00:00Z');
      const today = buildStationTideForecast(sydneyPayload, null, nowMs, 0);
      const tomorrow = buildStationTideForecast(sydneyPayload, null, nowMs, 1);

      expect(today).not.toBeNull();
      expect(tomorrow).not.toBeNull();
      expect(today?.dateKey).toBe('2026-04-05');
      expect(today?.utcOffsetSeconds).toBe(10 * 3600);
      expect(today?.curvePoints).toHaveLength(145);
      expect(today?.curvePoints[0]?.timeLabel).toBe('00:00');
      expect(today?.curvePoints[144]?.timeLabel).toBe('24:00');
      expect(tomorrow?.dateKey).toBe('2026-04-06');
      expect(tomorrow?.curvePoints).toHaveLength(145);
    });

    it('computes proportional nowMinuteOfDay on a 23h DST spring-forward day while preserving wall-clock nowTimeLabel', () => {
      const newYorkPayload: StationTidePayload = {
        station: {
          tz: 'America/New_York',
          src: 'TICON-4',
          z0: 0.9,
          lo: 0.0,
          hi: 2.0,
          c: [
            ['M2', 0.55, 240],
            ['S2', 0.14, 265],
            ['K1', 0.16, 120],
          ],
        },
        stationName: 'The Battery, NY',
        distanceKm: 1.5,
        table: null,
      };

      // 2026-03-08 is a 23h spring-forward day in America/New_York (05:00Z -> 04:00Z next day).
      // 07:00Z is 03:00 EDT (2h into a 23h day -> round((2/23) * 1440) = 125).
      const nowMs = Date.parse('2026-03-08T07:00:00Z');
      const forecast = buildStationTideForecast(newYorkPayload, null, nowMs, 0);

      expect(forecast).not.toBeNull();
      expect(forecast?.dateKey).toBe('2026-03-08');
      expect(forecast?.nowMinuteOfDay).toBe(125);
      expect(forecast?.nowTimeLabel).toBe('03:00');
    });

    it('overlays waveData onto curve, extremes, and bounds, and nulls them when waveData is null', () => {
      const nowMs = Date.parse('2026-12-30T15:00:00-03:00');
      const waveData = makeWaveData('2026-12-29T00:00:00', 96, -10800, (hour) => {
        if (hour < 24 || hour > 48) return 0.9;
        return 0.4 + ((hour - 24) / 24) * 0.8;
      });

      const withWaves = buildStationTideForecast(rioPayload, waveData, nowMs, 0);
      const withoutWaves = buildStationTideForecast(rioPayload, null, nowMs, 0);

      expect(withWaves).not.toBeNull();
      expect(withoutWaves).not.toBeNull();
      if (!withWaves || !withoutWaves) return;

      expect(withWaves.minWaveMeters).toBeCloseTo(0.4, 5);
      expect(withWaves.maxWaveMeters).toBeCloseTo(1.2, 5);
      expect(withWaves.currentWaveMeters).toBeCloseTo(0.9, 5);
      expect(withWaves.extremes.every((e) => e.waveMeters !== null)).toBe(true);

      expect(withoutWaves.minWaveMeters).toBeNull();
      expect(withoutWaves.maxWaveMeters).toBeNull();
      expect(withoutWaves.currentWaveMeters).toBeNull();
      expect(withoutWaves.extremes.every((e) => e.waveMeters === null)).toBe(true);
      expect(withoutWaves.curvePoints.every((p) => p.waveMeters === null)).toBe(true);
    });
  });
});
