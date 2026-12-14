import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { Role } from '../auth/contracts';
import { roleNames } from '../auth/contracts';
import { useQuery } from '@tanstack/react-query';
import { authApi } from '../auth/api';
import { Card, Skeleton } from '../components/ui/foundation';

const copy: Record<Role, string> = {
  DONOR: 'Thank you for turning surplus food into meaningful community support.',
  VOLUNTEER: 'Discover nearby opportunities and manage your delivery journey.',
  ORPHANAGE: 'Your food donations, requests and incoming deliveries at a glance.',
  ADMIN: 'Monitor platform operations and coordinate responsible food distribution.',
};
export function WelcomeBanner({ role, action }: { role: Role; action?: { label: string; to: string } }) {
  const profile = useQuery({ queryKey: ['private', 'profile'], queryFn: authApi.profile });
  const name = profile.data?.displayName || roleNames[role];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return <section className={`fg-welcome fg-welcome--${role.toLowerCase()}`}>
    <div className="fg-welcome-copy"><span className="fg-kicker">{roleNames[role]} workspace</span>
      <h1>{role === 'VOLUNTEER' ? `Hi, ${name}! Ready to make an impact?` : role === 'ORPHANAGE' ? `Welcome, ${name}!` : role === 'ADMIN' ? `Welcome back, ${name}!` : `${greeting}, ${name}!`}</h1>
      <p>{copy[role]}</p>{profile.isError && <small>Profile name unavailable.</small>}
      {action && <Link className="fg-button fg-button--primary" to={action.to}>{action.label}<ArrowRight size={16} /></Link>}
    </div>
    <div className="fg-welcome-art" aria-hidden="true"><RoleIllustration role={role} /></div>
  </section>;
}
function Person({ x, y, shirt = '#15803d' }: { x: number; y: number; shirt?: string }) {
  return <g transform={`translate(${x} ${y})`}><path d="M-24 80Q-24 42 0 42Q24 42 24 80" fill={shirt}/><path d="M-18 15Q-17-12 3-9Q22-7 19 18L11 26L-14 25Z" fill="#302c25"/><circle cy="18" r="19" fill="#f4bd8f"/><path d="M-18 10Q-10-15 9-8Q19-2 19 9Q5 9-2 0Q-6 10-18 10" fill="#302c25"/><circle cx="-7" cy="18" r="1.5" fill="#302c25"/><circle cx="8" cy="18" r="1.5" fill="#302c25"/><path d="M-3 27q5 5 10 0" fill="none" stroke="#934c39" strokeWidth="1.5" strokeLinecap="round"/></g>;
}
function RoleIllustration({ role }: { role: Role }) {
  return <svg viewBox="0 0 240 165" width="240" height="165" focusable="false"><circle cx="164" cy="70" r="68" fill="#cce9a0"/><circle cx="54" cy="130" r="38" fill="#f8d18d"/><path d="M0 151Q40 127 77 150Q105 126 141 147Q195 114 240 146V165H0" fill="#77b859"/>
    {role === 'DONOR' && <><Person x={117} y={23} shirt="#e77731"/><path d="M137 96l51-10 10 40-53 9Z" fill="#d99742" stroke="#996329" strokeWidth="2"/><path d="M137 96l24-16 49 5-22 14Z" fill="#f8bd67" stroke="#996329" strokeWidth="2"/><path d="M150 83q-15-19 0-24q14 9 9 22M172 84q-2-24 14-23q5 14-4 25" fill="#65a844"/><path d="M103 91q24-2 40 15" fill="none" stroke="#f4bd8f" strokeWidth="12" strokeLinecap="round"/></>}
    {role === 'VOLUNTEER' && <><path d="M74 120h134v22H74Z" fill="#fefbf0" stroke="#21844a" strokeWidth="3"/><path d="M161 101h34l15 19h-49Z" fill="#fefbf0" stroke="#21844a" strokeWidth="3"/><circle cx="104" cy="144" r="10" fill="#29543b"/><circle cx="187" cy="144" r="10" fill="#29543b"/><Person x={89} y={20}/><path d="M66 8q22-16 43 0v10H66Z" fill="#15803d"/><path d="M70 8h48" stroke="#0c5a32" strokeWidth="5" strokeLinecap="round"/><path d="M105 91l30 10" stroke="#f4bd8f" strokeWidth="11" strokeLinecap="round"/></>}
    {role === 'ORPHANAGE' && <><Person x={91} y={40} shirt="#f27d36"/><Person x={155} y={43} shirt="#3b9b63"/><path d="M54 111q65-13 133 0l-10 25H65Z" fill="#fff9e8" stroke="#dc9c51" strokeWidth="2"/><path d="M88 110q3-20 26-20t27 20Z" fill="#f3b548"/><path d="M91 106q20-20 42 0" fill="none" stroke="#e99135" strokeWidth="5"/><path d="M71 68q-13-13-26 0" stroke="#f4bd8f" strokeWidth="9" fill="none" strokeLinecap="round"/></>}
    {role === 'ADMIN' && <><rect x="119" y="32" width="100" height="89" rx="10" fill="#fffdf3" stroke="#2e8450" strokeWidth="3"/><path d="M139 96V75m19 21V59m19 37V68m19 28V48" stroke="#80bd55" strokeWidth="9" strokeLinecap="round"/><Person x={78} y={27} shirt="#2e8450"/><path d="M94 92q14-18 28-14" stroke="#f4bd8f" strokeWidth="11" fill="none" strokeLinecap="round"/><circle cx="203" cy="28" r="12" fill="#f3aa43"/></>}
    <path d="M12 142q3-38 29-34q1 23-20 32M224 144q-6-33-30-27q4 25 25 28" fill="#429843"/></svg>;
}
export function StatCard({ label, value, icon: Icon, tone = 'green', detail, loading, error }: { label: string; value?: string | number; icon: LucideIcon; tone?: 'green' | 'orange' | 'lime' | 'rose'; detail?: string; loading?: boolean; error?: boolean }) {
  return <Card className={`fg-stat fg-stat--${tone}`}><span className="fg-stat-icon"><Icon size={22} aria-hidden="true" /></span><span className="fg-stat-value">{loading ? <Skeleton label={`Loading ${label}`} /> : error ? 'Unavailable' : value ?? '—'}</span><span className="fg-stat-label">{label}</span>{detail && <small>{detail}</small>}</Card>;
}
export function DashboardPanel({ title, children, to, linkLabel }: { title: string; children: ReactNode; to?: string; linkLabel?: string }) {
  return <Card className="fg-panel"><div className="fg-panel-head"><h2>{title}</h2>{to && <Link to={to}>{linkLabel || 'View all'} <ArrowRight size={15} /></Link>}</div>{children}</Card>;
}
