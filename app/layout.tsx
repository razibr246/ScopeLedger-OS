import type { Metadata } from 'next';
import {
  DM_Serif_Display,
  Instrument_Serif,
  Inter,
  JetBrains_Mono,
  Noto_Sans_Bengali,
  Raleway,
  Schibsted_Grotesk,
} from 'next/font/google';
import './globals.css';
import { Suspense } from 'react';
import { Toaster } from 'sonner';
import { ChunkErrorHandler } from '@/components/chunk-error-handler';
import { AuthProviderWrapper } from '@/components/auth-provider-wrapper';
import { SWRProvider } from '@/lib/swr-config';
import { ResourceHints } from '@/components/resource-hints';
import { LoadingProvider } from '@/components/loading-overlay';
import { AppWithClockProvider } from '@/components/app-with-clock-provider';

const raleway = Raleway({
  variable: '--font-raleway',
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
});

const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const notoSansBengali = Noto_Sans_Bengali({
  variable: '--font-noto-sans-bengali',
  subsets: ['bengali'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  variable: '--font-jetbrains-mono',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

const dmSerifDisplay = DM_Serif_Display({
  variable: '--font-dm-serif-display',
  subsets: ['latin'],
  weight: ['400'],
  display: 'swap',
});

const instrumentSerif = Instrument_Serif({
  variable: '--font-instrument-serif',
  subsets: ['latin'],
  weight: ['400'],
  style: ['normal', 'italic'],
  display: 'swap',
});

const schibstedGrotesk = Schibsted_Grotesk({
  variable: '--font-schibsted-grotesk',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: {
    default: 'ScopeLedger OS — AI-Native Agency PSA & Dual-Rail Escrow',
    template: '%s | ScopeLedger OS',
  },
  description:
    'AI-native Professional Services Automation (PSA), SOW-RAG scope-creep guard, deterministic deliverable verification, and non-custodial dual-rail milestone escrow.',
  openGraph: {
    title: 'ScopeLedger OS — AI-Native Agency PSA & Dual-Rail Escrow',
    description:
      'Protect project margins with SOW-RAG scope guards, fail-closed MUST-criteria gates, and non-custodial dual-rail milestone escrow.',
    type: 'website',
    siteName: 'ScopeLedger OS',
  },
  twitter: {
    card: 'summary',
    title: 'ScopeLedger OS — AI-Native Agency PSA',
    description:
      'AI-native PSA, SOW-RAG scope guard, and non-custodial dual-rail milestone escrow.',
  },
  icons: {
    icon: '/tab-logo.gif',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body
        className={`${raleway.variable} ${inter.variable} ${schibstedGrotesk.variable} ${dmSerifDisplay.variable} ${instrumentSerif.variable} ${notoSansBengali.variable} ${jetbrainsMono.variable} font-sans antialiased`}
        suppressHydrationWarning
      >
        <ResourceHints />
        <AuthProviderWrapper>
          <SWRProvider>
            <Suspense fallback={null}>
              <LoadingProvider>
                <ChunkErrorHandler />
                <AppWithClockProvider>{children}</AppWithClockProvider>
                <Toaster
                  theme="dark"
                  toastOptions={{
                    style: {
                      background: '#161D2B',
                      border: '1px solid rgba(255,255,255,0.08)',
                      color: '#F0F4F8',
                    },
                  }}
                />
              </LoadingProvider>
            </Suspense>
          </SWRProvider>
        </AuthProviderWrapper>
      </body>
    </html>
  );
}
