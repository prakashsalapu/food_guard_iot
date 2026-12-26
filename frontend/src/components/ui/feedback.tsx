import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from './foundation';
import { create } from 'zustand';
import { Check, X, PackageCheck, Clock3, MapPin } from 'lucide-react';
import { useAuth } from '../../auth/store';

export const useSuccessToast = create<{
  message: string;
  currentKey: string;
  seen: Set<string>;
  publish: (key: string, message: string) => void;
  dismiss: () => void;
}>((set, get) => ({
  message: '',
  currentKey: '',
  seen: new Set(),
  publish: (key, message) => {
    if (get().seen.has(key)) return;
    const seen = new Set([...get().seen, key].slice(-100));
    set({ message, seen, currentKey: key });
  },
  dismiss: () => set({ message: '' }),
}));

export function notifySuccess(key: string, message: string) {
  const actor = useAuth.getState().user?.id;
  if (actor) useSuccessToast.getState().publish(`${actor}:${key}`, message);
}

export const successToastVisible = () => !!useSuccessToast.getState().message;

export function SuccessToastHost() {
  const { message, currentKey, dismiss } = useSuccessToast();
  const actor = useAuth((state) => state.user?.id);
  useEffect(() => {
    useSuccessToast.setState({ message: '', currentKey: '', seen: new Set() });
  }, [actor]);
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(dismiss, 4500);
    return () => window.clearTimeout(timer);
  }, [message, currentKey, dismiss]);
  return message ? (
    <Toast key={currentKey} message={message} onDismiss={dismiss} success />
  ) : null;
}

export function Dialog({
  open,
  title,
  children,
  onClose,
  delivery = false,
  subtitle,
  icon,
  busy = false,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
  delivery?: boolean;
  subtitle?: string;
  icon?: ReactNode;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (open && !ref.current?.open) ref.current?.showModal();
    else if (!open && ref.current?.open) ref.current.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`fg-dialog${delivery ? " fg-dialog--delivery" : ""}`} 
      aria-labelledby={titleId}
      aria-describedby={delivery && subtitle ? `${titleId}-subtitle` : undefined}
      aria-busy={busy || undefined}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onClose={onClose}
    >
      {delivery ? <header className="fg-delivery-dialog-header"><span className="fg-delivery-dialog-icon">{icon ?? <PackageCheck size={24} aria-hidden="true" />}</span><h2 id={titleId}>{title}</h2><button type="button" aria-label="Close" disabled={busy} onClick={onClose}><X size={20} aria-hidden="true" /></button>{subtitle && <p id={`${titleId}-subtitle`}>{subtitle}</p>}</header> : <h2 id={titleId}>{title}</h2>}
      <div>{children}</div>
      {!delivery && <Button variant="secondary" onClick={onClose}>Close</Button>}
    </dialog>
  );
}
export function DeliveryDialogSummary({ name, quantity, deadline }: { name: string; quantity: string; deadline: string }) {
  const date = new Date(deadline);
  const valid = !Number.isNaN(date.getTime());
  return <section className="fg-delivery-dialog-summary" aria-label="Food details"><h3>{name}</h3><dl><div><dt>Quantity</dt><dd>{quantity}</dd></div><div className="fg-delivery-dialog-deadline"><Clock3 size={18} aria-hidden="true" /><div><dt>Collect before</dt><dd>{valid ? <time dateTime={deadline}>{date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}<small>{date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</small></time> : 'Unavailable'}</dd></div></div></dl></section>;
}
export function DeliveryLocationDisclosure() {
  return <div className="fg-delivery-dialog-location"><MapPin size={20} aria-hidden="true" /><div><strong>Live location required</strong><p>Shared with authorized participants during delivery.</p></div></div>;
}
export function DeliverySubmitLabel({ pending, children, pendingText }: { pending: boolean; children: ReactNode; pendingText: string }) {
  return <span className="fg-delivery-submit-label"><span className="fg-delivery-dialog-spinner" style={{ visibility: pending ? 'visible' : 'hidden' }} aria-hidden="true" />{pending ? pendingText : children}</span>;
}
export function Toast({
  message,
  onDismiss,
  success = false,
}: {
  message: string;
  onDismiss: () => void;
  success?: boolean;
}) {
  return (
    <div
      className={`fg-toast${success ? ' fg-toast--success' : ''}`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {success && (
        <span className="fg-toast-check" aria-hidden="true">
          <Check size={17} />
        </span>
      )}
      <span>{message}</span>
      <button onClick={onDismiss} aria-label="Dismiss notification">
        <X size={18} />
      </button>
    </div>
  );
}
export function ToastBoundary({
  children,
}: {
  children: (notify: (message: string) => void) => ReactNode;
}) {
  const [message, setMessage] = useState('');
  return (
    <>
      {children(setMessage)}
      {message && <Toast message={message} onDismiss={() => setMessage('')} />}
    </>
  );
}
