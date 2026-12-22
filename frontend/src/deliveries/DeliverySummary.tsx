import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Skeleton } from '../components/ui/foundation';
import { amount } from '../food/api';
import { Failure } from '../food/shared';
import { deliveryApi, keys, type Job } from '../volunteer/api';
import { arrivalEstimate, GoogleMapsAttribution, useRoadRoute } from './roadRoute';
import './delivery-summary.css';
import { usableData } from '../lib/query-client';

type Role = 'donor' | 'orphanage' | 'volunteer';
const tracking = { view: 'tracking' } as const;
const stages = [['ASSIGNED', 'Accepted'], ['HEADING_TO_PICKUP', 'Heading to Pickup'], ['PICKED_UP', 'Picked Up'], ['IN_TRANSIT', 'In Transit'], ['DELIVERED', 'Delivered']] as const;
export function isCurrentDelivery(delivery: Pick<Job, 'status' | 'useBy'>, now = Date.now()) {
  return ['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(delivery.status) && Number.isFinite(Date.parse(delivery.useBy)) && Date.parse(delivery.useBy) > now;
}
export function DeliverySummary({ delivery, role, now = Date.now() }: { delivery: Job; role: Role; now?: number }) {
  const held = delivery.status === 'HOLD';
  const route = useRoadRoute(delivery.id, !held && isCurrentDelivery(delivery, now));
  const phase = delivery.progress?.phase ?? delivery.status;
  const current = stages.findIndex(([id]) => id === phase);
  const arrival = arrivalEstimate(route.data, now);
  const eta = held ? 'Paused for safety review' : route.isError ? 'Route unavailable' : arrival ? arrival.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : 'Awaiting live location';
  const href = role === 'volunteer' ? '/volunteer/delivery?id=' + encodeURIComponent(delivery.id) : `/${role}/deliveries/${encodeURIComponent(delivery.id)}`;
  return <article className="fg-delivery-summary" aria-label={`Delivery: ${delivery.description || 'Food donation'}`}>
    <div className="fg-delivery-summary-heading"><div><h3>{delivery.description || 'Food donation'}</h3><span>{amount(delivery.quantity, delivery.unit)}</span></div><StatusBadge status={delivery.status} /></div>
    <p className="fg-delivery-summary-eta">ETA: {eta} {arrival && <GoogleMapsAttribution />}</p>
    <ol className="fg-delivery-summary-progress" aria-label="Delivery progress">{stages.map(([id, title], index) => {
      const recorded = delivery.progress?.steps.find(step => step.id === id);
      const state = recorded ? recorded.state === 'active' ? held ? 'blocked' : 'current' : recorded.state : index < current ? 'completed' : index === current ? held ? 'blocked' : 'current' : 'pending';
      return <li key={id} data-state={state} aria-current={index === current ? 'step' : undefined}><span className="fg-delivery-summary-dot" aria-hidden="true">{state === 'completed' ? <Check size={14} /> : <span />}</span><span>{title}</span>{recorded?.timestamp && <time dateTime={recorded.timestamp}>{new Date(recorded.timestamp).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</time>}</li>;
    })}</ol>
    {held && <p className="fg-delivery-summary-safety">Transport is blocked pending safety review.</p>}
    <div className="fg-delivery-summary-footer"><span>{held ? 'Safety review required' : 'Updates automatically'}</span><Link className="fg-button fg-button--primary" to={href}>Track Delivery</Link></div>
  </article>;
}
export function DeliverySummaryList({ deliveries, role }: { deliveries: Job[]; role: Role }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(timer); }, []);
  const rows = deliveries.filter(row => isCurrentDelivery(row, now));
  return <div className="fg-dashboard-tracking">
    {rows.length ? <div className="fg-delivery-summary-list" aria-live="polite">{rows.slice(0, 4).map(delivery => <DeliverySummary key={delivery.id} delivery={delivery} role={role} now={now} />)}</div> : <p className="fg-tracking-empty" role="status">No active deliveries</p>}
    <div className="fg-tracking-links"><Link to={role === 'volunteer' ? '/volunteer/history' : `/${role}/deliveries?view=history`}>Delivery history</Link><Link to={role === 'volunteer' ? '/volunteer/history?view=review' : `/${role}/deliveries?view=review`}>Safety &amp; expired delivery review</Link></div>
  </div>;
}
export function DashboardDeliveryTracking({ role }: { role: Role }) {
  const query = useQuery({ queryKey: keys.list(tracking), queryFn: () => deliveryApi.list(tracking), refetchInterval: 15000 });
  const data = usableData(query);
  if (query.isPending) return <div className="fg-dashboard-tracking"><Skeleton label="Loading active deliveries" /></div>;
  if (!data) return <div className="fg-dashboard-tracking"><Failure error={query.error} retry={query.refetch} /></div>;
  return <>{query.isError && <Failure error={query.error} retry={query.refetch} />}<DeliverySummaryList deliveries={data.data} role={role} /></>;
}
