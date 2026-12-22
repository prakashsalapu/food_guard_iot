import { useEffect, useRef, useState } from 'react';
import { loadGoogleMaps, onMapsFailure } from '../lib/google-maps';

export function PlacesSearch({ onSelect }: { onSelect: (prediction: google.maps.places.PlacePrediction) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const select = useRef(onSelect); select.current = onSelect;
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    let widget: google.maps.places.PlaceAutocompleteElement | undefined;
    const off = onMapsFailure(() => { if (active) setError('Google address search could not authenticate. Check the key, restrictions and quota.'); });
    void loadGoogleMaps().then(async maps => {
      const { PlaceAutocompleteElement } = await maps.importLibrary('places') as google.maps.PlacesLibrary;
      if (!active || !host.current) return;
      widget = new PlaceAutocompleteElement({ placeholder: 'Search for an address, village or landmark' });
      widget.setAttribute('aria-label', 'Search Google Maps for an address');
      widget.addEventListener('gmp-select', event => select.current((event as google.maps.places.PlacePredictionSelectEvent).placePrediction));
      widget.addEventListener('gmp-error', () => { if (active) setError('Google address search is unavailable. Check your connection or quota and try again.'); });
      host.current.appendChild(widget); setReady(true);
    }).catch(() => { if (active) setError('Google address search could not load. Check your connection and map configuration.'); });
    return () => { active = false; off(); widget?.remove(); };
  }, []);
  return <div className="fg-places-search"><div ref={host} />{!ready && !error && <span role="status">Loading address search…</span>}{error && <span role="alert">{error}</span>}</div>;
}
