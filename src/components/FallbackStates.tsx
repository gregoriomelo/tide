export interface QuickPickCity {
  name: string;
  subtitle: string;
  latitude: number;
  longitude: number;
}

export const QUICK_PICK_CITIES: readonly QuickPickCity[] = [
  { name: 'Rio de Janeiro', subtitle: 'BR', latitude: -22.9068, longitude: -43.1729 },
  { name: 'Florianópolis', subtitle: 'BR', latitude: -27.5954, longitude: -48.548 },
  { name: 'Santa Monica', subtitle: 'US', latitude: 34.0195, longitude: -118.4912 },
];

export function LoadingSkeleton() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading tide forecast">
      <span className="sr-only">Loading tide forecast</span>
      <div className="skeleton-hero" aria-hidden="true">
        <div className="skeleton skeleton-eyebrow" />
        <div className="skeleton skeleton-display" />
        <div className="skeleton skeleton-summary" />
      </div>
      <div className="skeleton skeleton-curve" aria-hidden="true" />
      <div className="skeleton-wave" aria-hidden="true">
        <div className="skeleton skeleton-wave-band" />
      </div>
      <div className="skeleton-celestial" aria-hidden="true">
        <div className="skeleton-celestial-item">
          <div className="skeleton skeleton-celestial-label" />
          <div className="skeleton skeleton-celestial-value" />
        </div>
        <div className="skeleton-celestial-item">
          <div className="skeleton skeleton-celestial-label" />
          <div className="skeleton skeleton-celestial-value" />
        </div>
        <div className="skeleton-celestial-item">
          <div className="skeleton skeleton-celestial-label" />
          <div className="skeleton skeleton-celestial-value" />
        </div>
      </div>
    </div>
  );
}

export interface LocationPromptProps {
  reason?: string;
  onPickCity: (city: QuickPickCity) => void;
}

export function LocationPrompt({ reason, onPickCity }: LocationPromptProps) {
  const promptText = reason ?? 'Allow location or enter a coastal city';

  return (
    <section className="fallback-state" aria-label="Choose a coastal location">
      <p className="fallback-message">{promptText}</p>
      <div className="fallback-quick-picks" role="group" aria-label="Quick-pick coastal cities">
        {QUICK_PICK_CITIES.map((city) => (
          <button
            key={city.name}
            type="button"
            className="fallback-link"
            onClick={() => onPickCity(city)}
          >
            {city.name}
          </button>
        ))}
      </div>
    </section>
  );
}

export interface InlandNoticeProps {
  cityName: string;
}

export function InlandNotice({ cityName }: InlandNoticeProps) {
  return (
    <section className="fallback-state" role="status" aria-live="polite">
      <p className="fallback-message">
        No coastal tide data for {cityName} — try a coastal city nearby.
      </p>
    </section>
  );
}

export interface ErrorNoticeProps {
  message?: string;
  onRetry: () => void;
}

export function ErrorNotice({ message, onRetry }: ErrorNoticeProps) {
  const errorText = message ?? "Couldn't reach tide forecast.";

  return (
    <section className="fallback-state" role="alert">
      <p className="fallback-message">{errorText}</p>
      <button type="button" className="fallback-button" onClick={onRetry}>
        Try again
      </button>
    </section>
  );
}
