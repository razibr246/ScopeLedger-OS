import type { Metadata } from 'next';
import { ScopeLedgerCommandCenter } from '@/components/scopeledger/command-center';

export const metadata: Metadata = {
  title: 'ScopeLedger OS — Command Center',
  description:
    'AI-native milestone verification, dual-rail escrow inspector, SOW-RAG scope guard, and Bangladesh Bank FEPD-1 ERQ proof packs.',
};

export default function ScopeLedgerPage() {
  return <ScopeLedgerCommandCenter />;
}
