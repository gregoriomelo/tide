export type Unit = 'm' | 'ft';

export type TideStage = 'Rising' | 'Falling' | 'High' | 'Low';

export type ExtremeType = 'High' | 'Low';

export type DayOffset = 0 | 1;

export interface LocationTarget {
  name: string;
  subtitle?: string;
  latitude: number;
  longitude: number;
  source: 'gps' | 'search';
}

export interface GeocodingResult {
  id: number;
  name: string;
  admin1?: string;
  country?: string;
  countryCode?: string;
  latitude: number;
  longitude: number;
}

export interface MarineApiResponse {
  latitude: number;
  longitude: number;
  utc_offset_seconds: number;
  timezone: string;
  timezone_abbreviation: string;
  hourly: {
    time: string[];
    sea_level_height_msl: (number | null)[];
    wave_height: (number | null)[];
  };
}

export interface TidePoint {
  minuteOfDay: number;
  timeLabel: string;
  heightMeters: number;
  waveMeters: number | null;
}

export interface TideExtreme {
  type: ExtremeType;
  minuteOfDay: number;
  timeLabel: string;
  heightMeters: number;
  waveMeters: number | null;
  isPast: boolean;
  isTomorrow: boolean;
  minutesFromNow: number;
}

export interface TideForecast {
  dayOffset: DayOffset;
  dateKey: string;
  displayDateLabel: string;
  timezoneAbbreviation: string;
  nowMinuteOfDay: number;
  nowTimeLabel: string;
  currentHeightMeters: number;
  currentWaveMeters: number | null;
  stage: TideStage;
  nextTurn: TideExtreme | null;
  extremes: TideExtreme[];
  curvePoints: TidePoint[];
  minHeightMeters: number;
  maxHeightMeters: number;
  minWaveMeters: number | null;
  maxWaveMeters: number | null;
}

export interface NightInterval {
  startMinute: number;
  endMinute: number;
}

export interface CelestialTimes {
  sunriseMinute: number | null;
  sunriseLabel: string | null;
  sunsetMinute: number | null;
  sunsetLabel: string | null;
  moonriseMinute: number | null;
  moonriseLabel: string | null;
  nightIntervals: NightInterval[];
}
