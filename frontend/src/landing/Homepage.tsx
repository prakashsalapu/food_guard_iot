import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent,
} from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion, MotionConfig } from 'motion/react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Building2,
  Check,
  CheckCheck,
  ChevronDown,
  CircuitBoard,
  Cloud,
  Cpu,
  HandHeart,
  HeartHandshake,
  History,
  Leaf,
  LoaderCircle,
  LockKeyhole,
  MapPin,
  Menu,
  Network,
  Package,
  Radio,
  Search,
  Server,
  ShieldCheck,
  Thermometer,
  Truck,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { checkHealth } from '../lib/api';
import { Brand, DashboardPreview, HeroPreview, RouteMap } from './Previews';
import { faqs, navigation, previews, steps } from './content';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import './homepage.css';

function Reveal({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.55 }}
    >
      {children}
    </motion.div>
  );
}

function Header() {
  const [active, setActive] = useState('home');
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) setActive(entry.target.id);
      },
      { rootMargin: '-15% 0px -65% 0px' },
    );
    navigation.forEach(([id]) => {
      const section = document.getElementById(id);
      if (section) observer.observe(section);
    });
    return () => {
      window.removeEventListener('scroll', onScroll);
      observer.disconnect();
    };
  }, []);
  function closeMenu() {
    dialog.current?.close();
  }
  return (
    <header className={`home-header ${scrolled ? 'is-scrolled' : ''}`}>
      <div className="home-container home-nav">
        <a href="#home" aria-label="FoodGuard home">
          <Brand />
        </a>
        <nav className="home-desktop-nav" aria-label="Main navigation">
          {navigation.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              aria-current={active === id ? 'location' : undefined}
            >
              {label}
            </a>
          ))}
        </nav>
        <div className="home-nav-actions">
          <Link className="home-sign-in" to="/login">
            Sign In
          </Link>
          <Link className="home-button home-button-small" to="/register">
            Get Started <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
        <button
          ref={trigger}
          className="home-menu-toggle"
          aria-label="Open navigation"
          aria-expanded={open}
          aria-controls="home-mobile-menu"
          onClick={() => {
            dialog.current?.showModal();
            setOpen(true);
          }}
        >
          <Menu size={23} />
        </button>
      </div>
      <dialog
        ref={dialog}
        id="home-mobile-menu"
        className="home-mobile-menu"
        onClose={() => {
          setOpen(false);
          trigger.current?.focus();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeMenu();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          const controls =
            event.currentTarget.querySelectorAll<HTMLElement>(
              'a[href], button',
            );
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
          }
        }}
        aria-label="Mobile navigation"
      >
        <div className="home-mobile-top">
          <Brand />
          <button onClick={closeMenu} aria-label="Close navigation">
            <X />
          </button>
        </div>
        <nav aria-label="Mobile main navigation">
          {navigation.map(([id, label], index) => (
            <a key={id} href={`#${id}`} onClick={closeMenu}>
              <small>0{index + 1}</small>
              {label}
              <ArrowUpRight size={19} />
            </a>
          ))}
        </nav>
        <Link
          to="/login"
          onClick={closeMenu}
          className="home-button home-button-outline"
        >
          Sign In
        </Link>
        <Link to="/register" onClick={closeMenu} className="home-button">
          Get Started <ArrowRight size={17} />
        </Link>
      </dialog>
    </header>
  );
}

function Workflow() {
  const [selected, setSelected] = useState(0);
  const current = steps[selected];
  return (
    <section id="how-it-works" className="home-section home-workflow">
      <div className="home-container">
        <Reveal className="home-section-heading">
          <p className="home-kicker">A SIMPLE PATH TO SOMETHING GOOD</p>
          <h2>
            From surplus to support.
            <br />
            Every step, connected.
          </h2>
          <p>
            A thoughtful workflow that gives every participant
            <br className="home-desktop-break" /> a clear role and every
            donation a way forward.
          </p>
        </Reveal>
        <div className="home-workflow-grid">
          <div className="home-steps">
            {steps.map((step, index) => (
              <button
                key={step.title}
                aria-pressed={selected === index}
                aria-controls="workflow-preview"
                className={selected === index ? 'is-selected' : ''}
                onClick={() => setSelected(index)}
              >
                <span className="home-step-number">0{index + 1}</span>
                <span>
                  <strong>{step.title}</strong>
                  <span>{step.text}</span>
                </span>
                <ArrowUpRight size={18} aria-hidden="true" />
              </button>
            ))}
          </div>
          <div
            className="home-step-visual"
            id="workflow-preview"
            role="region"
            aria-label="Selected workflow step"
            aria-live="polite"
          >
            <div className="home-step-visual-top">
              <span>THE FOODGUARD JOURNEY</span>
              <span>0{selected + 1} / 06</span>
            </div>
            <div className="home-workflow-orbit">
              <span />
              <span />
              <div key={selected}>
                <current.Icon size={46} strokeWidth={1.3} aria-hidden="true" />
              </div>
            </div>
            <div className="home-step-visual-copy" key={current.title}>
              <p>{current.detail}</p>
              <h3>{current.screen}</h3>
              <span>
                <Check size={14} aria-hidden="true" />
                {current.status}
              </span>
            </div>
            <small>
              Illustrative workflow · Monitoring integration planned
            </small>
          </div>
        </div>
      </div>
    </section>
  );
}

