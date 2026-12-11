import React from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Clock,
  KeyRound,
  Lock,
  MailCheck,
  QrCode,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { PublicLayout } from '../layouts/PublicLayout';
import { HeroIllustration } from '../assets/HeroIllustration';

const FEATURES = [
  {
    icon: <QrCode className="h-6 w-6 text-electric-600 dark:text-electric-400" />,
    title: 'QR Code Authentication',
    desc: 'Generates opaque, cryptographically random challenge tokens rendered as scannable QR codes without exposing user secrets.',
  },
  {
    icon: <ShieldCheck className="h-6 w-6 text-apricot-500 dark:text-apricot-300" />,
    title: 'Two-Step Verification',
    desc: 'Scanning a QR code only confirms the pending challenge—session access is strictly gated behind 6-digit email OTP verification.',
  },
  {
    icon: <MailCheck className="h-6 w-6 text-electric-600 dark:text-electric-400" />,
    title: 'Secure OTP Delivery',
    desc: 'Generates 6-digit codes via Node.js crypto.randomInt, stores salted HMAC verifiers, and delivers alerts directly over SMTP.',
  },
  {
    icon: <Clock className="h-6 w-6 text-apricot-500 dark:text-apricot-300" />,
    title: 'Time-Limited Authentication',
    desc: 'QR challenges expire in 120 seconds and OTP codes expire in 5 minutes, shrinking the attack window dramatically.',
  },
  {
    icon: <ShieldAlert className="h-6 w-6 text-electric-600 dark:text-electric-400" />,
    title: 'Replay Attack Prevention',
    desc: 'Single-use atomic database state transitions immediately reject consumed, superseded, or reused QR challenges and OTPs.',
  },
  {
    icon: <Activity className="h-6 w-6 text-apricot-500 dark:text-apricot-300" />,
    title: 'Login Activity Monitoring',
    desc: 'Every registration, scan, OTP failure, and session event is audit-logged with IP and device telemetry for users and admins.',
  },
];

const STEPS = [
  { step: '01', title: 'Register an account', desc: 'Create your protected profile with Argon2id-hashed credentials.', icon: <UserPlus className="h-5 w-5" /> },
  { step: '02', title: 'Initiate login', desc: 'Verify your registered email and password to open a pending transaction.', icon: <Lock className="h-5 w-5" /> },
  { step: '03', title: 'Generate and scan QR code', desc: 'Scan the 120s single-use QR challenge from an authorised device.', icon: <QrCode className="h-5 w-5" /> },
  { step: '04', title: 'Validate QR challenge', desc: 'Express REST API verifies the challenge hash atomically and prevents replays.', icon: <ShieldCheck className="h-5 w-5" /> },
  { step: '05', title: 'Receive and verify OTP', desc: 'Enter the 6-digit one-time password sent to your registered email.', icon: <KeyRound className="h-5 w-5" /> },
  { step: '06', title: 'Access secure dashboard', desc: 'Receive an HTTP-only session cookie and enter your protected workspace.', icon: <Activity className="h-5 w-5" /> },
];

