import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { amount, label } from '../food/api';
import type { Delivery } from './api';
import './delivery-success.css';

const CompletionContext = createContext<(delivery: Delivery) => void>(() => {});
export const useDeliveryCompletion = () => useContext(CompletionContext);

// A navigation-scoped snapshot, deliberately independent of the live query cache.
export function DeliveryCompletionBoundary({ children }: { children: ReactNode }) {
  const [completed, setCompleted] = useState<Delivery>();
  return <CompletionContext.Provider value={delivery => setCompleted(previous => previous ?? delivery)}>{completed ? <DeliverySuccess delivery={completed} /> : children}</CompletionContext.Provider>;
}

export function DeliverySuccess({ delivery }: { delivery: Delivery }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { heading.current?.focus(); }, []);
  return <section className="delivery-success" aria-labelledby="delivery-success-title">
    <div className="delivery-success__seal" aria-hidden="true"><span className="delivery-success__ripple" /><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" /><path d="M29 50 44 65 73 35" /></svg></div>
    <h1 id="delivery-success-title" ref={heading} tabIndex={-1}>Delivery successful!</h1>
    <p className="delivery-success__message">You've delivered more than food.<br />You've delivered hope.</p>
    <div className="delivery-success__details"><strong className="delivery-success__verified">✓ Delivery completed</strong><p>Food received and OTP verified</p><h2>{delivery.description || (delivery.category ? label(delivery.category) : 'Food donation')}</h2><dl><div><dt>Quantity delivered</dt><dd>{amount(delivery.quantity, delivery.unit)}</dd></div>{delivery.recipientName && <div><dt>Delivered to</dt><dd>{delivery.recipientName}</dd></div>}</dl></div>
    <Link className="fg-button fg-button--primary delivery-success__browse" to="/volunteer/tasks">Browse available tasks <span aria-hidden="true">→</span></Link>
  </section>;
}
