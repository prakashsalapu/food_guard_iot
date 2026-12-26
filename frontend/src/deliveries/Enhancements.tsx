import { WhatsAppIcon } from '../components/ui/WhatsAppIcon';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useState } from 'react';
import { AlertTriangle, Check, Clock, Phone, ShieldCheck } from 'lucide-react';
import { useAuth } from '../auth/store';
import { label, localTime } from '../food/api';
import type { Delivery } from '../volunteer/api';
import { contactLinks, navigationLink } from './links';

export function ManualVerificationNotice() {
  return <div className="rider-safety manual-verification-notice" role="status"><span className="manual-verification-notice__icon"><ShieldCheck size={22} aria-hidden="true" /></span><div><strong>Manual verification</strong><p>Inspect the food and packaging for safety.</p></div></div>;
}

export function DeliveryContact({ delivery: d, alwaysVisible = false }: { delivery: Delivery; alwaysVisible?: boolean }) {
  const role = useAuth(s => s.user?.role);
  const [show, setShow] = useState(true);
  const contacts = [
    { name: d.donorName ? `Donor: ${d.donorName}` : 'Donor', phone: role === 'DONOR' ? undefined : d.donorContact },
    { name: d.recipientName ? `Recipient: ${d.recipientName}` : 'Recipient', phone: role === 'ORPHANAGE' ? undefined : d.recipientContact },
    { name: d.volunteer?.displayName ? `Volunteer: ${d.volunteer.displayName}` : 'Volunteer', phone: role === 'VOLUNTEER' ? undefined : d.volunteerContact },
  ].flatMap(contact => { const links = contactLinks(contact.phone); return links ? [{ ...contact, ...links }] : []; });
  if (!contacts.length) return <section><h3>Delivery contacts</h3><p>Contact numbers are unavailable or sharing has not been enabled.</p></section>;
  return <section className="delivery-contacts"><div className="delivery-contacts-heading"><h3>Delivery contacts</h3>{!alwaysVisible && <button type="button" className="secondary-button" aria-expanded={show} onClick={() => setShow(!show)}>{show ? 'Hide contacts' : 'Show contacts'}</button>}</div>
    {(alwaysVisible || show) && contacts.map(contact => <div className="delivery-contact-row" key={contact.name}><span><strong>{contact.name}</strong><small>{contact.phone}</small></span><div><a className="delivery-contact-action" href={contact.call}><Phone size={14} aria-hidden="true" />Call</a>{contact.whatsapp && <a className="delivery-contact-action" href={contact.whatsapp} target="_blank" rel="noopener noreferrer"><WhatsAppIcon size={14} />WhatsApp</a>}</div></div>)}
    <p className="field-hint">For this delivery only. WhatsApp opens an external service.</p>
  </section>;
}
export function NavigationButtons({ delivery: d }: { delivery: Delivery }) {
  return <div className="food-row">{[
    { name: 'Navigate to pickup', lat: d.pickupLat, lng: d.pickupLng },
    { name: 'Navigate to delivery', lat: d.dropoffLat, lng: d.dropoffLng },
  ].map(point => { const url = navigationLink(point.lat, point.lng); return url ? <a key={point.name} href={url} target="_blank" rel="noopener noreferrer">{point.name}</a> : null; })}</div>;
}

export function DeliveryStageNotice({ delivery }: { delivery: { status: string } }) {
  return delivery.status === 'PICKED_UP' ? <p className="delivery-stage-notice" role="status">Pickup confirmed. Waiting to start transit.</p> : null;
}
export function DeliveryProgress({ delivery, inlineEvents = false, hideStatus = false }: { delivery: Pick<Delivery, 'progress'> & { status: string }; inlineEvents?: boolean; hideStatus?: boolean }) {
  const progress = delivery.progress;
  if (!progress) return <p role="status">Current status: <StatusBadge status={delivery.status} />. Detailed progress unavailable.</p>;
  return <section aria-label="Delivery progress" aria-live="polite">
    {!hideStatus && <p className="delivery-progress-status"><StatusBadge status={progress.current}>{progress.label}</StatusBadge>{progress.timestamp && <time dateTime={progress.timestamp}><Clock size={14} aria-hidden="true" /> {localTime(progress.timestamp)}</time>}</p>}
    <DeliveryStageNotice delivery={delivery} />
    <ol className="delivery-progress">{progress.steps.map((step, index) => <li key={step.id} className={`is-${step.state}`} data-state={step.state} aria-current={step.state === 'active' || (step.state === 'blocked' && step.id === progress.phase) || (progress.current === 'DELIVERED' && step.id === 'DELIVERED') ? 'step' : undefined}>
      <span className="delivery-progress-dot" aria-hidden="true">{step.state === 'completed' ? <Check size={17} /> : step.state === 'blocked' ? <AlertTriangle size={17} /> : index + 1}</span>
      <div><strong>{step.id === 'HEADING_TO_PICKUP' && step.state === 'completed' ? 'Headed to pickup' : step.label}</strong><small>{({ completed: 'Completed', active: 'Active', pending: 'Pending', blocked: 'Blocked' })[step.state]}</small>
        {step.timestamp ? <time dateTime={step.timestamp}>{localTime(step.timestamp)}</time> : <small>{step.state === 'completed' || step.state === 'active' ? 'Recorded time unavailable' : ''}</small>}</div>
    </li>)}</ol>
    {progress.events.length > 0 && (inlineEvents ? <div className="delivery-audit"><strong>Interruptions and outcomes</strong><DeliveryEvents events={progress.events} /></div> : <details className="delivery-audit"><summary>View interruptions and outcomes ({progress.events.length})</summary><DeliveryEvents events={progress.events} /></details>)}
  </section>;
}

function DeliveryEvents({ events }: { events: NonNullable<Delivery['progress']>['events'] }) {
  return <ul className="delivery-state-events" aria-label="Delivery interruptions and outcomes">{events.map((event, index) => <li key={index}><strong>{({ HOLD: 'On Hold', RESUMED: 'Resumed', CANCELLED: 'Cancelled', REJECTED: 'Rejected' } as Record<string, string>)[event.state] ?? label(event.state)}</strong>{event.timestamp && <time dateTime={event.timestamp}><Clock size={14} aria-hidden="true" /> {localTime(event.timestamp)}</time>}</li>)}</ul>;
}

export function safetyExplanation(cause: string) {
  return ({ EXPIRED: 'The declared use-by time has passed. Do not continue delivery; arrange safe review or disposal.',
    MONITORING_UNAVAILABLE: 'Monitoring is unavailable. Manually inspect the food and packaging.',
    MONITORING_STALE: 'Monitoring has stopped updating. Manually inspect the food and packaging.',
    MONITORING_DEGRADED: 'Monitoring is incomplete. Manually inspect the food and packaging.',
    MONITORING_UNREVIEWED: 'Monitoring is awaiting evaluation. Manually inspect the food and packaging.',
    SPOILAGE: 'Possible spoilage was reported. Stop transport and request a safety review.' } as Record<string, string>)[cause] ?? label(cause);
}
export function DeliveryAlert({ alert }: { alert: { cause: string; severity: string; status: string; createdAt: string } }) {
  return <article className="delivery-alert" data-severity={alert.severity.toLowerCase()}><div><strong>{label(alert.cause)}</strong><span>{label(alert.severity)} · {label(alert.status)}</span></div><p>{safetyExplanation(alert.cause)}</p><time dateTime={alert.createdAt}>{localTime(alert.createdAt)}</time></article>;
}
