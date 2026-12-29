'use client';

import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { Clock, ShieldCheck } from 'lucide-react';

/**
 * Interactive cursor-spotlight card with spinning conic border rim
 * (inspired by razib-miah.vercel.app & agroscongress.vercel.app).
 */
export function SpotlightCard({
  children,
  className = '',
  as: Tag = 'div',
}: {
  children: ReactNode;
  className?: string;
  as?: 'div' | 'article' | 'section';
}) {
  const handleMouseMove = (e: MouseEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    e.currentTarget.style.setProperty('--sl-mx', `${x.toFixed(1)}%`);
    e.currentTarget.style.setProperty('--sl-my', `${y.toFixed(1)}%`);
  };

  return (
    <Tag onMouseMove={handleMouseMove} className={`sl-spotlight-card ${className}`}>
      {children}
    </Tag>
  );
}

/**
 * Editorial section header combining ghost outline watermark, monospace
 * eyebrow pill, DM Serif Display headline, and Instrument Serif italic accent.
 */
export function GhostSectionHeader({
  watermark,
  eyebrow,
  title,
  italicAccent,
  subtitle,
  isBangla = false,
}: {
  watermark: string;
  eyebrow: string;
  title: string;
  italicAccent: string;
  subtitle?: string;
  isBangla?: boolean;
}) {
  return (
    <div className="relative mb-5 overflow-hidden pt-2">
      <div aria-hidden="true" className="sl-ghost-title pointer-events-none select-none truncate">
        {watermark}
      </div>
      <div className="relative -mt-10 sm:-mt-16">
        <span className="sl-eyebrow">
          <span className="sl-live-dot" aria-hidden="true" />
          <span>{eyebrow}</span>
        </span>
        <h2
          className={`mt-3 text-3xl font-normal leading-tight sm:text-4xl ${
            isBangla ? 'sl-bangla font-bold' : 'sl-display'
          }`}
          style={{ color: 'var(--sl-text)' }}
        >
          {title}{' '}
          <em className={isBangla ? 'not-italic' : 'sl-italic-grad'} style={isBangla ? { color: 'var(--sl-accent)' } : undefined}>
            {italicAccent}
          </em>
        </h2>
        {subtitle && (
          <p className="mt-2 max-w-2xl text-sm sm:text-base" style={{ color: 'var(--sl-text-secondary)' }}>
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * Explicit data-provenance badge (agroscongress pattern) so users can tell
 * verified rules, AI estimates, and sandbox fixtures apart at a glance.
 */
export function ProvenancePill({
  label,
  tone = 'info',
}: {
  label: string;
  tone?: 'pass' | 'partial' | 'info' | 'sandbox';
}) {
  const cls =
    tone === 'pass'
      ? 'sl-pill-pass'
      : tone === 'partial'
        ? 'sl-pill-partial'
        : tone === 'sandbox'
          ? 'sl-pill-sandbox'
          : 'sl-pill-info';
  return (
    <span
      className={`${cls} inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide`}
    >
      <ShieldCheck className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

/**
 * Live Dhaka local time (BST, UTC+6) & date card for the atmospheric footer.
 */
export function LiveDhakaClock() {
  const [timeStr, setTimeStr] = useState('--:--:--');
  const [dateStr, setDateStr] = useState('Dhaka · UTC+6');

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setTimeStr(
        new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Dhaka',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        }).format(now)
      );
      setDateStr(
        new Intl.DateTimeFormat('en-GB', {
          timeZone: 'Asia/Dhaka',
          weekday: 'short',
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }).format(now)
      );
    };
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div
      className="inline-flex items-center gap-3 rounded-xl border px-3.5 py-2"
      style={{
        backgroundColor: 'rgba(15, 23, 42, 0.72)',
        borderColor: 'rgba(148, 163, 184, 0.24)',
      }}
    >
      <Clock className="h-5 w-5 shrink-0 text-indigo-300" aria-hidden="true" />
      <div>
        <div className="sl-mono text-base font-bold tracking-wider text-indigo-50">{timeStr}</div>
        <div className="sl-mono text-[11px] uppercase tracking-widest text-indigo-200/80">
          Dhaka · {dateStr}
        </div>
      </div>
    </div>
  );
}
