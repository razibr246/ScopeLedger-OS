'use client';

import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import {
  ArrowRight,
  Command,
  FileSpreadsheet,
  Globe,
  Layers,
  Moon,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Waves,
  X,
} from 'lucide-react';

export interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  keywords?: string;
  group: 'Workspaces' | 'Preferences' | 'Links';
  icon: ComponentType<{ className?: string }>;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  onNavigateTab,
  onToggleTheme,
  onToggleLocale,
  onToggleMotion,
  theme,
  locale,
  reducedMotion,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  onNavigateTab: (tab: 'overview' | 'verification' | 'estimates' | 'scope-guard' | 'erq') => void;
  onToggleTheme: () => void;
  onToggleLocale: () => void;
  onToggleMotion: () => void;
  theme: 'dark' | 'light';
  locale: 'en' | 'bn';
  reducedMotion: boolean;
}) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const items: CommandItem[] = useMemo(
    () => [
      {
        id: 'nav-overview',
        label: locale === 'bn' ? 'ওভারভিউ ড্যাশবোর্ড' : 'Overview & Escrow',
        hint: 'Home',
        keywords: 'overview dashboard escrow rail payout fees savings',
        group: 'Workspaces',
        icon: Layers,
        onSelect: () => onNavigateTab('overview'),
      },
      {
        id: 'nav-verification',
        label: locale === 'bn' ? 'প্রমাণ যাচাই ও অনুমোদন' : 'Verification & Approval',
        hint: 'Review',
        keywords: 'verify evidence approval hitl deliverable milestone release',
        group: 'Workspaces',
        icon: Scale,
        onSelect: () => onNavigateTab('verification'),
      },
      {
        id: 'nav-estimates',
        label: locale === 'bn' ? 'এস্টিমেট ও লাইন আইটেম' : 'Estimates & Line Items',
        hint: 'Billing',
        keywords: 'estimates quotes billing invoice line items price',
        group: 'Workspaces',
        icon: FileSpreadsheet,
        onSelect: () => onNavigateTab('estimates'),
      },
      {
        id: 'nav-scope-guard',
        label: locale === 'bn' ? 'স্কোপ গার্ড' : 'Scope Guard',
        hint: 'Scope',
        keywords: 'scope creep change order sow contract request',
        group: 'Workspaces',
        icon: Sparkles,
        onSelect: () => onNavigateTab('scope-guard'),
      },
      {
        id: 'nav-erq',
        label: locale === 'bn' ? 'বাংলাদেশ ব্যাংক ERQ রিপোর্ট' : 'ERQ Compliance Pack',
        hint: 'Compliance',
        keywords: 'erq bangladesh bank usd bdt retention compliance export',
        group: 'Workspaces',
        icon: ShieldCheck,
        onSelect: () => onNavigateTab('erq'),
      },
      {
        id: 'pref-theme',
        label: theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        hint: 'Theme',
        keywords: 'theme dark light appearance color mode',
        group: 'Preferences',
        icon: theme === 'dark' ? Sun : Moon,
        onSelect: onToggleTheme,
      },
      {
        id: 'pref-locale',
        label: locale === 'en' ? 'ভাষা পরিবর্তন করুন: বাংলা' : 'Switch Language: English',
        hint: locale === 'en' ? 'BN' : 'EN',
        keywords: 'language locale bangla bengali english',
        group: 'Preferences',
        icon: Globe,
        onSelect: onToggleLocale,
      },
      {
        id: 'pref-motion',
        label: reducedMotion ? 'Enable Animations' : 'Reduce Motion',
        hint: 'Motion',
        keywords: 'motion animations calm accessibility reduce',
        group: 'Preferences',
        icon: Waves,
        onSelect: onToggleMotion,
      },
    ],
    [locale, onNavigateTab, onToggleLocale, onToggleMotion, onToggleTheme, reducedMotion, theme]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.hint ?? '').toLowerCase().includes(q) ||
        (item.keywords ?? '').toLowerCase().includes(q)
    );
  }, [items, query]);

  useEffect(() => {
    if (open) {
      const id = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(id);
    }
  }, [open]);

  const closePalette = () => {
    setQuery('');
    setActiveIndex(0);
    onOpenChange(false);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (open) {
          setQuery('');
          setActiveIndex(0);
          onOpenChange(false);
        } else {
          onOpenChange(true);
        }
      } else if (open && e.key === 'Escape') {
        e.preventDefault();
        setQuery('');
        setActiveIndex(0);
        onOpenChange(false);
      } else if (open && e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
      } else if (open && e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
        );
      } else if (open && e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].onSelect();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, filtered, onOpenChange, open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-20 sm:pt-28"
      role="dialog"
      aria-modal="true"
      aria-label="ScopeLedger OS Command Palette"
    >
      <div
        className="fixed inset-0 backdrop-blur-sm"
        style={{ backgroundColor: 'rgba(6, 5, 13, 0.65)' }}
        onClick={closePalette}
        aria-hidden="true"
      />
      <div className="sl-card-elevated sl-reveal relative z-10 w-full max-w-xl overflow-hidden rounded-2xl">
        <div
          className="flex items-center gap-3 border-b px-4 py-3"
          style={{ borderColor: 'var(--sl-border)' }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--sl-accent)' }} aria-hidden="true" />
          <label htmlFor="sl-command-search" className="sr-only">
            Search workspaces and actions
          </label>
          <input
            ref={inputRef}
            id="sl-command-search"
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder={
              locale === 'bn'
                ? 'ওয়ার্কস্পেস বা অ্যাকশন খুঁজুন...'
                : 'Search workspaces, theme, language...'
            }
            className="w-full bg-transparent text-sm outline-none"
            style={{ color: 'var(--sl-text)' }}
          />
          <button
            type="button"
            onClick={closePalette}
            aria-label="Close command palette"
            className="sl-focus inline-flex h-8 w-8 items-center justify-center rounded-lg border"
            style={{
              borderColor: 'var(--sl-border)',
              color: 'var(--sl-text-muted)',
            }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <ul role="listbox" className="max-h-80 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <li className="px-3 py-6 text-center text-sm" style={{ color: 'var(--sl-text-muted)' }}>
              No matching commands
            </li>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIndex;
              return (
                <li key={item.id} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      item.onSelect();
                      closePalette();
                    }}
                    className="sl-focus flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors"
                    style={{
                      backgroundColor: isSelected ? 'var(--sl-accent-soft)' : 'transparent',
                      color: isSelected ? 'var(--sl-accent)' : 'var(--sl-text)',
                    }}
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className={`truncate text-sm font-medium ${locale === 'bn' ? 'sl-bangla' : ''}`}>
                        {item.label}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {item.hint && (
                        <span
                          className="sl-mono rounded-md border px-1.5 py-0.5 text-[11px]"
                          style={{
                            borderColor: 'var(--sl-border)',
                            color: 'var(--sl-text-muted)',
                          }}
                        >
                          {item.hint}
                        </span>
                      )}
                      <ArrowRight className="h-3.5 w-3.5 opacity-60" aria-hidden="true" />
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>

        <div
          className="sl-mono flex items-center justify-between border-t px-4 py-2 text-[11px]"
          style={{
            borderColor: 'var(--sl-border)',
            color: 'var(--sl-text-muted)',
          }}
        >
          <span className="inline-flex items-center gap-1">
            <Command className="h-3 w-3" aria-hidden="true" />
            <span>K to toggle · ↑↓ navigate · Enter select</span>
          </span>
          <span>ESC close</span>
        </div>
      </div>
    </div>
  );
}
