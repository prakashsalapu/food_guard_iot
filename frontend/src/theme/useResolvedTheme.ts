import { useEffect, useState } from 'react';

// Maps consume only the resolved appearance; other application components do not
// need to render again when it changes.
export function useResolvedTheme() {
  const read = () => document.documentElement.dataset.theme === 'dark' ? 'DARK' : 'LIGHT';
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(read()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    setTheme(read());
    return () => observer.disconnect();
  }, []);
  return theme;
}
