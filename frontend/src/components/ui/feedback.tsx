import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from './foundation';

export function Dialog({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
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
      className="fg-dialog"
      aria-labelledby={titleId}
      onCancel={onClose}
      onClose={onClose}
    >
      <h2 id={titleId}>{title}</h2>
      <div>{children}</div>
      <Button variant="secondary" onClick={onClose}>
        Close
      </Button>
    </dialog>
  );
}
export function Toast({
  message,
  onDismiss,
}: {
  message: string;
  onDismiss: () => void;
}) {
  return (
    <div className="fg-toast" role="status">
      <span>{message}</span>
      <button onClick={onDismiss} aria-label="Dismiss notification">
        ×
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