function Features() {
  return (
    <section id="features" className="home-section home-features">
      <div className="home-container">
        <Reveal className="home-heading-split">
          <div>
            <p className="home-kicker">PURPOSEFUL TOOLS. PRACTICAL IMPACT.</p>
            <h2>
              A smarter network.
              <br />
              Built around people.
            </h2>
          </div>
          <p>
            All the moving parts of food distribution,
            <br />
            working toward one shared purpose.
          </p>
        </Reveal>
        <div className="home-bento">
          <Reveal className="home-feature home-feature-donations">
            <span className="home-feature-icon">
              <Package size={22} />
            </span>
            <h3>Surplus, meet opportunity.</h3>
            <p>
              Publish donations with the details that matter. Manage full lots
              from availability to recorded outcome.
            </p>
            <div className="home-mini-lot">
              <span className="home-lot-art">
                <Package size={32} strokeWidth={1.2} />
              </span>
              <div>
                <small>DONATION MANAGEMENT · EXAMPLE</small>
                <strong>A full lot. A fresh possibility.</strong>
                <span>
                  Details <ArrowRight size={12} /> Reservation{' '}
                  <ArrowRight size={12} /> Delivery
                </span>
              </div>
              <span className="home-mini-status">Available</span>
            </div>
          </Reveal>
          <Reveal className="home-feature home-feature-discovery">
            <Search size={22} />
            <h3>Good food, closer to home.</h3>
            <p>
              Location-based discovery connects eligible organizations with
              nearby donations.
            </p>
            <div className="home-mini-map">
              <RouteMap />
            </div>
          </Reveal>
          <Reveal className="home-feature home-feature-volunteer">
            <Truck size={22} />
            <h3>A clear task. A real contribution.</h3>
            <p>
              Volunteer claims and pickup checklists keep delivery coordination
              focused.
            </p>
            <div className="home-mini-task">
              <span>
                <Check size={15} /> Delivery claimed
              </span>
              <span>
                <Check size={15} /> Device paired
              </span>
              <span>
                <span className="home-open-circle" /> Pickup checklist
              </span>
            </div>
          </Reveal>
          <Reveal className="home-feature home-feature-monitoring">
            <Radio size={22} />
            <span className="home-planned-label">PLANNED INTEGRATION</span>
            <h3>More awareness along the way.</h3>
            <p>
              Environmental monitoring designed to support informed review
              during transit.
            </p>
            <div className="home-mini-sensors">
              <span>
                <Thermometer size={17} /> Temperature <b>—</b>
              </span>
              <span>
                <Radio size={17} /> Environmental data <b>—</b>
              </span>
            </div>
            <small>No live readings · Telemetry planned</small>
          </Reveal>
          <Reveal className="home-feature home-feature-tracking">
            <MapPin size={22} />
            <h3>Keep the journey in view.</h3>
            <p>
              Follow delivery stages and consented foreground location updates.
            </p>
            <div className="home-mini-progress">
              <span>Pickup</span>
              <span />
              <Truck size={22} />
              <span />
              <span>Destination</span>
            </div>
          </Reveal>
          <Reveal className="home-feature home-feature-history">
            <History size={22} />
            <h3>A record that follows through.</h3>
            <p>
              Transparent history keeps completed, rejected and cancelled
              attempts accountable.
            </p>
            <div className="home-mini-history">
              <span>
                <CheckCheck size={14} /> Recorded pickup
              </span>
              <span>
                <CheckCheck size={14} /> Recipient review
              </span>
            </div>
          </Reveal>
          <Reveal className="home-feature home-feature-access">
            <LockKeyhole size={22} />
            <h3>
              The right tools.
              <br />
              The right access.
            </h3>
            <p>
              Role-based dashboards and permission checks for every participant.
            </p>
            <div className="home-mini-roles">
              {['Donor', 'Orphanage', 'Volunteer', 'Admin'].map((role) => (
                <span key={role}>{role}</span>
              ))}
            </div>
          </Reveal>
        </div>
        <p className="home-section-footnote">
          Interface details are illustrative. Delivery pairing is available;
          live telemetry and automated alerts are planned.
        </p>
      </div>
    </section>
  );
}

