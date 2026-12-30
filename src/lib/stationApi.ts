import type {
  StationIndexEntry,
  StationMatch,
  StationRecord,
  StationTidePayload,
  TableEvent,
} from '../types/tide';

export const MAX_STATION_DISTANCE_KM = 300;

const INDEX_PATH = './data/index.json';
const cache = new Map<string, Promise<unknown>>();

function createAbortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function awaitWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  if (!signal) {
    return promise;
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

function fetchCached<T>(path: string, parse: (response: Response) => Promise<T>): Promise<T> {
  const existing = cache.get(path);
  if (existing) {
    return existing as Promise<T>;
  }

  const request = fetch(path)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`Station data request failed (${response.status}): ${path}`);
      }
      return parse(response);
    })
    .catch((error: unknown) => {
      if (cache.get(path) === request) {
        cache.delete(path);
      }
      throw error;
    });

  cache.set(path, request);
  return request;
}

/**
 * Clears the in-memory station data cache (used for deterministic unit tests).
 */
export function clearStationCache(): void {
  cache.clear();
}

/**
 * Great-circle Haversine distance between two coordinates in kilometers.
 */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const sinLat = Math.sin(((lat2 - lat1) * rad) / 2);
  const sinLon = Math.sin(((lon2 - lon1) * rad) / 2);
  const a = sinLat * sinLat + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * sinLon * sinLon;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
}

/**
 * Finds the nearest station entry in the compact spatial index.
 */
export function findNearestStation(
  index: readonly StationIndexEntry[],
  lat: number,
  lon: number,
): StationMatch | null {
  let best: StationMatch | null = null;
  for (const entry of index) {
    const [sLat, sLon, name, cell, pos] = entry;
    const km = distanceKm(lat, lon, sLat, sLon);
    if (!best || km < best.km) {
      best = { name, cell, pos, km };
    }
  }
  return best;
}

/**
 * Parses a Marinha do Brasil tide table (`YYYY-MM-DD HHMM cm ...`, UTC-3) into classified extremes.
 */
export function parseNavyTable(text: string): TableEvent[] {
  const events: Array<{ t: number; h: number }> = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    const parts = line.split(/\s+/);
    const datePart = parts[0];
    if (!datePart || parts.length < 3) {
      continue;
    }

    for (let i = 1; i + 1 < parts.length; i += 2) {
      const hm = parts[i];
      const cmRaw = parts[i + 1];
      if (!hm || hm.length !== 4 || !cmRaw) {
        continue;
      }

      const timestamp = Date.parse(`${datePart}T${hm.slice(0, 2)}:${hm.slice(2)}:00-03:00`);
      const heightMeters = Number(cmRaw) / 100;
      if (Number.isFinite(timestamp) && Number.isFinite(heightMeters)) {
        events.push({ t: timestamp, h: heightMeters });
      }
    }
  }

  return events.map((event, index) => {
    const prev = events[index - 1] ?? events[index + 1];
    const next = events[index + 1] ?? prev;
    return {
      t: event.t,
      h: event.h,
      high: prev !== undefined && next !== undefined ? 2 * event.h > prev.h + next.h : false,
    };
  });
}

/**
 * Loads the nearest harmonic tide station (and optional official Marinha do Brasil table) within 300 km.
 */
export async function loadNearestStation(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<StationTidePayload | null> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  const index = await awaitWithSignal(
    fetchCached<StationIndexEntry[]>(
      INDEX_PATH,
      async (response) => (await response.json()) as StationIndexEntry[],
    ),
    signal,
  );

  const match = findNearestStation(index, latitude, longitude);
  if (!match || match.km > MAX_STATION_DISTANCE_KM) {
    return null;
  }

  const records = await awaitWithSignal(
    fetchCached<StationRecord[]>(
      `./data/stations/${match.cell}.json`,
      async (response) => (await response.json()) as StationRecord[],
    ),
    signal,
  );

  const station = records[match.pos];
  if (!station) {
    return null;
  }

  let table: TableEvent[] | null = null;
  if (station.table) {
    table = await awaitWithSignal(
      fetchCached<TableEvent[]>(`./data/tables/${station.table}`, async (response) =>
        parseNavyTable(await response.text()),
      ),
      signal,
    );
  }

  return {
    station,
    stationName: match.name,
    distanceKm: match.km,
    table,
  };
}
