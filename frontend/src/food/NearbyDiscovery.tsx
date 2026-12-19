import { useEffect, useRef, useState, type ComponentType, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { MapPin, Radar, Search, SlidersHorizontal, X } from 'lucide-react';
import { authApi } from '../auth/api';
import { Button, Card, EmptyState } from '../components/ui/foundation';
import { foodApi, foodKeys, label, selectableCategories, type Filters, type Food } from './api';
import { Failure } from './shared';

type Sort = 'nearest' | 'latest' | 'quantity';
type Draft = { category: string; unit: string; minQuantity: string; maxQuantity: string; useByAfter: string; sort: Sort };
const emptyDraft: Draft = { category: '', unit: '', minQuantity: '', maxQuantity: '', useByAfter: '', sort: 'nearest' };
const quantityPattern = /^[0-9]{1,9}(\.[0-9]{1,3})?$/;
function localDate(value: string) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '';
  return new Date(time - new Date(time).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
function fromParams(params: URLSearchParams): Draft {
  const sort = params.get('sort');
  return { category: params.get('category') ?? '', unit: params.get('unit') ?? '', minQuantity: params.get('minQuantity') ?? '', maxQuantity: params.get('maxQuantity') ?? '', useByAfter: localDate(params.get('useByAfter') ?? ''), sort: sort === 'latest' || sort === 'quantity' ? sort : 'nearest' };
}

export function NearbyDiscovery({ LotCard }: { LotCard: ComponentType<{ lot: Food; role: 'orphanage' }> }) {
  const [params, setParams] = useSearchParams();
  const applied = fromParams(params);
  const [draft, setDraft] = useState<Draft>(applied);
  const [panelOpen, setPanelOpen] = useState(false);
  const [validation, setValidation] = useState('');
  const [search, setSearch] = useState('');
  const [started, setStarted] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const profile = useQuery({ queryKey: ['private', 'profile'], queryFn: authApi.profile });
  const filters: Filters = { radiusM: '5000' };
  for (const key of ['category', 'unit', 'minQuantity', 'maxQuantity', 'useByAfter'] as const) {
    const value = params.get(key);
    if (value) filters[key] = value;
  }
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
  useEffect(() => {
    if (!panelOpen) return;
    panel.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { setPanelOpen(false); filterButton.current?.focus(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panelOpen]);
  const rows = (results.data ?? []).filter((lot) => [lot.description, label(lot.category), ...(lot.foodTags ?? [])].join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  rows.sort((a, b) => applied.sort === 'latest'
    ? Date.parse(b.preparedAt) - Date.parse(a.preparedAt)
    : applied.sort === 'quantity'
      ? Number(b.quantity) - Number(a.quantity)
      : (a.distanceM ?? Infinity) - (b.distanceM ?? Infinity));
  const close = () => { setPanelOpen(false); filterButton.current?.focus(); };
  const apply = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if ([draft.minQuantity, draft.maxQuantity].some(value => value && (!quantityPattern.test(value) || Number(value) <= 0)) || (draft.minQuantity && draft.maxQuantity && Number(draft.minQuantity) > Number(draft.maxQuantity))) {
      setValidation('Enter positive quantities with a maximum at least as large as the minimum.');
      return;
    }
    const next = new URLSearchParams();
    for (const key of ['category', 'unit', 'minQuantity', 'maxQuantity', 'useByAfter'] as const) {
      const value = draft[key];
      if (value) next.set(key, key === 'useByAfter' ? new Date(value).toISOString() : value);
    }
    if (draft.sort !== 'nearest') next.set('sort', draft.sort);
    setParams(next);
    setValidation('');
    close();
  };
  return <div className="nearby-discovery">
    <header className="nearby-heading"><p className="nearby-eyebrow">ORPHANAGE WORKSPACE</p><h1>Discover food</h1><p><MapPin size={16} aria-hidden="true" /> Discover donations within 5 km of your registered location</p></header>
    {profile.data && !profile.data.capacities.some(c => Number(c.maximum) > Number(c.reserved)) && <Card className="nearby-capacity"><p>Set receiving capacity to discover food and receive nearby donation notifications.</p><Link to="/account/profile/edit">Set receiving capacity</Link></Card>}
    <div className="nearby-toolbar">
      <label className="nearby-search"><Search size={18} aria-hidden="true" /><span className="nearby-sr-only">Search food</span><input type="search" placeholder="Search food" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <button ref={filterButton} className="nearby-filter-trigger" type="button" aria-haspopup="dialog" aria-expanded={panelOpen} onClick={() => { setDraft(applied); setValidation(''); setPanelOpen(true); }}><SlidersHorizontal size={18} aria-hidden="true" /><span>Sort &amp; Filter</span></button>
    </div>
    {panelOpen && <div className="nearby-overlay" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
      <div className="nearby-panel" role="dialog" aria-modal="true" aria-labelledby="nearby-filter-title" ref={panel} tabIndex={-1}>
        <div className="nearby-panel-header"><div><span>PERSONALISE YOUR RESULTS</span><h2 id="nearby-filter-title">Sort &amp; Filter</h2></div><button type="button" onClick={close} aria-label="Close filters"><X size={20} /></button></div>
        <form onSubmit={apply} className="nearby-filter-form">
          <label>Sort by<select value={draft.sort} onChange={e => setDraft({ ...draft, sort: e.target.value as Sort })}><option value="nearest">Nearest first</option><option value="latest">Latest prepared</option><option value="quantity">Largest quantity (numeric)</option></select></label>
          <label>Category<select value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })}><option value="">All categories</option>{selectableCategories.map(value => <option key={value} value={value}>{label(value)}</option>)}</select></label>
          <label>Unit<select value={draft.unit} onChange={e => setDraft({ ...draft, unit: e.target.value })}><option value="">All units</option><option value="SERVING">Servings</option><option value="KG">Kilograms</option></select></label>
          <div className="nearby-quantity"><label>Minimum quantity<input inputMode="decimal" value={draft.minQuantity} placeholder="No minimum" onChange={e => setDraft({ ...draft, minQuantity: e.target.value })} /></label><label>Maximum quantity<input inputMode="decimal" value={draft.maxQuantity} placeholder="No maximum" onChange={e => setDraft({ ...draft, maxQuantity: e.target.value })} /></label></div>
          <label>Use-by after<input type="datetime-local" value={draft.useByAfter} onChange={e => setDraft({ ...draft, useByAfter: e.target.value })} /></label>
          {validation && <p className="nearby-validation" role="alert">{validation}</p>}
          <div className="nearby-panel-actions"><Button type="button" variant="secondary" onClick={() => { setDraft(emptyDraft); setParams({}); setValidation(''); close(); }}>Clear</Button><Button type="submit">Apply filters</Button></div>
        </form>
      </div>
    </div>}
    {!started || results.isFetching ? <section className="nearby-intro" aria-live="polite">
      <div className={`nearby-radar${results.isFetching ? ' is-searching' : ''}`} aria-hidden="true"><span /><span /><span /><div><MapPin size={39} strokeWidth={1.8} /></div></div>
      <h2>{results.isFetching ? 'Searching nearby' : 'Find food near you'}</h2><p>{results.isFetching ? 'Looking for available donations around your location.' : 'Discover available surplus food from donors around your location.'}</p>
      <Button type="button" className="nearby-discover-button" disabled={results.isFetching} onClick={() => { if (started) void results.refetch(); else setStarted(true); }}><Radar size={18} /> {results.isFetching ? 'Searching…' : 'Discover Nearby Food'}</Button>
    </section> : results.isError ? <Failure error={results.error} retry={() => results.refetch()} /> : <section className="nearby-results"><div className="nearby-results-heading"><div><p className="nearby-eyebrow">YOUR LOCAL COMMUNITY</p><h2>Available nearby</h2><p>{rows.length} {rows.length === 1 ? 'donation' : 'donations'} found</p></div><button type="button" onClick={() => void results.refetch()}><Radar size={16} /> Search again</button></div>
      {rows.length ? <div className="food-grid">{rows.map(lot => <LotCard key={lot.id} lot={lot} role="orphanage" />)}</div> : <EmptyState title="No matching donations nearby" description="Try adjusting your search or filters, or check your receiving capacity and return later." />}
    </section>}
  </div>;
}
