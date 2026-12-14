import { MarketSessionPhase } from '@liquidity-intelligence/shared-types';

// Verified NSE/BSE regular equity derivatives weekday holidays (extendable via config)
const NSE_BSE_HOLIDAYS_2026 = new Set([
  '2026-01-26',
  '2026-03-03',
  '2026-03-26',
  '2026-03-31',
  '2026-04-03',
  '2026-04-14',
  '2026-05-01',
  '2026-05-28',
  '2026-06-26',
  '2026-09-14',
  '2026-10-02',
  '2026-10-20',
  '2026-11-10',
  '2026-11-24',
  '2026-12-25',
]);

export interface MarketSessionInfo {
  phase: MarketSessionPhase;
  istTimeFormatted: string;
  istDate: string;
  dayOfWeek: string;
  isTradingWindowOpen: boolean;
  isLateIntradayRestricted: boolean;
  note: string;
}

export function getIndianMarketSessionInfo(now = new Date()): MarketSessionInfo {
  const istMs = now.getTime() + 19800 * 1000;
  const ist = new Date(istMs);
  const istDate = ist.toISOString().slice(0, 10);
  const istTimeFormatted = `${ist.toISOString().slice(11, 19)} IST`;
  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayOfWeek = dayNames[ist.getUTCDay()];
  const minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();

  if (ist.getUTCDay() === 0 || ist.getUTCDay() === 6) {
    return {
      phase: 'CLOSED',
      istTimeFormatted,
      istDate,
      dayOfWeek,
      isTradingWindowOpen: false,
      isLateIntradayRestricted: false,
      note: 'Weekend: NSE & BSE F&O markets closed.',
    };
  }

  if (NSE_BSE_HOLIDAYS_2026.has(istDate)) {
    return {
      phase: 'HOLIDAY',
      istTimeFormatted,
      istDate,
      dayOfWeek,
      isTradingWindowOpen: false,
      isLateIntradayRestricted: false,
      note: 'Exchange Holiday: NSE & BSE closed.',
    };
  }

  if (minutes >= 9 * 60 && minutes < 9 * 60 + 15) {
    return {
      phase: 'PRE_MARKET',
      istTimeFormatted,
      istDate,
      dayOfWeek,
      isTradingWindowOpen: false,
      isLateIntradayRestricted: false,
      note: 'Pre-market session (09:00–09:15 IST).',
    };
  }

  if (minutes >= 9 * 60 + 15 && minutes < 15 * 60) {
    return {
      phase: 'OPEN',
      istTimeFormatted,
      istDate,
      dayOfWeek,
      isTradingWindowOpen: true,
      isLateIntradayRestricted: false,
      note: 'Normal continuous F&O market session (09:15–15:30 IST).',
    };
  }

  if (minutes >= 15 * 60 && minutes <= 15 * 60 + 30) {
    return {
      phase: 'LATE_SESSION_RESTRICTED',
      istTimeFormatted,
      istDate,
      dayOfWeek,
      isTradingWindowOpen: true,
      isLateIntradayRestricted: true,
      note: 'Late intraday window (15:00–15:30 IST): new entries restricted by risk policy.',
    };
  }

  return {
    phase: 'CLOSED',
    istTimeFormatted,
    istDate,
    dayOfWeek,
    isTradingWindowOpen: false,
    isLateIntradayRestricted: false,
    note: 'Post-market closed (15:30–09:00 IST).',
  };
}
