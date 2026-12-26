import { afterEach, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { StatusBadge } from './StatusBadge';
afterEach(cleanup);
it.each([
  ['AVAILABLE', 'available', 'Available'], ['RESERVED', 'reserved', 'Reserved'],
  ['ASSIGNED', 'assigned', 'Assigned'], ['PICKED_UP', 'picked-up', 'Picked up'],
  ['IN_DELIVERY', 'in-delivery', 'In delivery'], ['DELIVERED', 'delivered', 'Delivered'],
  ['HOLD', 'hold', 'On Hold'], ['EXPIRED', 'expired', 'Expired'],
  ['CANCELLED', 'cancelled', 'Cancelled'], ['REJECTED', 'rejected', 'Rejected'],
  ['IN_TRANSIT', 'in-delivery', 'In transit'], ['DISTRIBUTED', 'delivered', 'Distributed'],
  ['ACCEPTED', 'reserved', 'Accepted'], ['AWAITING_CLAIM', 'available', 'Awaiting claim'],
  ['CUSTOM_STATE', 'neutral', 'Custom state'],
])('renders %s with its semantic tone while retaining its state', (status, tone, text) => {
  render(<StatusBadge status={status} />);
  const badge = screen.getByText(text);
  expect(badge.classList.contains(`fg-status-badge--${tone}`)).toBe(true);
  expect(badge.getAttribute('data-status')).toBe(status);
});
it('preserves supplied progress wording', () => {
  render(<StatusBadge status="HOLD">Safety review pending</StatusBadge>);
  expect(screen.getByText('Safety review pending').classList.contains('fg-status-badge--hold')).toBe(true);
});
it('keeps badges intact and dashboard metric rows equally sized', () => {
  const badgeStyles = readFileSync('src/components/ui/status-badge.css', 'utf8');
  const gridRule = readFileSync('src/dashboard/dashboard.css', 'utf8').match(/\.fg-metric-grid\s*\{[^}]+\}/)?.[0];
  expect(gridRule).toBeTruthy();
  const style = document.createElement('style');
  style.textContent = badgeStyles + gridRule;
  document.head.appendChild(style);
  try {
    const { container } = render(<div className="fg-metric-grid"><StatusBadge status="ASSIGNED" /></div>);
    const badge = getComputedStyle(screen.getByText('Assigned'));
    expect(badge.whiteSpace).toBe('nowrap');
    expect(badge.flexShrink).toBe('0');
    expect(getComputedStyle(container.firstElementChild!).gridAutoRows).toBe('1fr');
  } finally { style.remove(); }
});
it('all semantic text/background pairs meet WCAG AA contrast', () => {
  const css = readFileSync('src/components/ui/status-badge.css', 'utf8');
  const theme = readFileSync('src/theme/theme.css', 'utf8').match(/:root\[data-theme='dark'\]\s*\{([^}]+)\}/)?.[1] ?? '';
  const luminance = (hex: string) => hex.match(/../g)!.map(channel => parseInt(channel, 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const pairs = [...css.matchAll(/color: var\((--[\w-]+), #([0-9a-f]{6})\); background: var\((--[\w-]+), #([0-9a-f]{6})\)/g)];
  expect(pairs).toHaveLength(10);
  const resolve = (name: string): string => {
    const value = theme.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
    expect(value, `Missing token ${name}`).toBeTruthy();
    return value!.startsWith('var(') ? resolve(value!.slice(4, -1)) : value!.replace(/^#/, '');
  };
  for (const [, foregroundToken, foreground, backgroundToken, background] of pairs) {
    for (const colors of [[foreground, background], [resolve(foregroundToken), resolve(backgroundToken)]]) {
      const values = colors.map(luminance).sort((a,b) => b-a);
      expect((values[0] + .05) / (values[1] + .05)).toBeGreaterThanOrEqual(4.5);
    }
  }
});
