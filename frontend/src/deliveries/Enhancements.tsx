import { StatusBadge } from '../components/ui/StatusBadge';
import { useState } from 'react';
import { AlertTriangle, Check, Clock, Phone } from 'lucide-react';
import { useAuth } from '../auth/store';
import { label, localTime } from '../food/api';
import type { Delivery } from '../volunteer/api';
import { contactLinks, navigationLink } from './links';

export function DeliveryContact({ delivery: d }: { delivery: Delivery }) {
  const role = useAuth(s => s.user?.role);
  const [show, setShow] = useState(true);
  const contacts = [
    { name: d.donorName ? `Donor: ${d.donorName}` : 'Donor', phone: role === 'DONOR' ? undefined : d.donorContact },
    { name: d.recipientName ? `Recipient: ${d.recipientName}` : 'Recipient', phone: role === 'ORPHANAGE' ? undefined : d.recipientContact },
    { name: d.volunteer?.displayName ? `Volunteer: ${d.volunteer.displayName}` : 'Volunteer', phone: role === 'VOLUNTEER' ? undefined : d.volunteerContact },
  ].flatMap(contact => { const links = contactLinks(contact.phone); return links ? [{ ...contact, ...links }] : []; });
  if (!contacts.length) return <section><h3>Delivery contacts</h3><p>Contact numbers are unavailable or sharing has not been enabled.</p></section>;
  return <section><h3>Delivery contacts</h3><p>Use these contacts only to coordinate this delivery. WhatsApp opens an external service.</p>
    <button type="button" className="secondary-button" onClick={() => setShow(!show)}>{show ? 'Hide contact options' : 'Show contact options'}</button>
    {show && contacts.map(contact => <p key={contact.name}>{contact.name}: {contact.phone} <Phone size={14} aria-hidden="true" /> <a className="delivery-contact-action" href={contact.call}>Call</a>{' · '}{contact.whatsapp ? <a className="delivery-contact-action" href={contact.whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a> : <span>WhatsApp requires an international phone number</span>}</p>)}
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
export function DeliveryProgress({ delivery }: { delivery: Pick<Delivery, 'progress'> & { status: string } }) {
  const progress = delivery.progress;
  if (!progress) return <p role="status">Current status: <StatusBadge status={delivery.status} />. Detailed progress unavailable.</p>;
  return <section aria-label="Delivery progress" aria-live="polite">
    <p className="delivery-progress-status"><StatusBadge status={progress.current}>{progress.label}</StatusBadge>{progress.timestamp && <time dateTime={progress.timestamp}><Clock size={14} aria-hidden="true" /> {localTime(progress.timestamp)}</time>}</p>
    <DeliveryStageNotice delivery={delivery} />
    <ol className="delivery-progress">{progress.steps.map((step, index) => <li key={step.id} className={`is-${step.state}`} data-state={step.state} aria-current={step.state === 'active' || (step.state === 'blocked' && step.id === progress.phase) || (progress.current === 'DELIVERED' && step.id === 'DELIVERED') ? 'step' : undefined}>
      <span className="delivery-progress-dot" aria-hidden="true">{step.state === 'completed' ? <Check size={17} /> : step.state === 'blocked' ? <AlertTriangle size={17} /> : index + 1}</span>
      <div><strong>{step.id === 'HEADING_TO_PICKUP' && step.state === 'completed' ? 'Headed to pickup' : step.label}</strong><small>{({ completed: 'Completed', active: 'Active', pending: 'Pending', blocked: 'Blocked' })[step.state]}</small>
        {step.timestamp ? <time dateTime={step.timestamp}>{localTime(step.timestamp)}</time> : <small>{step.state === 'completed' || step.state === 'active' ? 'Recorded time unavailable' : ''}</small>}</div>
    </li>)}</ol>
    {progress.events.length > 0 && <ul className="delivery-state-events" aria-label="Delivery interruptions and outcomes">{progress.events.map((event, index) => <li key={index}><strong>{({ HOLD: 'On Hold', RESUMED: 'Resumed', CANCELLED: 'Cancelled', REJECTED: 'Rejected' } as Record<string, string>)[event.state] ?? label(event.state)}</strong>{event.timestamp && <time dateTime={event.timestamp}><Clock size={14} aria-hidden="true" /> {localTime(event.timestamp)}</time>}</li>)}</ul>}
  </section>;
}
