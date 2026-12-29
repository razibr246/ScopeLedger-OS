'use client';

import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TrendingDown } from 'lucide-react';
import { ProvenancePill } from './motion-primitives';

export function FeeSavingsChart({
  locale = 'en',
  theme = 'dark',
}: {
  locale?: 'en' | 'bn';
  theme?: 'dark' | 'light';
}) {
  const [annualVolumeUsd, setAnnualVolumeUsd] = useState(300000);
  const isBangla = locale === 'bn';

  const { data, savingsVsUpwork, savingsVsEscrow, erqRetained } = useMemo(() => {
    const upworkCost = Math.round(annualVolumeUsd * 0.069); // 5% platform + ~1.9% FX drag
    const escrowComCost = Math.round(annualVolumeUsd * 0.0565); // 2.6% escrow + 3.05% card
    // ScopeLedger: modeled 0.5% orchestration fee capped per milestone ($150 on $2.5k avg -> $1,500) + minimal direct ACH/SWIFT
    const milestones = Math.max(1, Math.round(annualVolumeUsd / 2500));
    const scopeLedgerCost = Math.min(milestones * 150, Math.round(annualVolumeUsd * 0.005)) + Math.round(annualVolumeUsd * 0.004);
    return {
      data: [
        { name: 'Upwork + FX', cost: upworkCost, rate: '6.90%', fill: theme === 'dark' ? '#fb7185' : '#be123c' },
        { name: 'Escrow.com', cost: escrowComCost, rate: '5.65%', fill: theme === 'dark' ? '#f7c97e' : '#b45309' },
        { name: 'ScopeLedger OS', cost: scopeLedgerCost, rate: '0.90%', fill: theme === 'dark' ? '#818cf8' : '#4338ca' },
      ],
      savingsVsUpwork: upworkCost - scopeLedgerCost,
      savingsVsEscrow: escrowComCost - scopeLedgerCost,
      erqRetained: Math.round(annualVolumeUsd * 0.5),
    };
  }, [annualVolumeUsd, theme]);

  const fmtUsd = (n: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 0,
    }).format(n);

  return (
    <div className="sl-card rounded-2xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <TrendingDown className="h-5 w-5" style={{ color: 'var(--sl-accent)' }} aria-hidden="true" />
            <h3
              className={`text-lg font-semibold ${isBangla ? 'sl-bangla' : ''}`}
              style={{ color: 'var(--sl-text)' }}
            >
              {isBangla
                ? 'বার্ষিক ক্রস-বর্ডার ফি সাশ্রয় মডেল'
                : 'Annual Cross-Border Fee Savings Model'}
            </h3>
            <ProvenancePill label={isBangla ? 'মডেল এস্টিমেট' : 'Modeled Estimate'} tone="info" />
          </div>
          <p className="mt-1 text-sm" style={{ color: 'var(--sl-text-muted)' }}>
            {isBangla
              ? 'বার্ষিক এক্সপোর্ট ভলিউম পরিবর্তন করে Upwork/Escrow.com বনাম ScopeLedger OS তুলনা করুন।'
              : 'Slide annual export volume to compare platform & FX fee drag against ScopeLedger dual-rail.'}
          </p>
        </div>

        <div className="w-full sm:w-64">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="annual-export-slider" className="font-medium" style={{ color: 'var(--sl-text-secondary)' }}>
              {isBangla ? 'বার্ষিক এক্সপোর্ট' : 'Annual Volume'}
            </label>
            <span className="sl-mono font-bold" style={{ color: 'var(--sl-accent)' }}>
              {fmtUsd(annualVolumeUsd)}
            </span>
          </div>
          <input
            id="annual-export-slider"
            type="range"
            min={50000}
            max={1000000}
            step={25000}
            value={annualVolumeUsd}
            onChange={(e) => setAnnualVolumeUsd(Number(e.target.value))}
            className="mt-2 w-full accent-indigo-500"
          />
        </div>
      </div>

      <div className="mt-6 h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 4 }}>
            <CartesianGrid
              strokeDasharray="3 3"
              horizontal={false}
              stroke={theme === 'dark' ? 'rgba(165,180,252,0.14)' : 'rgba(67,56,202,0.12)'}
            />
            <XAxis
              type="number"
              tickFormatter={(v) => `$${Math.round(v / 1000)}k`}
              tick={{ fill: theme === 'dark' ? '#aca3c9' : '#524973', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={118}
              tick={{ fill: theme === 'dark' ? '#f7f4ff' : '#14102a', fontSize: 13, fontWeight: 600 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              cursor={{ fill: theme === 'dark' ? 'rgba(129,140,248,0.10)' : 'rgba(67,56,202,0.06)' }}
              contentStyle={{
                backgroundColor: theme === 'dark' ? '#141126' : '#ffffff',
                border: `1px solid ${theme === 'dark' ? 'rgba(165,180,252,0.3)' : 'rgba(67,56,202,0.2)'}`,
                borderRadius: '12px',
                color: theme === 'dark' ? '#f7f4ff' : '#14102a',
              }}
              formatter={(value: unknown) => [fmtUsd(Number(value ?? 0)), 'Annual Fee Drag']}
            />
            <Bar dataKey="cost" radius={[0, 10, 10, 0]} barSize={28}>
              {data.map((entry) => (
                <Cell key={entry.name} fill={entry.fill} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-3 border-t pt-4 sm:grid-cols-3" style={{ borderColor: 'var(--sl-border)' }}>
        <div className="rounded-xl p-3" style={{ backgroundColor: 'var(--sl-bg-subtle)' }}>
          <div className="text-xs" style={{ color: 'var(--sl-text-muted)' }}>
            {isBangla ? 'Upwork থেকে সাশ্রয়' : 'Saved vs Upwork + FX'}
          </div>
          <div className="sl-mono mt-1 text-xl font-bold" style={{ color: 'var(--sl-pass-fg)' }}>
            {fmtUsd(savingsVsUpwork)}/yr
          </div>
        </div>
        <div className="rounded-xl p-3" style={{ backgroundColor: 'var(--sl-bg-subtle)' }}>
          <div className="text-xs" style={{ color: 'var(--sl-text-muted)' }}>
            {isBangla ? 'Escrow.com থেকে সাশ্রয়' : 'Saved vs Escrow.com'}
          </div>
          <div className="sl-mono mt-1 text-xl font-bold" style={{ color: 'var(--sl-pass-fg)' }}>
            {fmtUsd(savingsVsEscrow)}/yr
          </div>
        </div>
        <div className="rounded-xl p-3" style={{ backgroundColor: 'var(--sl-bg-subtle)' }}>
          <div className="text-xs" style={{ color: 'var(--sl-text-muted)' }}>
            {isBangla ? '৫০% ERQ USD রিটেনশন' : '50% ERQ USD Unlocked'}
          </div>
          <div className="sl-mono mt-1 text-xl font-bold" style={{ color: 'var(--sl-accent)' }}>
            {fmtUsd(erqRetained)}/yr
          </div>
        </div>
      </div>
    </div>
  );
}
