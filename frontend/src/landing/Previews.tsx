  import {
    ArrowRight,
    Bell,
    Box,
    ClipboardList,
    HeartHandshake,
    Home,
    MapPin,
    Package,
    PackageCheck,
    ChevronRight,
    Radio,
    ShieldCheck,
    Truck,
  } from 'lucide-react';
  import { previews } from './content';
  import { DashboardPanel, StatCard } from '../dashboard/Widgets';
  import { lazy, Suspense, useRef } from 'react';
  import { useInView } from 'motion/react';
  const CategoryDonutChart = lazy(() => import('../dashboard/Charts').then(m => ({ default: m.CategoryDonutChart })));
  const CountBarChart = lazy(() => import('../dashboard/Charts').then(m => ({ default: m.CountBarChart })));
  const DeliveryActivityChart = lazy(() => import('../dashboard/Charts').then(m => ({ default: m.DeliveryActivityChart })));

  export function Brand() {
    return (
      <span className="home-brand">
        <span className="home-brand-icon">
          <HeartHandshake size={23} aria-hidden="true" />
        </span>
        FoodGuard<span className="home-brand-period">.</span>
      </span>
    );
  }

  export function RouteMap({ detailed = false }: { detailed?: boolean }) {
    return (
      <div
        className={`home-map ${detailed ? 'home-map-detailed' : ''}`}
        role="img"
        aria-label="Schematic product demonstration: a volunteer travels from the donor pickup to the receiving orphanage. No real locations."
      >
        <svg
          className="home-map-drawing"
          viewBox="0 0 600 400"
          fill="none"
          aria-hidden="true"
          preserveAspectRatio="xMidYMid slice"
        >
          <rect width="600" height="400" fill="var(--home-map-ground, #edf1e9)" />
          <path
            d="M465 -30C350 95 510 179 397 265S335 370 369 430"
            stroke="var(--home-map-water, #d0e4df)"
            strokeWidth="64"
          />
          <g fill="var(--home-map-parks, #dce6d4)">
            <rect x="34" y="25" width="95" height="64" rx="15" />
            <rect x="225" y="181" width="91" height="84" rx="20" />
            <rect x="479" y="280" width="94" height="85" rx="18" />
            <rect x="45" y="291" width="88" height="59" rx="17" />
          </g>
          <g stroke="var(--home-map-roads, #fff)" strokeWidth="15">
            <path d="M-20 125L620 105M-20 280L620 255M166 -20L189 420M-10 373L600 20M295 -30L332 430M540 -20L545 420" />
          </g>
          <g stroke="var(--home-map-road-detail, #dce0d8)" strokeWidth="1">
            <path d="M-20 125L620 105M-20 280L620 255M166 -20L189 420M-10 373L600 20M295 -30L332 430M540 -20L545 420" />
          </g>
          <path
            d="M151 293L182 276L176 185Q175 172 192 172L315 168L449 89"
            stroke="var(--home-map-route-edge, #fff)"
            strokeWidth="11"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            className="home-route-line"
            d="M151 293L182 276L176 185Q175 172 192 172L315 168L449 89"
            stroke="var(--home-map-route, #059669)"
            strokeWidth="5"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray="9 8"
          />
          <circle
            cx="151"
            cy="293"
            r="13"
            fill="#064e3b"
            stroke="var(--home-map-marker-border, white)"
            strokeWidth="5"
          />
          <circle
            cx="449"
            cy="89"
            r="13"
            fill="#059669"
            stroke="var(--home-map-marker-border, white)"
            strokeWidth="5"
          />
        </svg>
        <span className="home-map-label home-map-pickup">
          <Package size={13} aria-hidden="true" /> Donor pickup
        </span>
        <span className="home-map-label home-map-destination">
          <MapPin size={13} aria-hidden="true" /> Orphanage
        </span>
        <span className="home-volunteer-pin">
          <Truck size={20} aria-hidden="true" />
        </span>
        <span className="home-map-caption">
          Schematic map · Product demonstration
        </span>
      </div>
    );
  }

  export function HeroPreview() {
    return (
      <div className="home-hero-visual">
        <div className="home-visual-overline">
          <span className="home-dot" /> PURPOSE, MEET POSSIBILITY{' '}
          <span>01 / 06</span>
        </div>
        <div className="home-hero-window">
          <div className="home-window-bar">
            <span className="home-window-dots">
              <i />
              <i />
              <i />
            </span>
            <span>FoodGuard / delivery workspace</span>
            <ShieldCheck size={14} aria-hidden="true" />
          </div>
          <div className="home-preview-heading">
            <div>
              <small>THE NEXT CHAPTER</small>
              <h3>A better journey starts here.</h3>
            </div>
            <span className="home-preview-label">Illustrative preview</span>
          </div>
          <RouteMap />
          <div className="home-preview-route">
            <span>
              <span className="home-dot" /> Donor
            </span>
            <span className="home-dotted-rule" />
            <Truck size={18} aria-hidden="true" />
            <span className="home-dotted-rule" />
            <span>
              <MapPin size={14} aria-hidden="true" /> Orphanage
            </span>
          </div>
        </div>
        <div className="home-floating-donation">
          <span className="home-parcel">
            <Package size={28} strokeWidth={1.5} aria-hidden="true" />
          </span>
          <div>
            <small>A LITTLE SURPLUS, A LOT OF PURPOSE</small>
            <strong>Freshly prepared. Ready to share.</strong>
            <span>
              Food donation <ChevronRight size={12} aria-hidden="true" />{' '}
              Coordinated pickup
            </span>
          </div>
        </div>
        <div className="home-floating-device">
          <span className="home-device-icon">
            <Radio size={20} aria-hidden="true" />
          </span>
          <span>
            <strong>Connected by design</strong>
            <small>Device pairing available · Telemetry planned</small>
          </span>
        </div>
        <div className="home-visual-note">
          <span>Less waste. More connection.</span>
          <ArrowRight size={16} aria-hidden="true" />
        </div>
      </div>
    );
  }

  export function DashboardPreview({ selected }: { selected: number }) {
    const chartRef = useRef<HTMLDivElement>(null);
    const showChart = useInView(chartRef, { once: true, margin: '200px' });
    const preview = previews[selected];
    const role = preview.role;
    const stats = role === 'Donor'
      ? [['Donations posted', '12', HeartHandshake], ['Available donations', '4', Box], ['Reserved donations', '5', ClipboardList], ['Distributed donations', '3', PackageCheck]]
      : role === 'Orphanage'
        ? [['Active requests', '3', ClipboardList], ['Nearby donations shown', '8', Box], ['Incoming deliveries', '2', Truck], ['Received donations', '14', PackageCheck]]
        : [['Nearby tasks', '6', Box], ['Active delivery', '1', Truck], ['Completed deliveries', '18', PackageCheck], ['Assigned device', 'Paired', Radio]];
    const navigation = role === 'Donor'
      ? ['Dashboard', 'Incoming food requests', 'Create donation', 'My donations', 'Delivery tracking', 'Donation history']
      : role === 'Orphanage'
        ? ['Dashboard', 'Allocated donations', 'Nearby food', 'Food requests', 'Incoming deliveries', 'Received donations']
        : ['Dashboard', 'Available tasks', 'Active delivery', 'Device monitoring', 'Delivery history'];
    return (
      <div
        className="home-dashboard"
        role="tabpanel"
        id={`preview-panel-${selected}`}
        aria-labelledby={`preview-tab-${selected}`}
        tabIndex={0}
      >
        <div className="home-window-bar">
          <span className="home-window-dots">
            <i />
            <i />
            <i />
          </span>
          <span>FoodGuard workspace</span>
          <span>Illustrative product preview</span>
        </div>
        <div className="home-dashboard-body">
          <aside className="home-demo-sidebar" aria-label={`${role} workspace navigation`}>
            <Brand />
            <span className="home-demo-sidebar-label">{role.toUpperCase()} WORKSPACE</span>
            {navigation.map((item, index) => <span className={index === 0 ? 'home-demo-active' : ''} key={item}>{index === 0 ? <Home size={15} /> : role === 'Volunteer' ? <Truck size={15} /> : <Box size={15} />} {item}</span>)}
          </aside>
          <div className="home-demo-content home-demo-real-layout" key={selected}>
            <div className="home-demo-topline">
              <span>{role} / Dashboard</span>
              <Bell size={16} aria-hidden="true" />
            </div>
            <h3>{role} dashboard</h3><p>{preview.subtitle}</p>
            <div className="fg-metric-grid home-demo-metrics">{stats.map(([label, value, Icon], index) => <StatCard key={label as string} label={label as string} value={value as string} icon={Icon as typeof Box} tone={(['green', 'lime', 'orange', 'rose'] as const)[index]} />)}</div>
            <div className="fg-dashboard-grid home-demo-panels">
              <div className="fg-span-7"><DashboardPanel title={role === 'Volunteer' ? 'Pickup and delivery overview' : role === 'Orphanage' ? 'Food category insights' : 'Donation overview'}><div ref={chartRef} style={{ minHeight: role === 'Orphanage' ? 260 : role === 'Volunteer' ? 240 : 230 }}><Suspense fallback={null}>{showChart && (role === 'Orphanage' ? <CategoryDonutChart data={[{ name: 'Cooked meals', count: 8 }, { name: 'Bakery', count: 4 }, { name: 'Produce', count: 2 }]} /> : role === 'Volunteer' ? <DeliveryActivityChart data={[{ name: 'Oct', pickups: 3, deliveries: 2 }, { name: 'Nov', pickups: 5, deliveries: 4 }, { name: 'Dec', pickups: 4, deliveries: 4 }]} /> : <CountBarChart showLabels data={[{ name: 'Available', count: 4 }, { name: 'Reserved', count: 5 }, { name: 'In delivery', count: 2 }, { name: 'Distributed', count: 3 }]} />)}</Suspense></div></DashboardPanel></div>
              <div className="fg-span-5"><DashboardPanel title={role === 'Volunteer' ? 'Recent activity' : role === 'Orphanage' ? 'Received donations' : 'Recent donations'}><ul className="fg-record-list">{preview.items.map((item, index) => <li key={item}><div><strong>{item}</strong><small>{preview.states[index]} · Demonstration record</small></div><span>View</span></li>)}</ul></DashboardPanel></div>
            </div>
            <p className="home-demo-disclaimer">
              Public demonstration with sanitized data. No account data, real locations, live readings or actions.
            </p>
          </div>
        </div>
      </div>
    );
  }
