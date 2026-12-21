import { useState, type ComponentType } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { MapPin, Radar, RefreshCw } from 'lucide-react';
import { Button, EmptyState } from '../components/ui/foundation';
import { foodApi, foodKeys, type Filters, type Food } from './api';
import { Failure } from './shared';

const filters: Filters = { radiusM: '5000' };

export function DiscoveryRadar({ searching = false, compact = false }: { searching?: boolean; compact?: boolean }) {
  return <div className={`nearby-radar${searching ? ' is-searching' : ''}${compact ? ' nearby-radar--compact' : ''}`} aria-hidden="true"><span /><span /><span /><div><MapPin size={compact ? 18 : 39} strokeWidth={1.8} /></div></div>;
}

export function NearbyDiscovery({ LotCard }: { LotCard: ComponentType<{ lot: Food; role: 'orphanage' }> }) {
  const location = useLocation();
  const [started, setStarted] = useState(() => location.state?.discover === true);
  const results = useQuery({
    queryKey: [...foodKeys.list('orphanage', filters), 'discovery'],
    enabled: started,
    queryFn: async () => {
      const all: Food[] = [];
      let cursor: string | undefined;
      do {
        const page = await foodApi.list(filters, cursor);
        all.push(...page.data);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return all;
    },
  });
  const rows = [...(results.data ?? [])].sort((a, b) => (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity));
  return <div className="nearby-discovery">
    <header className="nearby-heading"><p className="nearby-eyebrow">ORPHANAGE WORKSPACE</p><h1>Discover food</h1><p><MapPin size={16} aria-hidden="true" /> Discover donations within 5 km of your registered location</p></header>
    {!started || (results.isFetching && !results.data) ? <section className="nearby-intro" aria-live="polite">
      <DiscoveryRadar searching={results.isFetching} />
      <h2>{results.isFetching ? 'Searching nearby' : 'Find food near you'}</h2><p>{results.isFetching ? 'Looking for available donations around your location.' : 'Discover available surplus food from donors around your location.'}</p>
      <Button type="button" className="nearby-discover-button" disabled={results.isFetching} onClick={() => setStarted(true)}><Radar size={18} /> {results.isFetching ? 'Searching…' : 'Discover Nearby Food'}</Button>
    </section> : results.isError && !results.data ? <Failure error={results.error} retry={() => results.refetch()} /> : <section className="nearby-results"><div className="nearby-results-heading"><div><p className="nearby-eyebrow">YOUR LOCAL COMMUNITY</p><h2>Available nearby</h2><p>{rows.length} {rows.length === 1 ? 'donation' : 'donations'} found</p></div><div className="nearby-refresh">{results.isFetching && <><DiscoveryRadar searching compact /><span className="nearby-sr-only" role="status">Refreshing results</span></>}<button type="button" disabled={results.isFetching} onClick={() => void results.refetch()}><RefreshCw size={16} /> Refresh Results</button></div></div>
      {results.isError && <Failure error={results.error} retry={() => results.refetch()} />}
      {rows.length ? <div className="food-grid">{rows.map(lot => <LotCard key={lot.id} lot={lot} role="orphanage" />)}</div> : <EmptyState title="No donations nearby" description="There are no eligible food donations within 5 km right now. Please check again later." />}
    </section>}
  </div>;
}
