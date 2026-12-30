import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StationIndexEntry, StationRecord } from '../types/tide';
import {
  clearStationCache,
  distanceKm,
  findNearestStation,
  loadNearestStation,
  MAX_STATION_DISTANCE_KM,
  parseNavyTable,
} from './stationApi';

const sampleIndex: StationIndexEntry[] = [
  [-22.8967, -43.1333, 'Rio de Janeiro', '6-13', 0],
  [-23.9608, -46.3336, 'Santos', '6-13', 1],
  [38.7167, -9.1333, 'Lisbon', '12-17', 0],
];

const sampleRioStation: StationRecord = {
  tz: 'America/Sao_Paulo',
  src: 'Marinha do Brasil',
  z0: 0.73,
  lo: -0.29,
  hi: 1.6,
  table: 'rio-de-janeiro.txt',
  c: [['M2', 0.3439, 174.8]],
};

const sampleLisbonStation: StationRecord = {
  tz: 'Europe/Lisbon',
  src: 'TICON-4',
  z0: 2.0,
  lo: 0.2,
  hi: 3.8,
  c: [['M2', 1.1, 60]],
};

const sampleNavyTableText = `
2027-01-01 0451 52 0847 86 1657 52 2121 94

2027-01-02 0551 55 0959 87 1755 44 2259 94
2027-01-21 0302 135 0857 36 1408 112 2106 -9
`;

describe('stationApi', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    clearStationCache();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    clearStationCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('distanceKm', () => {
    it('returns 0 for identical coordinates and accurate haversine distance otherwise', () => {
      expect(distanceKm(-22.9, -43.17, -22.9, -43.17)).toBe(0);
      // Rio de Janeiro to Santos is ~345 km
      const km = distanceKm(-22.8967, -43.1333, -23.9608, -46.3336);
      expect(km).toBeGreaterThan(340);
      expect(km).toBeLessThan(355);
    });

    it('handles antipodal coordinates without returning NaN', () => {
      const km = distanceKm(0, 0, 0, 180);
      expect(Number.isFinite(km)).toBe(true);
      expect(km).toBeCloseTo(20015.1, 0);
    });
  });

  describe('findNearestStation', () => {
    it('returns null for an empty index', () => {
      expect(findNearestStation([], -22.9, -43.17)).toBeNull();
    });

    it('returns the closest station match with name, cell, pos, and distance', () => {
      const match = findNearestStation(sampleIndex, -22.91, -43.17);
      expect(match).not.toBeNull();
      expect(match?.name).toBe('Rio de Janeiro');
      expect(match?.cell).toBe('6-13');
      expect(match?.pos).toBe(0);
      expect(match?.km).toBeLessThan(10);
    });
  });

  describe('parseNavyTable', () => {
    it('parses UTC-3 timestamps, signed cm heights, skips blank lines, and classifies high/low', () => {
      const events = parseNavyTable(sampleNavyTableText);
      expect(events).toHaveLength(12);

      expect(events[0]).toEqual({
        t: Date.parse('2027-01-01T04:51:00-03:00'),
        h: 0.52,
        high: false,
      });
      expect(events[1]).toEqual({
        t: Date.parse('2027-01-01T08:47:00-03:00'),
        h: 0.86,
        high: true,
      });
      expect(events[2]).toEqual({
        t: Date.parse('2027-01-01T16:57:00-03:00'),
        h: 0.52,
        high: false,
      });
      expect(events[3]).toEqual({
        t: Date.parse('2027-01-01T21:21:00-03:00'),
        h: 0.94,
        high: true,
      });
      expect(events[11]).toEqual({
        t: Date.parse('2027-01-21T21:06:00-03:00'),
        h: -0.09,
        high: false,
      });
    });

    it('returns an empty array for blank input', () => {
      expect(parseNavyTable('   \n\n  ')).toEqual([]);
    });
  });

  describe('loadNearestStation', () => {
    it('uses MAX_STATION_DISTANCE_KM of 300', () => {
      expect(MAX_STATION_DISTANCE_KM).toBe(300);
    });

    it('loads index, cell, and navy table, and caches repeated fetches', async () => {
      fetchMock
        .mockResolvedValueOnce(new Response(JSON.stringify(sampleIndex), { status: 200 }))
        .mockResolvedValueOnce(new Response(JSON.stringify([sampleRioStation]), { status: 200 }))
        .mockResolvedValueOnce(new Response(sampleNavyTableText, { status: 200 }));

      const first = await loadNearestStation(-22.91, -43.17);
      const second = await loadNearestStation(-22.92, -43.18);

      expect(first).not.toBeNull();
      expect(first?.stationName).toBe('Rio de Janeiro');
      expect(first?.station).toEqual(sampleRioStation);
      expect(first?.table).toHaveLength(12);
      expect(first?.distanceKm).toBeLessThan(10);

      expect(second?.stationName).toBe('Rio de Janeiro');
      expect(second?.table).toHaveLength(12);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(String(fetchMock.mock.calls[0]?.[0])).toBe('./data/index.json');
      expect(String(fetchMock.mock.calls[1]?.[0])).toBe('./data/stations/6-13.json');
      expect(String(fetchMock.mock.calls[2]?.[0])).toBe('./data/tables/rio-de-janeiro.txt');
    });

    it('returns null without loading a station cell when nearest station exceeds 300 km', async () => {
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(sampleIndex), { status: 200 }));

      // Inland Brazil (~1000+ km from Rio)
      const result = await loadNearestStation(-15.79, -47.88);
      expect(result).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('returns table: null when station has no navy table file', async () => {
      fetchMock
        .mockResolvedValueOnce(new Response(JSON.stringify(sampleIndex), { status: 200 }))
        .mockResolvedValueOnce(new Response(JSON.stringify([sampleLisbonStation]), { status: 200 }));

      const result = await loadNearestStation(38.72, -9.14);
      expect(result).not.toBeNull();
      expect(result?.stationName).toBe('Lisbon');
      expect(result?.table).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('evicts failed cache entries so a subsequent call retries', async () => {
      fetchMock
        .mockResolvedValueOnce(new Response('Server Error', { status: 500 }))
        .mockResolvedValueOnce(new Response(JSON.stringify(sampleIndex), { status: 200 }))
        .mockResolvedValueOnce(new Response(JSON.stringify([sampleLisbonStation]), { status: 200 }));

      await expect(loadNearestStation(38.72, -9.14)).rejects.toThrow(/500/);

      const retry = await loadNearestStation(38.72, -9.14);
      expect(retry?.stationName).toBe('Lisbon');
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('rejects with AbortError without poisoning shared cache for another caller', async () => {
      let resolveIndex: (res: Response) => void = () => {};
      const pendingIndex = new Promise<Response>((resolve) => {
        resolveIndex = resolve;
      });
      fetchMock
        .mockReturnValueOnce(pendingIndex)
        .mockResolvedValueOnce(new Response(JSON.stringify([sampleLisbonStation]), { status: 200 }));

      const controller = new AbortController();
      const abortedPromise = loadNearestStation(38.72, -9.14, controller.signal);
      const activePromise = loadNearestStation(38.72, -9.14);

      controller.abort();
      await expect(abortedPromise).rejects.toMatchObject({ name: 'AbortError' });

      resolveIndex(new Response(JSON.stringify(sampleIndex), { status: 200 }));
      const result = await activePromise;
      expect(result?.stationName).toBe('Lisbon');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('rejects immediately when passed an already-aborted signal', async () => {
      const controller = new AbortController();
      controller.abort();

      await expect(loadNearestStation(-22.91, -43.17, controller.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
