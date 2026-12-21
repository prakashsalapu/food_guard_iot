import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { label } from './api';

export function InlineSelect({ label: title, value, options, onChange, required = true }: { label: string; value: string; options: readonly { value: string; label: string }[]; onChange: (value: string) => void; required?: boolean }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', dismiss);
    return () => document.removeEventListener('pointerdown', dismiss);
  }, [open]);
  useEffect(() => { if (open) document.getElementById(`${id}-${active}`)?.scrollIntoView?.({ block: 'nearest' }); }, [open, active, id]);
  const choose = (index: number) => { onChange(options[index].value); setOpen(false); trigger.current?.focus(); };
  return <div className="food-selection-field" ref={root} onKeyDown={(event) => {
    if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (!open) { setActive(Math.max(0, options.findIndex((option) => option.value === value))); setOpen(true); } else setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length); }
    else if (open && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); choose(active); }
    else if (open && event.key === 'Tab') setOpen(false);
  }}>
    <span>{title} {required && <span className="food-required" aria-hidden="true">*</span>}</span>
    <button ref={trigger} type="button" className="food-select-trigger" role="combobox" aria-label={title} aria-haspopup="listbox" aria-expanded={open} aria-controls={id} aria-activedescendant={open ? `${id}-${active}` : undefined} onClick={() => { setActive(Math.max(0, options.findIndex((option) => option.value === value))); setOpen(!open); }}>
      {options.find((option) => option.value === value)?.label ?? label(value)}<ChevronDown size={16} className={open ? 'is-open' : ''} aria-hidden="true" />
    </button>
    <div className={'food-select-menu' + (open ? ' is-open' : '')} id={id} role="listbox" aria-label={title} aria-hidden={!open}>
      {options.map((option, index) => <button type="button" role="option" id={`${id}-${index}`} aria-selected={value === option.value} tabIndex={-1} key={option.value} className={active === index ? 'is-active' : ''} onMouseEnter={() => setActive(index)} onClick={() => choose(index)}>{option.label}{value === option.value && <Check size={15} aria-hidden="true" />}</button>)}
    </div>
  </div>;
}