function Technology() {
  return (
    <section id="technology" className="home-section home-technology">
      <div className="home-container">
        <Reveal className="home-heading-split">
          <div>
            <p className="home-kicker">A MORE INFORMED FOOD JOURNEY</p>
            <h2>
              Human care.
              <br />
              Connected intelligence.
            </h2>
          </div>
          <div>
            <span className="home-tech-label">
              <span /> PLANNED IoT ARCHITECTURE
            </span>
            <p>
              Designed to bring environmental context into the delivery journey,
              with people at the center of every decision.
            </p>
          </div>
        </Reveal>
        <Reveal className="home-tech-diagram">
          <div className="home-hardware">
            <div className="home-hardware-label">
              <CircuitBoard size={18} /> SENSING LAYER
            </div>
            {[
              ['SHT40', 'Temperature & humidity'],
              ['BME688', 'Environmental gas sensor'],
              ['MQ-2', 'Gas sensor'],
              ['Buzzer', 'Local warning output'],
            ].map(([name, detail]) => (
              <div key={name}>
                <span className="home-hardware-pin" />
                <strong>{name}</strong>
                <small>{detail}</small>
              </div>
            ))}
          </div>
          <span className="home-tech-connection" aria-hidden="true" />
          <div className="home-esp32">
            <Cpu size={47} strokeWidth={1} />
            <strong>ESP32</strong>
            <small>Microcontroller</small>
          </div>
          <span className="home-tech-connection" aria-hidden="true" />
          <div className="home-tech-cloud">
            <Cloud size={30} strokeWidth={1.3} />
            <strong>HiveMQ Cloud</strong>
            <small>MQTT over TLS</small>
          </div>
          <span className="home-tech-connection" aria-hidden="true" />
          <div className="home-tech-endpoints">
            <div>
              <Server size={22} />
              <span>
                <strong>Backend</strong>
                <small>Validation & planned evaluation</small>
              </span>
            </div>
            <ChevronDown size={19} aria-hidden="true" />
            <div>
              <Network size={22} />
              <span>
                <strong>FoodGuard dashboard</strong>
                <small>Planned real-time updates</small>
              </span>
            </div>
          </div>
        </Reveal>
        <div className="home-tech-bottom">
          <p>
            <Radio size={18} /> Device-to-delivery assignment{' '}
            <span>Available</span>
          </p>
          <p>
            <Thermometer size={18} /> Live telemetry & risk alerts{' '}
            <span>Planned</span>
          </p>
        </div>
        <p className="home-safety-note">
          <ShieldCheck size={18} aria-hidden="true" /> Environmental monitoring
          supports risk awareness. It does not establish that food is safe to
          consume. Hardware integration, live MQTT telemetry and automated risk
          detection are not yet operational.
        </p>
      </div>
    </section>
  );
}

function Product() {
  const [selected, setSelected] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  function onKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    if (event.key === 'ArrowRight') next = (index + 1) % previews.length;
    else if (event.key === 'ArrowLeft')
      next = (index + previews.length - 1) % previews.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = previews.length - 1;
    else return;
    event.preventDefault();
    setSelected(next);
    tabs.current[next]?.focus();
  }
  return (
    <section className="home-section home-product" id="product">
      <div className="home-container">
        <Reveal className="home-section-heading">
          <p className="home-kicker">ONE PLATFORM. EVERY PERSPECTIVE.</p>
          <h2>
            Powerful tools.
            <br />A beautifully connected experience.
          </h2>
          <p>A dedicated workspace for the way you contribute.</p>
        </Reveal>
        <div
          className="home-product-tabs"
          role="tablist"
          aria-label="Role-specific product previews"
        >
          {previews.map((preview, index) => (
            <button
              key={preview.role}
              ref={(node) => {
                tabs.current[index] = node;
              }}
              role="tab"
              id={`preview-tab-${index}`}
              aria-selected={selected === index}
              aria-controls={`preview-panel-${index}`}
              tabIndex={selected === index ? 0 : -1}
              onKeyDown={(event) => onKey(event, index)}
              onClick={() => setSelected(index)}
            >
              {preview.role}
            </button>
          ))}
        </div>
        <Reveal>
          <DashboardPreview selected={selected} />
        </Reveal>
      </div>
    </section>
  );
}

