import { useState } from 'react';
import { useAuth } from '../auth/store';
import { label, localTime } from '../food/api';
import type { Delivery } from '../volunteer/api';
import { contactLinks, navigationLink } from './links';

export function DeliveryTimeline({ delivery }: { delivery: Delivery }) {
  const names: Record<string, string> = { AVAILABLE: 'Published', RESERVED: 'Reserved', AWAITING_CLAIM: 'Awaiting volunteer', ASSIGNED: 'Volunteer assigned', PICKED_UP: 'Picked up', IN_TRANSIT: 'In transit', DELIVERED: 'Receipt confirmed', CANCELLED: 'Cancelled', REJECTED: 'Rejected', EXPIRED: 'Expired', HOLD: 'On hold' };
  return <ol className="volunteer-timeline">{delivery.timeline?.length ? delivery.timeline.map(event => <li key={event.id}>
    <strong>{names[event.to_state ?? ''] ?? label(event.to_state ?? '')}</strong>{' '}
    <time dateTime={event.timestamp}>{localTime(event.timestamp)}</time>
  </li>) : <li>Recorded timeline unavailable. Current status: {label(delivery.status)}.</li>}</ol>;
}
export function DeliveryContact({ delivery: d }: { delivery: Delivery }) {
  const role = useAuth(s => s.user?.role);
  const [show, setShow] = useState(false);
  const contacts = [
    { name: 'Donor', phone: role === 'DONOR' ? undefined : d.donorContact },
    { name: 'Recipient', phone: role === 'ORPHANAGE' ? undefined : d.recipientContact },
    { name: 'Volunteer', phone: role === 'VOLUNTEER' ? undefined : d.volunteerContact },
  ].flatMap(contact => { const links = contactLinks(contact.phone); return links ? [{ ...contact, ...links }] : []; });
  if (!contacts.length) return null;
  return <section><h3>Delivery contacts</h3><p>Use these contacts only to coordinate this delivery. WhatsApp opens an external service.</p>
    <button type="button" className="secondary-button" onClick={() => setShow(!show)}>{show ? 'Hide contact options' : 'Show contact options'}</button>
    {show && contacts.map(contact => <p key={contact.name}>{contact.name}: <a href={contact.call}>Call</a>{' · '}{contact.whatsapp ? <a href={contact.whatsapp} target="_blank" rel="noopener noreferrer">WhatsApp</a> : <span>WhatsApp requires an international phone number</span>}</p>)}
  </section>;
}
export function NavigationButtons({ delivery: d }: { delivery: Delivery }) {
  return <div className="food-row">{[
    { name: 'Navigate to pickup', lat: d.pickupLat, lng: d.pickupLng },
    { name: 'Navigate to delivery', lat: d.dropoffLat, lng: d.dropoffLng },
  ].map(point => { const url = navigationLink(point.lat, point.lng); return url ? <a key={point.name} href={url} target="_blank" rel="noopener noreferrer">{point.name}</a> : null; })}</div>;
}
