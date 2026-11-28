import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  HeartHandshake,
  ShieldCheck,
  Truck,
  Wifi,
  WifiOff,
  LoaderCircle,
} from 'lucide-react';
import { checkHealth } from './lib/api';
export default function App() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: checkHealth,
    retry: false,
    refetchInterval: 30000,
  });
  const state = health.isPending
    ? 'Checking connection'
    : health.isError
      ? 'Backend disconnected'
      : 'Backend connected';
  const Icon = health.isPending
    ? LoaderCircle
    : health.isError
      ? WifiOff
      : Wifi;
  return (
    <div className="min-h-screen bg-[#f8faf6] text-[#17372b]">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6">
        <a href="#home" className="flex items-center gap-2 text-xl font-bold">
          <HeartHandshake aria-hidden="true" className="text-emerald-700" />{' '}
          FoodGuard
        </a>
        <span className="text-sm font-medium text-[#456255]">
          Food with purpose
        </span>
        <nav
          aria-label="Main navigation"
          className="flex flex-wrap gap-4 text-sm"
        >
          <Link to="/login">Sign in</Link>
          <Link to="/register">Join FoodGuard</Link>
        </nav>
      </header>
      <main id="home" className="mx-auto max-w-6xl px-6 pb-20 pt-12 sm:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-2">
          <section>
            <p className="mb-5 text-sm font-bold uppercase tracking-[0.2em] text-emerald-700">
              A community effort
            </p>
            <h1 className="max-w-2xl text-4xl font-bold leading-tight tracking-tight sm:text-6xl">
              Good food.
              <br />
              Greater impact.
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-[#456255]">
              FoodGuard brings donors, recipient organizations, and volunteers
              together to coordinate surplus food donations with care.
            </p>
            <a
              href="#how-it-works"
              className="mt-8 inline-flex items-center gap-2 rounded-full bg-[#176447] px-6 py-3 font-semibold text-white hover:bg-[#104c35] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#176447]"
            >
              How it works <ArrowRight size={18} aria-hidden="true" />
            </a>
            <div
              role="status"
              aria-live="polite"
              className="mt-10 flex items-center gap-2 text-sm font-medium"
            >
              <Icon size={18} aria-hidden="true" />
              {state}
              {health.isError && (
                <button
                  onClick={() => void health.refetch()}
                  className="ml-2 underline"
                >
                  Retry
                </button>
              )}
            </div>
          </section>
          <aside className="rounded-3xl bg-[#dfeee3] p-8 sm:p-12">
            <p className="text-sm font-bold uppercase tracking-widest text-emerald-800">
              Together, we can
            </p>
            <p className="mt-4 text-3xl font-semibold leading-snug">
              Make every donation count.
            </p>
            <div className="mt-10 space-y-5 text-[#365a48]">
              <p className="flex gap-3">
                <HeartHandshake aria-hidden="true" /> Donors share surplus food
              </p>
              <p className="flex gap-3">
                <ShieldCheck aria-hidden="true" /> Organizations coordinate
                receipt
              </p>
              <p className="flex gap-3">
                <Truck aria-hidden="true" /> Volunteers support delivery
              </p>
            </div>
          </aside>
        </div>
        <section
          id="how-it-works"
          className="mt-24 border-t border-[#d5e4d9] pt-10"
        >
          <h2 className="text-2xl font-bold">Built around people</h2>
          <p className="mt-4 max-w-2xl leading-relaxed text-[#456255]">
            Participants will register and complete the appropriate review
            process before taking part. FoodGuard is being prepared for a
            connected, accountable workflow.
          </p>
        </section>
      </main>
    </div>
  );
}
