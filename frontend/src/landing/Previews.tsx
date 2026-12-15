  import {
    ArrowRight,
    Bell,
    Check,
    CheckCheck,
    ChevronRight,
    Circle,
    HeartHandshake,
    LayoutDashboard,
    MapPin,
    Package,
    Radio,
    ShieldCheck,
    Truck,
  } from 'lucide-react';
  import { previews } from './content';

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
          <rect width="600" height="400" fill="#edf1e9" />
          <path
            d="M465 -30C350 95 510 179 397 265S335 370 369 430"
            stroke="#d0e4df"
            strokeWidth="64"
          />
          <g fill="#dce6d4">
            <rect x="34" y="25" width="95" height="64" rx="15" />
            <rect x="225" y="181" width="91" height="84" rx="20" />
            <rect x="479" y="280" width="94" height="85" rx="18" />
            <rect x="45" y="291" width="88" height="59" rx="17" />
          </g>
          <g stroke="#fff" strokeWidth="15">
            <path d="M-20 125L620 105M-20 280L620 255M166 -20L189 420M-10 373L600 20M295 -30L332 430M540 -20L545 420" />
          </g>
          <g stroke="#dce0d8" strokeWidth="1">
            <path d="M-20 125L620 105M-20 280L620 255M166 -20L189 420M-10 373L600 20M295 -30L332 430M540 -20L545 420" />
          </g>
          <path
            d="M151 293L182 276L176 185Q175 172 192 172L315 168L449 89"
            stroke="#fff"
            strokeWidth="11"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            className="home-route-line"
            d="M151 293L182 276L176 185Q175 172 192 172L315 168L449 89"
            stroke="#059669"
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
            stroke="white"
            strokeWidth="5"
          />
          <circle
            cx="449"
            cy="89"
            r="13"
            fill="#059669"
            stroke="white"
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
              Full-lot donation <ChevronRight size={12} aria-hidden="true" />{' '}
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
    const preview = previews[selected];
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
          <aside
            className="home-demo-sidebar"
            aria-label="Illustrative workspace navigation"
          >
            <Brand />
            <span className="home-demo-sidebar-label">
              {preview.role.toUpperCase()} WORKSPACE
            </span>
            <span className="home-demo-active">
              <LayoutDashboard size={15} /> Overview
            </span>
            <span>
              <Package size={15} /> {preview.label}
            </span>
            <span>
              <Truck size={15} /> Deliveries
            </span>
            <span>
              <CheckCheck size={15} /> History
            </span>
            <div className="home-demo-sidebar-bottom">
              <ShieldCheck size={16} /> Permission-based access
            </div>
          </aside>
          <div className="home-demo-content" key={selected}>
            <div className="home-demo-topline">
              <span>{preview.role} / Overview</span>
              <Bell size={16} aria-hidden="true" />
            </div>
            <h3>{preview.title}</h3>
            <p>{preview.subtitle}</p>
            <div className="home-demo-summary">
              <div>
                <HeartHandshake size={30} strokeWidth={1.5} aria-hidden="true" />
                <strong>
                  A shared purpose.
                  <br />A clear next step.
                </strong>
              </div>
              <span>
                Coordinate every
                <br />
                part of the journey.
              </span>
            </div>
            <div className="home-demo-columns">
              <div className="home-demo-table">
                <h4>
                  {preview.label}
                  <span>EXAMPLE</span>
                </h4>
                {preview.items.map((item, index) => (
                  <div className="home-demo-row" key={item}>
                    <span className="home-demo-package">
                      <Package size={17} />
                    </span>
                    <span>
                      {item}
                      <small>Illustrative record</small>
                    </span>
                    <span className="home-demo-state">
                      {preview.states[index]}
                    </span>
                  </div>
                ))}
              </div>
              <div className="home-demo-activity">
                <h4>A connected workflow</h4>
                {[
                  'Donation published',
                  'Full lot reserved',
                  'Volunteer assigned',
                ].map((item) => (
                  <p key={item}>
                    <Check size={13} />
                    {item}
                  </p>
                ))}
                <small>
                  <Circle size={10} /> Recipient review at handover
                </small>
              </div>
            </div>
            <p className="home-demo-disclaimer">
              Demonstration only. No account data, real locations or live sensor
              readings.
            </p>
          </div>
        </div>
      </div>
    );
  }
