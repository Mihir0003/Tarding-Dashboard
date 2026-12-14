import type { Metadata } from 'next';
import './globals.css';
import { TerminalShell } from '@/components/TerminalShell';

export const metadata: Metadata = {
  title: 'Liquidity Intelligence V3 | Personal AI F&O Terminal',
  description:
    'Personal AI-powered multi-broker Indian F&O trading platform for NIFTY 50 and SENSEX.',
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
