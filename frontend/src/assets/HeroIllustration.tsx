import React from 'react';

export const HeroIllustration: React.FC = () => {
  return (
    <div className="relative mx-auto w-full max-w-lg select-none">
      {/* Ambient glow */}
      <div className="absolute -inset-6 rounded-full bg-gradient-to-tr from-electric-600/25 via-blue-400/15 to-apricot-300/30 blur-3xl" />

      <div className="glass-panel relative overflow-hidden p-6 sm:p-8">
        <div className="mb-4 flex items-center justify-between border-b border-apricot-200/70 pb-3 dark:border-blue-800/70">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-apricot-400 animate-pulse dark:bg-apricot-300" />
            <span className="text-xs font-semibold uppercase tracking-wider text-electric-600 dark:text-electric-400">
              Dual-Layer Verification Live
            </span>
          </div>
          <span className="rounded-full bg-apricot-100/90 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-apricot-500 border border-apricot-300/70 dark:bg-apricot-400/15 dark:text-apricot-300 dark:border-apricot-300/30">
            TLS 1.3 · Argon2id
          </span>
        </div>

        <svg
          viewBox="0 0 480 340"
          className="h-auto w-full"
          role="img"
          aria-label="Illustration of a smartphone scanning a secure QR code followed by 6-digit OTP verification and protected dashboard login"
        >
          <defs>
            <linearGradient id="screenGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#0a1530" />
              <stop offset="100%" stopColor="#172e61" />
            </linearGradient>
            <linearGradient id="shieldGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#fb923c" />
            </linearGradient>
          </defs>

          {/* Desktop Browser Card */}
          <rect x="18" y="24" width="250" height="215" rx="14" fill="#070d1f" stroke="#1e293b" strokeWidth="2" />
          <rect x="18" y="24" width="250" height="28" rx="14" fill="#0f172a" />
          <circle cx="36" cy="38" r="4" fill="#ef4444" opacity="0.8" />
          <circle cx="50" cy="38" r="4" fill="#f59e0b" opacity="0.8" />
          <circle cx="64" cy="38" r="4" fill="#10b981" opacity="0.8" />
          <rect x="82" y="32" width="120" height="12" rx="6" fill="#1e293b" />

          {/* QR Matrix inside Desktop Card */}
          <rect x="83" y="72" width="120" height="120" rx="12" fill="#ffffff" />
          <g fill="#070d1f">
            {/* Finder corners */}
            <rect x="95" y="84" width="28" height="28" rx="4" />
            <rect x="101" y="90" width="16" height="16" rx="2" fill="#ffffff" />
            <rect x="105" y="94" width="8" height="8" rx="1" />

            <rect x="163" y="84" width="28" height="28" rx="4" />
            <rect x="169" y="90" width="16" height="16" rx="2" fill="#ffffff" />
            <rect x="173" y="94" width="8" height="8" rx="1" />

            <rect x="95" y="152" width="28" height="28" rx="4" />
            <rect x="101" y="158" width="16" height="16" rx="2" fill="#ffffff" />
            <rect x="105" y="162" width="8" height="8" rx="1" />

            {/* Data modules */}
            <rect x="133" y="88" width="8" height="8" rx="1" />
            <rect x="145" y="88" width="8" height="8" rx="1" />
            <rect x="133" y="102" width="8" height="8" rx="1" />
            <rect x="145" y="114" width="10" height="10" rx="2" fill="#2563eb" />
            <rect x="133" y="128" width="8" height="8" rx="1" />
            <rect x="149" y="132" width="8" height="8" rx="1" />
            <rect x="165" y="124" width="8" height="8" rx="1" />
            <rect x="179" y="124" width="8" height="8" rx="1" />
            <rect x="133" y="148" width="8" height="8" rx="1" />
            <rect x="145" y="160" width="8" height="8" rx="1" />
            <rect x="163" y="152" width="8" height="8" rx="1" />
            <rect x="177" y="164" width="10" height="10" rx="2" />
            <rect x="157" y="170" width="8" height="8" rx="1" />
            <rect x="103" y="124" width="8" height="8" rx="1" />
            <rect x="115" y="134" width="8" height="8" rx="1" />
          </g>
          {/* Scan beam */}
          <rect x="83" y="126" width="120" height="3" fill="#fb923c" opacity="0.9" />
          <text x="143" y="214" textAnchor="middle" fill="#fdba74" fontSize="11" fontFamily="Inter, sans-serif" fontWeight="600">
            Challenge TTL: 120s
          </text>

          {/* Connector Line */}
          <path d="M 268 135 C 296 135, 296 135, 322 135" stroke="#fb923c" strokeWidth="2.5" strokeDasharray="5 5" fill="none" />
          <circle cx="295" cy="135" r="5" fill="#fdba74" />

          {/* Smartphone Scanner Card */}
          <rect x="322" y="36" width="136" height="252" rx="22" fill="url(#screenGrad)" stroke="#3b82f6" strokeWidth="2" />
          <rect x="366" y="48" width="48" height="6" rx="3" fill="#1e293b" />
          {/* Shield inside phone */}
          <path
            d="M390 74 L416 84 V104 C416 121 404 134 390 140 C376 134 364 121 364 104 V84 L390 74 Z"
            fill="url(#shieldGrad)"
          />
          <path
            d="M380 106 L387 113 L401 99"
            stroke="#ffffff"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <text x="390" y="164" textAnchor="middle" fill="#e2e8f0" fontSize="11" fontWeight="700" fontFamily="Inter, sans-serif">
            QR Confirmed
          </text>
          <text x="390" y="180" textAnchor="middle" fill="#94a3b8" fontSize="9.5" fontFamily="Inter, sans-serif">
            Email OTP Dispatched
          </text>

          {/* OTP Boxes on Phone */}
          <g transform="translate(338, 198)">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <g key={i} transform={`translate(${i * 17.5}, 0)`}>
                <rect width="14" height="20" rx="4" fill="#070d1f" stroke="#3b82f6" strokeWidth="1.2" />
                <circle cx="7" cy="10" r="2.2" fill="#93c5fd" />
              </g>
            ))}
          </g>

          <rect x="342" y="236" width="96" height="26" rx="8" fill="url(#shieldGrad)" />
          <text x="390" y="253" textAnchor="middle" fill="#ffffff" fontSize="10.5" fontWeight="700" fontFamily="Inter, sans-serif">
            Session Granted
          </text>

          {/* Bottom Security Status Pill */}
          <rect x="18" y="256" width="280" height="62" rx="14" fill="#0f172a" stroke="#1e293b" strokeWidth="1.5" />
          <circle cx="48" cy="287" r="14" fill="#10b981" opacity="0.18" />
          <path
            d="M42 287 L46 291 L54 283"
            stroke="#34d399"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
          <text x="74" y="282" fill="#f8fafc" fontSize="11.5" fontWeight="700" fontFamily="Inter, sans-serif">
            Zero-Trust Multi-Factor Gate
          </text>
          <text x="74" y="299" fill="#94a3b8" fontSize="10" fontFamily="Inter, sans-serif">
            HTTP-Only Cookies · Replay &amp; Brute-Force Protected
          </text>
        </svg>
      </div>
    </div>
  );
};
