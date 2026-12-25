import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from './ThemeProvider';
import type { ThemePreference } from './ThemeProvider';

const options: { value: ThemePreference; label: string; detail: string; icon: typeof Monitor }[] = [
  { value: 'system', label: 'System default', detail: 'Follow your device appearance', icon: Monitor },
  { value: 'light', label: 'Light mode', detail: 'Always use the light appearance', icon: Sun },
  { value: 'dark', label: 'Dark mode', detail: 'Always use the dark appearance', icon: Moon },
];

export function Appearance() {
  const { preference, setPreference } = useTheme();
  return <section className="account-card fg-profile-card fg-appearance">
    <div className="fg-settings-card-heading"><h2>Appearance</h2><p>Choose how FoodGuard looks on this device.</p></div>
    <fieldset><legend className="sr-only">Appearance</legend>
      {options.map(({ value, label, detail, icon: Icon }) => <label className="fg-appearance-option" key={value}>
        <Icon size={21} aria-hidden="true" /><span><strong>{label}</strong><small>{detail}</small></span>
        <input type="radio" name="appearance" value={value} checked={preference === value} onChange={() => setPreference(value)} />
      </label>)}
    </fieldset>
  </section>;
}
