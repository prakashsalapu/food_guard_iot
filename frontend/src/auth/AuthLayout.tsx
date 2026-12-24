import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, HeartHandshake } from 'lucide-react';
import { motion } from 'motion/react';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import './auth.css';

function CommunityIllustration() {
  return (
    <svg className="auth-community" viewBox="0 0 600 150" role="img" aria-label="Donor to volunteer to orphanage">
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M110 90 C165 76 190 118 257 106 M359 106 C405 110 429 77 481 89" />
        <circle cx="166" cy="94" r="4" fill="currentColor" /><circle cx="434" cy="89.56" r="4" fill="currentColor" />
        <path d="M20 100h90M27 100V48h76v52M20 48l10-17h70l10 17c-4 8-13 8-17 0-4 8-13 8-17 0-4 8-13 8-17 0-4 8-13 8-17 0-4 8-13 8-22 0zM45 100V71h35v29M52 71c-9-12 2-14 10-4 8-10 19-8 10 4M62 77v16m-6-16v6m12-6v16" />
        <path d="M257 92h100l-7-14h-17l-8-30h-12M269 92a13 13 0 1 0 26 0m38 0a13 13 0 1 0 26 0M278 78h30c8 0 12-5 12-14V41M266 78h34l-6-11h-20zM267 64V43c0-3 3-5 6-5h28c3 0 5 2 5 5v23M278 58c2-9 8-12 17-12-2 9-7 13-17 12zm2-2 12-8M324 43a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM235 65h20m-25 8h25" />
        <path d="M481 100h100M488 100V55h-7l50-35 50 35h-7v45M521 100V76a10 10 0 0 1 20 0v24M497 68h14v16h-14zm54 0h14v16h-14zM531 47c-15-10-10-19 0-12 10-7 15 2 0 12z" />
      </g>
      <g fill="currentColor" textAnchor="middle" fontSize="17" fontFamily="Inter, sans-serif"><text x="65" y="130">Donor</text><text x="306" y="139">Volunteer</text><text x="531" y="130">Orphanage</text></g>
    </svg>
  );
}

export function AuthLayout({ title, description, children, variant }: {
  title: string; description: string; children: ReactNode; variant?: 'login' | 'signup' | 'recovery';
}) {
  return (
    <div className={`auth-experience${variant ? ` auth-experience--compact auth-experience--${variant}` : ''}`}>
      <a className="auth-skip-link" href="#auth-content">Skip to form</a>
      <div className="auth-split">
        <aside className="auth-story" aria-label="About FoodGuard">
          <div className="auth-story-copy">
            <HeartHandshake className="auth-brand-icon" strokeWidth={1.6} aria-hidden="true" />
            <div className="auth-brand-message">
              <p className="auth-display">Hello<br />{' '}FoodGuard!</p>
              <p className="auth-story-description">Share food. Deliver hope. Nourish communities.</p>
            </div>
            <CommunityIllustration />
          </div>
          <footer className="auth-story-footer">© {new Date().getFullYear()} FoodGuard. All rights reserved.</footer>
        </aside>
        <main id="auth-content" className="auth-form-panel" tabIndex={-1}>
          <Link to="/" className="auth-back-home"><ArrowLeft size={14} aria-hidden="true" /> Back to homepage</Link>
          <motion.div className="auth-form-content" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: 0.08 }}>
            <h1>{title}</h1>
            <p className="auth-introduction">{description}</p>
            {children}
          </motion.div>
          <p className="auth-form-footnote"><HeartHandshake size={14} aria-hidden="true" /> A more thoughtful food journey starts here.</p>
        </main>
      </div>
    </div>
  );
}
