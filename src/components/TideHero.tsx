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
  const isTomorrow = forecast.dayOffset === 1;

  if (previewPoint) {
    const previewTime = buildTimeLabel(previewPoint.timeLabel, forecast.timezoneAbbreviation);
    const previewEyebrow = isTomorrow ? `TOMORROW · ${previewTime}` : `AT ${previewTime}`;
    const previewHeight = formatHeight(previewPoint.heightMeters, unit);
    const previewSummary =
      previewPoint.waveMeters !== null
        ? formatWave(previewPoint.waveMeters, unit)
        : isTomorrow
          ? "Scrubbing tomorrow's tide"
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

  if (isTomorrow) {
    const dateAndTz = [forecast.displayDateLabel, forecast.timezoneAbbreviation]
      .filter(Boolean)
      .join(' ');
    const eyebrow = `TOMORROW · ${dateAndTz}`;
    const minLabel = formatHeight(forecast.minHeightMeters, unit);
    const maxLabel = formatHeight(forecast.maxHeightMeters, unit);
    const firstTurn = forecast.extremes[0];
    const summaryLine = firstTurn
      ? `First ${firstTurn.type.toLowerCase()} at ${firstTurn.timeLabel} · ${formatHeight(firstTurn.heightMeters, unit)}`
      : 'No high or low turns detected tomorrow';

    return (
      <section className="tide-hero" aria-label="Tomorrow's tide">
        <p className="eyebrow tabular-nums tide-hero-eyebrow">{eyebrow}</p>
        <div className="tide-hero-primary is-range">
          <span className="tide-hero-range-value tabular-nums">{minLabel}</span>
          <span className="tide-hero-range-sep" aria-hidden="true">
            {'\u2013'}
          </span>
          <span className="sr-only"> to </span>
          <span className="tide-hero-range-value tabular-nums">{maxLabel}</span>
        </div>
        <p className="tide-hero-summary tabular-nums">{summaryLine}</p>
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
