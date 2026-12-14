import type { Metadata, Viewport } from 'next';
import './globals.css';
import { TerminalShell } from '@/components/TerminalShell';

export const viewport: Viewport = {
  themeColor: '#070b12',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Liquidity Intelligence | Global AI Trading Terminal',
  description:
    'Real-Time Global AI Trading Terminal covering Crypto, Indian F&O, US Equities, Forex, and Commodities.',
  applicationName: 'Liquidity Intelligence',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'Liquidity',
  },
  icons: {
    icon: [
      { url: '/icons/icon.svg', type: 'image/svg+xml' },
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased selection:bg-cyan-500/30 selection:text-cyan-200">
        <TerminalShell>{children}</TerminalShell>
      </body>
    </html>
  );
}
