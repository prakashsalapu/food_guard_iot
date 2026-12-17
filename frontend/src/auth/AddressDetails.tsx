import { useState } from 'react';

const fields = [
  ['house', 'House number'], ['street', 'Street'], ['village', 'Village / town'],
  ['landmark', 'Landmark'], ['mandal', 'Mandal / block'], ['district', 'District'], ['pin', 'PIN code'],
] as const;
type Field = typeof fields[number][0];
export function AddressDetails({ onApply }: { onApply: (address: string) => void }) {
  const [values, setValues] = useState<Record<Field, string>>({ house: '', street: '', village: '', landmark: '', mandal: '', district: '', pin: '' });
  const validPin = !values.pin.trim() || /^[1-9]\d{5}$/.test(values.pin.trim());
  return <details><summary>Add village and landmark details</summary>
    <p>Enter the details you know, then add them to the address. Check the address and map pin before saving.</p>
    <div className="address-details-fields">{fields.map(([key, label]) => <label key={key}>{label}<input value={values[key]} maxLength={key === 'pin' ? 6 : 65} inputMode={key === 'pin' ? 'numeric' : 'text'} onChange={event => setValues({ ...values, [key]: event.target.value })} /></label>)}</div>
    {!validPin && <p role="alert">Enter a valid six-digit Indian PIN code.</p>}
    <button className="secondary-button" type="button" disabled={!validPin || !Object.values(values).some(value => value.trim())} onClick={() => onApply(fields.flatMap(([key, label]) => values[key].trim() ? [`${label}: ${values[key].trim()}`] : []).join(', '))}>Use address details</button>
  </details>;
}