export const LandingPage: React.FC = () => {
  return (
    <PublicLayout>
      {/* Hero Section */}
      <section id="home" className="relative overflow-hidden py-16 sm:py-24">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:px-8">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-apricot-300/70 bg-gradient-to-r from-electric-600/10 to-apricot-300/25 px-3.5 py-1.5 text-xs font-semibold text-electric-700 dark:border-apricot-300/30 dark:from-electric-600/20 dark:to-apricot-400/15 dark:text-apricot-200">
              <ShieldCheck className="h-4 w-4 text-apricot-500 dark:text-apricot-300" />
              E-QR &amp; OTP Authentication · Dual-Layer Security
            </div>
            <h1 className="mt-6 text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-5xl lg:text-[52px] lg:leading-[1.12]">
              Secure Authentication Through{' '}
              <span className="bg-gradient-to-r from-electric-600 via-blue-500 to-apricot-400 bg-clip-text text-transparent dark:from-electric-400 dark:via-sky-300 dark:to-apricot-300">
                QR Code &amp; OTP
              </span>
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300 sm:text-lg">
              Experience a smarter and safer way to authenticate your identity with dual-layer verification technology.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <Link to="/register" className="btn-primary px-6 py-3 text-base">
                Get Started
                <ArrowRight className="h-4 w-4" />
              </Link>
              <a href="#features" className="btn-secondary px-6 py-3 text-base">
                Explore Features
              </a>
            </div>

            <div className="mt-10 grid grid-cols-3 gap-4 border-t border-slate-200/80 pt-6 dark:border-slate-800/80">
              <div>
                <p className="text-xl font-bold text-slate-900 dark:text-white">Argon2id</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Password Hashing</p>
              </div>
              <div>
                <p className="text-xl font-bold text-slate-900 dark:text-white">120s TTL</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Single-Use QR Token</p>
              </div>
              <div>
                <p className="text-xl font-bold text-slate-900 dark:text-white">6-Digit OTP</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">HMAC-Protected Verifier</p>
              </div>
            </div>
          </div>

          <HeroIllustration />
        </div>
      </section>

      {/* Features Section */}
      <section id="features" className="border-t border-apricot-200/70 bg-gradient-to-b from-apricot-50/70 to-blue-50/50 py-20 dark:border-blue-800/50 dark:bg-none dark:bg-navy-900/40">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-xs font-semibold uppercase tracking-widest text-apricot-500 dark:text-apricot-300">Core Security Architecture</span>
            <h2 className="mt-2 text-3xl font-bold text-slate-900 dark:text-white sm:text-4xl">Engineered to Stop Credential Attacks</h2>
            <p className="mt-3 text-slate-600 dark:text-slate-400">
              Every authentication factor is cryptographically isolated, short-lived, and continuously monitored.
            </p>
          </div>

          <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feat, idx) => (
              <div
                key={feat.title}
                className="glass-panel p-6 transition-transform duration-200 hover:-translate-y-1 hover:border-apricot-400/70 dark:hover:border-apricot-300/50"
              >
                <div
                  className={`flex h-12 w-12 items-center justify-center rounded-xl border ${
                    idx % 2 === 0
                      ? 'bg-electric-600/10 border-electric-500/25 dark:bg-electric-600/15 dark:border-electric-500/30'
                      : 'bg-apricot-100 border-apricot-300/70 dark:bg-apricot-400/15 dark:border-apricot-300/30'
                  }`}
                >
                  {feat.icon}
                </div>
                <h3 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">{feat.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{feat.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How It Works Section */}
      <section id="how-it-works" className="border-t border-apricot-200/70 py-20 dark:border-blue-800/50">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-xs font-semibold uppercase tracking-widest text-electric-600 dark:text-electric-400">Authentication Workflow</span>
            <h2 className="mt-2 text-3xl font-bold text-slate-900 dark:text-white sm:text-4xl">How It Works in 6 Verified Steps</h2>
            <p className="mt-3 text-slate-600 dark:text-slate-400">
              Seamless across desktop and mobile devices—requiring possession, challenge confirmation, and email verification.
            </p>
          </div>

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {STEPS.map((item) => (
              <div key={item.step} className="glass-panel relative p-6">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold tracking-wider text-apricot-500 dark:text-apricot-300">STEP {item.step}</span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-blue-50 to-apricot-100 text-electric-600 border border-apricot-200 dark:from-navy-800 dark:to-navy-800 dark:text-apricot-300 dark:border-blue-700/60">
                    {item.icon}
                  </div>
                </div>
                <h3 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">{item.title}</h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* About Project Section */}
      <section id="about" className="border-t border-apricot-200/70 bg-gradient-to-b from-blue-50/50 to-apricot-50/70 py-20 dark:border-blue-800/50 dark:bg-none dark:bg-navy-900/50">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="glass-panel grid gap-8 p-8 sm:p-12 lg:grid-cols-5 lg:items-center">
            <div className="lg:col-span-3">
              <span className="text-xs font-semibold uppercase tracking-widest text-apricot-500 dark:text-apricot-300">About The Project</span>
              <h2 className="mt-2 text-2xl font-bold text-slate-900 dark:text-white sm:text-3xl">
                Why Combine QR Challenges with Email OTP?
              </h2>
              <p className="mt-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300 sm:text-base">
                Traditional password-only logins fail against phishing, credential stuffing, and brute-force attacks.
                <strong>E-QR &amp; OTP Authentication</strong> strengthens web authentication by
                requiring two distinct out-of-band confirmations before issuing an HTTP-only session cookie.
              </p>
              <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400 sm:text-base">
                First, an authorised scanning device confirms an opaque, hashed, 120-second QR challenge across sessions.
                Only after that challenge is validated atomically does the backend dispatch a cryptographically generated
                6-digit OTP to the user&apos;s verified email address—ensuring neither stolen passwords nor intercepted QR
                codes alone can compromise an account.
              </p>
            </div>
            <div className="lg:col-span-2 space-y-4">
              <div className="rounded-xl border border-blue-200/80 bg-blue-50/70 p-4 dark:border-blue-800/70 dark:bg-navy-950/80">
                <p className="text-xs font-semibold uppercase tracking-wider text-electric-600 dark:text-electric-400">Backend &amp; Persistence</p>
                <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">Node.js, Express, PostgreSQL &amp; SQLite</p>
              </div>
              <div className="flex gap-3 pt-2">
                <Link to="/login" className="btn-primary flex-1">
                  User Login
                </Link>
                <Link to="/admin/login" className="btn-secondary flex-1">
                  Admin Portal
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </PublicLayout>
  );
};
