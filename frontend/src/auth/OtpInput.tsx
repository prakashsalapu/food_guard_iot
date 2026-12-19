import { useEffect, useRef, useState } from 'react';
import './otp-input.css';

export function OtpInput({ value, onChange, invalid = false, disabled = false }: {
  value: string; onChange: (value: string) => void; invalid?: boolean; disabled?: boolean;
}) {
  const [digits, setDigits] = useState(() => Array.from({ length: 6 }, (_, index) => value[index] ?? ''));
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  useEffect(() => { if (!value) setDigits(Array(6).fill('')); }, [value]);
  useEffect(() => { if (!disabled) inputs.current[0]?.focus(); }, [disabled]);

  function update(next: string[]) {
    setDigits(next);
    onChange(next.join(''));
  }
  function enter(index: number, raw: string) {
    const supplied = raw.replace(/\D/g, '');
    if (!supplied) {
      if (!raw) { const next = [...digits]; next[index] = ''; update(next); }
      return;
    }
    const next = [...digits];
    for (let offset = 0; offset < supplied.length && index + offset < 6; offset++) next[index + offset] = supplied[offset]!;
    update(next);
    inputs.current[Math.min(index + supplied.length, 5)]?.focus();
  }
  return <fieldset className="otp-field" disabled={disabled}>
    <legend>Verification code</legend>
    <div className="otp-inputs">
      {digits.map((digit, index) => <input key={index} ref={element => { inputs.current[index] = element; }}
        type="text" inputMode="numeric" autoComplete={index === 0 ? 'one-time-code' : 'off'}
        aria-label={`Verification code digit ${index + 1} of 6`} aria-invalid={invalid || undefined}
        value={digit} maxLength={index === 0 ? 6 : 1} autoFocus={index === 0}
        onFocus={event => event.currentTarget.select()}
        onChange={event => enter(index, event.target.value)}
        onPaste={event => { event.preventDefault(); enter(index, event.clipboardData.getData('text')); }}
        onKeyDown={event => {
          if (event.key === 'Backspace') {
            event.preventDefault();
            const target = digit || index === 0 ? index : index - 1;
            const next = [...digits]; next[target] = ''; update(next); inputs.current[target]?.focus();
          } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            event.preventDefault(); inputs.current[Math.max(0, Math.min(5, index + (event.key === 'ArrowLeft' ? -1 : 1)))]?.focus();
          }
        }} />)}
    </div>
  </fieldset>;
}
