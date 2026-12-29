import type { CelestialTimes, DayOffset } from '../types/tide';
import { CelestialIcon, type CelestialSymbolKind } from './CelestialIcons';

export interface CelestialStripProps {
  celestial: CelestialTimes;
  dayOffset: DayOffset;
}

interface CelestialItem {
  kind: CelestialSymbolKind;
  label: string;
  value: string | null;
  emptyLabel: string;
}

export function CelestialStrip({ celestial, dayOffset }: CelestialStripProps) {
  const items: CelestialItem[] = [
    { kind: 'sunrise', label: 'Sunrise', value: celestial.sunriseLabel, emptyLabel: 'No sunrise' },
    { kind: 'sunset', label: 'Sunset', value: celestial.sunsetLabel, emptyLabel: 'No sunset' },
    { kind: 'moonrise', label: 'Moonrise', value: celestial.moonriseLabel, emptyLabel: 'No moonrise' },
  ];

  return (
    <section
      className="celestial-strip"
      aria-label={dayOffset === 1 ? "Tomorrow's sun and moon times" : "Today's sun and moon times"}
    >
      <dl className="celestial-grid">
        {items.map((item) => {
          const isEmpty = item.value === null;
          return (
            <div key={item.label} className="celestial-item">
              <dt className="celestial-label">
                <CelestialIcon kind={item.kind} className="celestial-icon" />
                <span>{item.label}</span>
              </dt>
              <dd className={isEmpty ? 'celestial-value is-empty' : 'celestial-value'}>
                {isEmpty ? (
                  <>
                    <span aria-hidden="true">{'\u2014'}</span>
                    <span className="sr-only">{item.emptyLabel}</span>
                  </>
                ) : (
                  item.value
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
