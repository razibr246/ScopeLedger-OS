'use client';

import { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, ShieldCheck, Sparkles, FileSpreadsheet } from 'lucide-react';

export interface ActivityNotification {
  id: string;
  title: string;
  detail: string;
  time: string;
  read: boolean;
  tone: 'info' | 'pass' | 'accent';
}

export function NotificationBell({
  notifications,
  onMarkAllRead,
  isBangla = false,
}: {
  notifications: ActivityNotification[];
  onMarkAllRead: () => void;
  isBangla?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const unreadCount = notifications.filter((n) => !n.read).length;

  useEffect(() => {
    const onOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutsideClick);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutsideClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, []);

  const iconFor = (tone: ActivityNotification['tone']) => {
    if (tone === 'pass') return ShieldCheck;
    if (tone === 'accent') return Sparkles;
    return FileSpreadsheet;
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label={isBangla ? 'নোটিফিকেশন খুলুন' : 'Open notifications'}
        aria-expanded={open}
        className="sl-focus relative inline-flex h-8 w-8 items-center justify-center rounded-full border transition-opacity hover:opacity-85"
        style={{
          backgroundColor: 'var(--sl-surface)',
          borderColor: 'var(--sl-border-strong)',
          color: 'var(--sl-text)',
        }}
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white"
            style={{ background: 'var(--sl-grad-btn)' }}
          >
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label={isBangla ? 'নোটিফিকেশন তালিকা' : 'Notifications'}
          className="sl-card-elevated sl-reveal absolute right-0 top-11 z-40 w-80 overflow-hidden rounded-2xl border shadow-2xl sm:w-96"
        >
          <div
            className="flex items-center justify-between border-b px-4 py-3"
            style={{ borderColor: 'var(--sl-border)' }}
          >
            <span className="text-sm font-semibold" style={{ color: 'var(--sl-text)' }}>
              {isBangla ? 'সাম্প্রতিক কার্যক্রম' : 'Recent Activity'}
            </span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1 text-xs font-medium transition-opacity hover:opacity-80"
                style={{ color: 'var(--sl-accent)' }}
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isBangla ? 'সব পড়া হয়েছে' : 'Mark all read'}</span>
              </button>
            )}
          </div>

          <ul className="max-h-80 divide-y overflow-y-auto" style={{ borderColor: 'var(--sl-border)' }}>
            {notifications.length === 0 ? (
              <li className="px-4 py-8 text-center text-sm" style={{ color: 'var(--sl-text-muted)' }}>
                {isBangla ? 'কোনো নতুন নোটিফিকেশন নেই।' : 'All caught up.'}
              </li>
            ) : (
              notifications.map((n) => {
                const Icon = iconFor(n.tone);
                return (
                  <li
                    key={n.id}
                    className="flex items-start gap-3 px-4 py-3 transition-colors"
                    style={{
                      backgroundColor: n.read ? 'transparent' : 'var(--sl-accent-soft)',
                    }}
                  >
                    <div
                      className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border"
                      style={{
                        backgroundColor: 'var(--sl-surface-solid)',
                        borderColor: 'var(--sl-border)',
                        color: 'var(--sl-accent)',
                      }}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium" style={{ color: 'var(--sl-text)' }}>
                        {n.title}
                      </p>
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--sl-text-secondary)' }}>
                        {n.detail}
                      </p>
                      <p className="sl-mono mt-1 text-[11px]" style={{ color: 'var(--sl-text-muted)' }}>
                        {n.time}
                      </p>
                    </div>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