function ConnectionStatus() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: checkHealth,
    retry: false,
    refetchInterval: 30000,
  });
  const Icon = health.isPending
    ? LoaderCircle
    : health.isError
      ? WifiOff
      : Wifi;
  return (
    <div className="home-health" role="status" aria-live="polite">
      <Icon size={13} aria-hidden="true" />
      {health.isPending
        ? 'Checking connection'
        : health.isError
          ? 'Backend disconnected'
          : 'Backend connected'}
      {health.isError && (
        <button onClick={() => void health.refetch()}>Retry</button>
      )}
    </div>
  );
}

export default function Homepage() {
  return (
    <MotionConfig reducedMotion="user">
      <div className="foodguard-home">
        <a className="home-skip" href="#main-content">
          Skip to content
        </a>
        <Header />
        <main id="main-content">
          <section id="home" className="home-hero">
            <div className="home-container home-hero-grid">
              <div className="home-hero-copy">
                <motion.p
                  className="home-kicker"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ duration: 0.4 }}
                >
                  <span className="home-kicker-line" /> GOOD FOOD. SHARED
                  PURPOSE.
                </motion.p>
                <h1>
                  {['Good food', 'deserves a better', 'destination.'].map(
                    (line, index) => (
                      <motion.span
                        key={line}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.5, delay: index * 0.08 }}
                      >
                        {line}
                        {index < 2 ? ' ' : ''}
                      </motion.span>
                    ),
                  )}
                </h1>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.2, duration: 0.5 }}
                >
                  <p className="home-hero-description">
                    Connect surplus with possibility. FoodGuard brings donors,
                    orphanages and volunteers together for thoughtful food
                    distribution, coordinated deliveries and planned IoT
                    monitoring.
                  </p>
                  <div className="home-hero-actions">
                    <Link to="/register" className="home-button">
                      Get Started <ArrowUpRight size={18} aria-hidden="true" />
                    </Link>
                    <a href="#how-it-works" className="home-text-link">
                      Explore How It Works{' '}
                      <ArrowDown size={16} aria-hidden="true" />
                    </a>
                  </div>
                  <p className="home-hero-micro">
                    <Users size={16} aria-hidden="true" /> Built for
                    communities. Connected by care.
                  </p>
                </motion.div>
              </div>
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, delay: 0.15 }}
              >
                <HeroPreview />
              </motion.div>
            </div>
            <div className="home-container home-capabilities">
              {[
                [Network, 'Intelligent food distribution'],
                [MapPin, 'Location-based discovery'],
                [Truck, 'Coordinated delivery tracking'],
                [Radio, 'IoT-enabled monitoring', 'Planned'],
              ].map(([Icon, text, label]) => {
                const CapabilityIcon = Icon as typeof Network;
                return (
                  <div key={text as string}>
                    <CapabilityIcon
                      size={20}
                      strokeWidth={1.6}
                      aria-hidden="true"
                    />
                    <span>
                      {text as string}
                      {label && <small>{label as string}</small>}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section id="impact" className="home-section home-impact">
            <div className="home-container home-impact-grid">
              <Reveal className="home-impact-art">
                <span className="home-kicker">
                  A BETTER USE FOR WHAT WE HAVE
                </span>
                <div className="home-impact-words">
                  <span>
                    Prepared
                    <br />
                    with care.
                  </span>
                  <ArrowDown size={34} strokeWidth={1} />
                  <span>
                    Shared
                    <br />
                    with purpose<span className="home-orange-dot">.</span>
                  </span>
                </div>
                <div className="home-impact-art-bottom">
                  <Leaf size={21} strokeWidth={1.5} />
                  <span>
                    Less waste starts
                    <br />
                    with a better connection.
                  </span>
                </div>
              </Reveal>
              <Reveal className="home-impact-copy">
                <p className="home-kicker">THE OPPORTUNITY IN EVERY DONATION</p>
                <h2>
                  Food should nourish people.
                  <br />
                  <span>Not end up as waste.</span>
                </h2>
                <p>
                  Surplus food and unmet needs can exist just streets apart.
                  What’s often missing is a reliable way to connect them.
                </p>
                <p>
                  Discovery takes time. Transportation needs coordination.
                  Conditions along the way matter. Without a shared view, good
                  intentions can lose their way.
                </p>
                <div className="home-impact-principle">
                  <HeartHandshake size={24} strokeWidth={1.5} />
                  <p>
                    FoodGuard makes the journey more connected,
                    <br />
                    so every participant can play their part.
                  </p>
                </div>
                <a className="home-text-link" href="#how-it-works">
                  See how the pieces come together <ArrowRight size={16} />
                </a>
              </Reveal>
            </div>
          </section>

          <section className="home-solution">
            <div className="home-container">
              <Reveal className="home-solution-heading">
                <p className="home-kicker">
                  INDIVIDUAL EFFORT. COLLECTIVE PURPOSE.
                </p>
                <h2>
                  One connected platform.
                  <br />A more responsible food journey.
                </h2>
              </Reveal>
              <div className="home-network">
                {[
                  [HandHeart, 'Donor', 'Shares surplus'],
                  [HeartHandshake, 'FoodGuard', 'Connects the journey'],
                  [Truck, 'Volunteer', 'Coordinates transport'],
                  [Building2, 'Orphanage', 'Reviews & receives'],
                ].map(([Icon, title, subtitle], index) => {
                  const NodeIcon = Icon as typeof HandHeart;
                  return (
                    <div
                      className={`home-network-node ${index === 1 ? 'home-network-center' : ''}`}
                      key={title as string}
                    >
                      <span>
                        <NodeIcon size={28} strokeWidth={1.4} />
                      </span>
                      <strong>{title as string}</strong>
                      <small>{subtitle as string}</small>
                    </div>
                  );
                })}
              </div>
              <p className="home-network-caption">
                Location-based discovery <span>·</span> Coordinated delivery{' '}
                <span>·</span> Device assignment <span>·</span> Planned
                monitoring
                <br />
                <small>
                  Authorized administrators oversee participants, deliveries and
                  devices.
                </small>
              </p>
            </div>
          </section>
          <Workflow />
          <Features />
          <Technology />
          <Product />

          <section className="home-section home-roles">
            <div className="home-container">
              <Reveal className="home-heading-split">
                <div>
                  <p className="home-kicker">FIND YOUR PLACE IN THE JOURNEY</p>
                  <h2>
                    Different roles.
                    <br />
                    One shared purpose.
                  </h2>
                </div>
                <p>
                  There’s more than one way
                  <br />
                  to make a meaningful contribution.
                </p>
              </Reveal>
              <div className="home-roles-grid">
                {[
                  {
                    Icon: HandHeart,
                    title: 'For donors',
                    subtitle: 'Turn surplus into support.',
                    text: 'For individuals, restaurants, hostels and institutions. Publish donations, coordinate pickup and follow delivery progress.',
                    cta: 'Donate Food',
                    route: '/register/donor',
                  },
                  {
                    Icon: Building2,
                    title: 'For orphanages',
                    subtitle: 'Connect with what’s nearby.',
                    text: 'For eligible receiving organizations. Discover nearby food, reserve full lots and coordinate incoming deliveries.',
                    cta: 'Find Food',
                    route: '/register/orphanage',
                  },
                  {
                    Icon: Truck,
                    title: 'For volunteers',
                    subtitle: 'Be the connection that counts.',
                    text: 'Contribute your time to collection and transport. Find nearby tasks and bring each delivery a little closer.',
                    cta: 'Become a Volunteer',
                    route: '/register/volunteer',
                  },
                  {
                    Icon: ShieldCheck,
                    title: 'For administrators',
                    subtitle: 'Keep the network connected.',
                    text: 'For authorized operators. Oversee accounts, deliveries and devices with a clear view of platform operations.',
                    cta: 'Operator Sign In',
                    route: '/login',
                  },
                ].map((role, index) => (
                  <Reveal className="home-role" key={role.title}>
                    <div className="home-role-top">
                      <role.Icon size={27} strokeWidth={1.4} />
                      <span>0{index + 1}</span>
                    </div>
                    <p>{role.title}</p>
                    <h3>{role.subtitle}</h3>
                    <p>{role.text}</p>
                    <Link to={role.route}>
                      {role.cta}
                      <ArrowUpRight size={17} />
                    </Link>
                    {index === 3 && <small>Provisioned accounts only</small>}
                  </Reveal>
                ))}
              </div>
            </div>
          </section>

          <section className="home-section home-tracking">
            <div className="home-container home-tracking-grid">
              <Reveal>
                <p className="home-kicker">
                  A CLEARER PICTURE, FROM END TO END
                </p>
                <h2>
                  Visibility throughout
                  <br />
                  the entire journey.
                </h2>
                <p>
                  From the first claim to the final review, each recorded step
                  helps participants coordinate with context.
                </p>
                <div className="home-lifecycle">
                  {[
                    'AWAITING_CLAIM',
                    'ASSIGNED',
                    'PICKED_UP',
                    'IN_TRANSIT',
                    'DELIVERED or REJECTED',
                  ].map((state, index) => (
                    <div key={state}>
                      <span>
                        {index < 3 ? (
                          <Check size={12} />
                        ) : index === 3 ? (
                          <Truck size={12} />
                        ) : (
                          <CheckCheck size={12} />
                        )}
                      </span>
                      <code>{state}</code>
                    </div>
                  ))}
                </div>
                <p className="home-tracking-note">
                  Holds require authorized review. Eligible reservations can be
                  cancelled before pickup. Location sharing is consented and
                  restricted to authorized participants.
                </p>
              </Reveal>
              <Reveal className="home-tracking-preview">
                <div className="home-tracking-preview-top">
                  <span>
                    <span className="home-dot" /> Delivery journey
                  </span>
                  <span>Product demonstration</span>
                </div>
                <RouteMap detailed />
                <div className="home-tracking-info">
                  <div>
                    <Truck size={19} />
                    <span>
                      <strong>In transit</strong>
                      <small>Illustrative delivery stage</small>
                    </span>
                  </div>
                  <div>
                    <Radio size={19} />
                    <span>
                      <strong>Device assigned</strong>
                      <small>Live telemetry not available</small>
                    </span>
                  </div>
                </div>
                <p>No real GPS data or personal locations are shown.</p>
              </Reveal>
            </div>
          </section>

          <section id="faq" className="home-section home-faq">
            <div className="home-container home-faq-grid">
              <Reveal>
                <p className="home-kicker">A LITTLE MORE CLARITY</p>
                <h2>
                  Good questions.
                  <br />
                  Thoughtful answers.
                </h2>
                <p>
                  Get to know the platform
                  <br />
                  before you take your first step.
                </p>
              </Reveal>
              <div>
                {faqs.map(([question, answer]) => (
                  <details key={question}>
                    <summary>
                      {question}
                      <ChevronDown size={18} aria-hidden="true" />
                    </summary>
                    <p>{answer}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>

          <section className="home-final">
            <div className="home-container">
              <Reveal>
                <p className="home-kicker">LET’S MAKE THE NEXT CONNECTION</p>
                <h2>
                  A better destination
                  <br />
                  starts with you<span>.</span>
                </h2>
                <p>
                  Share what you have. Give a little time.
                  <br />
                  Be part of a more thoughtful food journey.
                </p>
                <Link to="/register" className="home-button">
                  Find Your Role <ArrowUpRight size={19} />
                </Link>
              </Reveal>
              <div className="home-final-mark" aria-hidden="true">
                <HeartHandshake strokeWidth={0.6} />
              </div>
            </div>
          </section>
        </main>
        <footer className="home-footer">
          <div className="home-container">
            <div className="home-footer-top">
              <div>
                <a href="#home" aria-label="FoodGuard home">
                  <Brand />
                </a>
                <p>
                  Good food. Better connections.
                  <br />A shared responsibility.
                </p>
              </div>
              <nav aria-label="Footer platform links">
                <strong>Explore</strong>
                <a href="#how-it-works">How It Works</a>
                <a href="#features">Features</a>
                <a href="#technology">Technology</a>
              </nav>
              <nav aria-label="Footer participation links">
                <strong>Get involved</strong>
                <Link to="/register/donor">Become a Donor</Link>
                <Link to="/register/orphanage">Register an Orphanage</Link>
                <Link to="/register/volunteer">Become a Volunteer</Link>
              </nav>
              <nav aria-label="Footer account links">
                <strong>FoodGuard</strong>
                <a href="#impact">Our Impact</a>
                <a href="#faq">FAQ</a>
                <Link to="/login">
                  Sign In <ArrowUpRight size={13} />
                </Link>
              </nav>
            </div>
            <div className="home-footer-bottom">
              <span>
                © {new Date().getFullYear()} FoodGuard. Built with purpose.
              </span>
              <ConnectionStatus />
              <span>Care at every connection.</span>
            </div>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
