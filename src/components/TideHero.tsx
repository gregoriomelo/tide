import { formatDuration, formatHeight, formatWave } from '../lib/tideMath';
import type { TideForecast, TidePoint, Unit } from '../types/tide';

export interface TideHeroProps {
  forecast: TideForecast;
  unit: Unit;
  previewPoint: TidePoint | null;
}

function buildTimeLabel(timeLabel: string, timezoneAbbreviation: string): string {
  return [timeLabel, timezoneAbbreviation].filter(Boolean).join(' ');
}

function buildSummaryLine(forecast: TideForecast): string {
  const { stage, nextTurn } = forecast;
  const isAtExtreme = stage === 'High' || stage === 'Low';

  if (!nextTurn) {
    return isAtExtreme ? `${stage} tide now` : 'No upcoming turn in forecast';
  }

  const whenPrefix = nextTurn.isTomorrow ? 'tomorrow ' : '';
  const nextPhrase = `Next ${nextTurn.type.toLowerCase()} ${whenPrefix}at ${nextTurn.timeLabel} · in ${formatDuration(nextTurn.minutesFromNow)}`;

  if (isAtExtreme) {
    return `${stage} tide now · ${nextPhrase}`;
  }

  return nextPhrase;
}

export function TideHero({ forecast, unit, previewPoint }: TideHeroProps) {
  if (previewPoint) {
    const previewEyebrow = `AT ${buildTimeLabel(previewPoint.timeLabel, forecast.timezoneAbbreviation)}`;
    const previewHeight = formatHeight(previewPoint.heightMeters, unit);
    const previewSummary =
      previewPoint.waveMeters !== null
        ? formatWave(previewPoint.waveMeters, unit)
        : "Scrubbing today's tide";

    return (
      <section className="tide-hero" aria-label="Tide preview">
        <p className="eyebrow tabular-nums tide-hero-eyebrow is-preview">
          <span className="tide-hero-dot" aria-hidden="true" />
          {previewEyebrow}
        </p>
        <div className="tide-hero-primary">
          <span className="tide-hero-height tabular-nums is-preview">{previewHeight}</span>
        </div>
        <p className="tide-hero-summary tabular-nums">{previewSummary}</p>
      </section>
    );
  }

  const eyebrow = `TIDE NOW · ${buildTimeLabel(forecast.nowTimeLabel, forecast.timezoneAbbreviation)}`;
  const heightLabel = formatHeight(forecast.currentHeightMeters, unit);
  const summaryLine = buildSummaryLine(forecast);

  return (
    <section className="tide-hero" aria-label="Current tide">
      <p className="eyebrow tabular-nums tide-hero-eyebrow">{eyebrow}</p>
      <div className="tide-hero-primary">
        <span className="tide-hero-stage">{forecast.stage}</span>
        <span className="tide-hero-height tabular-nums">{heightLabel}</span>
      </div>
      <p className="tide-hero-summary tabular-nums">{summaryLine}</p>
    </section>
  );
}
