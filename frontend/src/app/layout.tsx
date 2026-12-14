import type { Metadata } from 'next';
import './globals.css';
import { TerminalShell } from '@/components/TerminalShell';

export const metadata: Metadata = {
  title: 'Liquidity Intelligence V4 | Global AI Trading Terminal',
  description:
    'Global AI-powered multi-market trading terminal covering Indian F&O, US equities, Forex, Commodities, and Crypto.',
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
