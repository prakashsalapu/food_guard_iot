import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  AnimatePresence,
  motion,
  MotionConfig,
  useReducedMotion,
} from 'motion/react';
import {
  ArrowLeft,
  ArrowUpRight,
  HeartHandshake,
  Network,
  Pause,
  Play,
  Radio,
  Truck,
} from 'lucide-react';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import './auth.css';

const features = [
  {
    title: 'Smart food distribution',
    description:
      'Connect surplus food donors with nearby receiving organizations.',
    Icon: Network,
    label: 'A shared purpose',
  },
  {
    title: 'Connected deliveries',
    description:
      'Coordinate volunteers and track the food distribution journey.',
    Icon: Truck,
    label: 'Care at every connection',
  },
  {
    title: 'Intelligent monitoring',
    description:
      'Designed for IoT-enabled environmental monitoring and risk awareness.',
    Icon: Radio,
    label: 'Live telemetry is planned',
  },
] as const;

function FeatureCarousel() {
  const [selected, setSelected] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [hidden, setHidden] = useState(false);
  const reduced = useReducedMotion();
  const stopped = paused || hovered || focused || hidden || !!reduced;
  useEffect(() => {
    const change = () => setHidden(document.hidden);
    change();
    document.addEventListener('visibilitychange', change);
    return () => document.removeEventListener('visibilitychange', change);
  }, []);
  useEffect(() => {
    if (stopped) return;
    const timer = window.setInterval(
      () => setSelected((value) => (value + 1) % features.length),
      7000,
    );
    return () => window.clearInterval(timer);
  }, [stopped, selected]);
  const feature = features[selected];
  return (
    <section
      className="auth-carousel"
      aria-label="FoodGuard capabilities"
      aria-roledescription="carousel"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setFocused(false);
      }}
    >
      <div className="auth-carousel-top">
        <span>GOOD FOOD. SHARED PURPOSE.</span>
        <span>0{selected + 1} / 03</span>
      </div>
      <div
        className="auth-carousel-stage"
        aria-live={stopped ? 'polite' : 'off'}
        aria-atomic="true"
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={selected}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -5 }}
            transition={{ duration: reduced ? 0 : 0.2 }}
          >
            <div className="auth-carousel-icon">
              <feature.Icon size={22} strokeWidth={1.5} aria-hidden="true" />
              <span>{feature.label}</span>
            </div>
            <h2>{feature.title}</h2>
            <p>{feature.description}</p>
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="auth-carousel-controls">
        <div className="auth-carousel-pagination">
          {features.map((item, index) => (
            <button
              type="button"
              key={item.title}
              aria-label={`Show feature: ${item.title}`}
              aria-pressed={selected === index}
              onClick={() => setSelected(index)}
            >
              <span className={selected === index ? 'is-active' : ''}>
                <i
                  key={`${selected}-${stopped}`}
                  style={{ animationPlayState: stopped ? 'paused' : 'running' }}
                />
              </span>
            </button>
          ))}
        </div>
        <button
          type="button"
          className="auth-carousel-pause"
          aria-label={
            paused ? 'Play feature carousel' : 'Pause feature carousel'
          }
          aria-pressed={paused}
          onClick={() => setPaused(!paused)}
        >
          {paused ? (
            <Play size={13} aria-hidden="true" />
          ) : (
            <Pause size={13} aria-hidden="true" />
          )}
        </button>
      </div>
    </section>
  );
}

export function AuthLayout({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="auth-experience">
        <a className="auth-skip-link" href="#auth-content">
          Skip to form
        </a>
        <motion.div
          className="auth-split"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45 }}
        >
          <aside className="auth-story" aria-label="About FoodGuard">
            <Link className="auth-wordmark" to="/" aria-label="FoodGuard home">
              <span>
                <HeartHandshake
                  size={27}
                  strokeWidth={1.6}
                  aria-hidden="true"
                />
              </span>
              FoodGuard<span className="auth-wordmark-dot">.</span>
            </Link>
            <motion.div
              className="auth-story-copy"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.55, delay: 0.12 }}
            >
              <p className="auth-overline">
                <span /> EVERY CONNECTION COUNTS
              </p>
              <p className="auth-display">
                CONNECTING <em>FOOD.</em>
                <br />
                EMPOWERING <br />
                <em>COMMUNITIES.</em>
              </p>
              <p className="auth-story-description">
                Giving surplus food a better destination through intelligent
                distribution, coordinated deliveries and responsible technology.
              </p>
            </motion.div>
            <FeatureCarousel />
            <div className="auth-story-footer">
              <span>Less waste. More possibility.</span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </div>
          </aside>
          <main id="auth-content" className="auth-form-panel">
            <Link to="/" className="auth-back-home">
              <ArrowLeft size={14} aria-hidden="true" />
              Back to homepage
            </Link>
            <motion.div
              className="auth-form-content"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.08 }}
            >
              <div className="auth-title-row">
                <span className="auth-title-line" />
                <span>FOODGUARD / PLATFORM ACCESS</span>
              </div>
              <h1>{title}</h1>
              <p className="auth-introduction">{description}</p>
              {children}
            </motion.div>
            <p className="auth-form-footnote">
              <HeartHandshake size={14} aria-hidden="true" /> A more thoughtful
              food journey starts here.
            </p>
          </main>
        </motion.div>
        <footer className="auth-page-footer">
          <span>© {new Date().getFullYear()} FoodGuard</span>
          <span>Good food. Better connections.</span>
        </footer>
      </div>
    </MotionConfig>
  );
}

export function GoogleUnavailable({ signup = false }: { signup?: boolean }) {
  return (
    <div className="auth-social">
      <div className="auth-divider">
        <span />
        OR CONTINUE WITH
        <span />
      </div>
      <button
        className="auth-google-button"
        type="button"
        disabled
        aria-describedby="auth-google-unavailable"
      >
        <span className="auth-google-mark" aria-hidden="true">
          G
        </span>
        Continue with Google
      </button>
      <p id="auth-google-unavailable">
        Google {signup ? 'sign-up' : 'sign-in'} isn’t configured yet.
      </p>
    </div>
  );
}
