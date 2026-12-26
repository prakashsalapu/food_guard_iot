import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from './foundation';
import { create } from 'zustand';
import { Check, X } from 'lucide-react';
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
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
  delivery?: boolean;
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
      onCancel={onClose}
      onClose={onClose}
    >
      {delivery ? <header className="fg-delivery-dialog-header"><span aria-hidden="true">&#x1F4E6;</span><h2 id={titleId}>{title}</h2><button type="button" aria-label="Close" onClick={onClose}>&times;</button></header> : <h2 id={titleId}>{title}</h2>}
      <div>{children}</div>
      {!delivery && <Button variant="secondary" onClick={onClose}>Close</Button>}
    </dialog>
  );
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
