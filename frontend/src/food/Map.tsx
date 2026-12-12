import { lazy, Suspense, useState } from 'react';
import { Button, Skeleton } from '../components/ui/foundation';
import type { MapProps } from './MapCanvas';
const Canvas = lazy(() => import('./MapCanvas'));
export function FoodMap(props: MapProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="food-map-panel">
      <Button
        variant="secondary"
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? 'Hide map' : 'Show map'}
      </Button>
      {open && (
        <Suspense fallback={<Skeleton label="Loading map" />}>
          <Canvas {...props} />
        </Suspense>
      )}
    </div>
  );
}
