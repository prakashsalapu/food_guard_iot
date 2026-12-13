import { lazy, Suspense, useState } from 'react';
import { Check, MapPin, Navigation } from 'lucide-react';
import type { z } from 'zod';
import type { pointSchema } from './contracts';

export type ServiceLocation = z.infer<typeof pointSchema>;
const LocationMap = lazy(() => import('./LocationMap'));

// UI-02C can supply an explicitly consented browser fix through this same value/onChange contract.
export function LocationSelector({
  value,
  onChange,
  error,
}: {
  value?: ServiceLocation;
  onChange: (point: ServiceLocation) => void;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="auth-location-picker">
      <div className="auth-location-intro">
        <span>
          <MapPin size={23} strokeWidth={1.5} aria-hidden="true" />
        </span>
        <div>
          <h3>Your service location</h3>
          <p>
            Choose your organization’s location or the area you serve. This is
            separate from delivery tracking.
          </p>
        </div>
      </div>
      <button
        className="auth-location-open"
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="auth-location-map"
      >
        <MapPin size={18} aria-hidden="true" />
        {open
          ? 'Hide location map'
          : value
            ? 'Adjust selected location'
            : 'Choose on map'}
        <span aria-hidden="true">↗</span>
      </button>
      {open && (
        <div id="auth-location-map">
          <Suspense
            fallback={
              <p className="auth-availability" role="status">
                Loading location map…
              </p>
            }
          >
            <LocationMap value={value} onChange={onChange} />
          </Suspense>
        </div>
      )}
      <p
        className={`auth-location-status ${value ? 'has-location' : ''}`}
        role="status"
      >
        {value ? (
          <Check size={16} aria-hidden="true" />
        ) : (
          <MapPin size={16} aria-hidden="true" />
        )}
        {value
          ? 'Service location selected. You can adjust it before submitting.'
          : 'No location selected. A location is required to register.'}
      </p>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="auth-location-future">
        <button type="button" disabled>
          <Navigation size={16} aria-hidden="true" />
          Use my current location
        </button>
        <p>
          Automatic location detection isn’t available yet. Choose a pin on the
          map to continue.
        </p>
      </div>
    </div>
  );
}
