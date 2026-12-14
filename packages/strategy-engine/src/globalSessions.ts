import {
  MarketRegion,
  MarketSessionPhase,
  MarketSessionSchedule,
} from '@liquidity-intelligence/shared-types';

const INDIA_HOLIDAYS_2026: Record<string, string> = {
  '2026-01-26': 'Republic Day',
  '2026-03-03': 'Holi',
  '2026-03-26': 'Shri Ram Navami',
  '2026-03-31': 'Mahavir Jayanti',
  '2026-04-03': 'Good Friday',
  '2026-04-14': 'Dr. B.R. Ambedkar Jayanti',
  '2026-05-01': 'Maharashtra Day',
  '2026-05-28': 'Bakri Id',
  '2026-06-26': 'Muharram',
  '2026-09-14': 'Ganesh Chaturthi',
  '2026-10-02': 'Mahatma Gandhi Jayanti',
  '2026-10-20': 'Dussehra',
  '2026-11-10': 'Diwali Balipratipada',
  '2026-11-24': 'Guru Nanak Jayanti',
  '2026-12-25': 'Christmas',
};

const US_HOLIDAYS_2026: Record<string, string> = {
  '2026-01-01': "New Year's Day",
  '2026-01-19': 'Martin Luther King Jr. Day',
  '2026-02-16': "Washington's Birthday",
  '2026-04-03': 'Good Friday',
  '2026-05-25': 'Memorial Day',
  '2026-06-19': 'Juneteenth National Independence Day',
  '2026-07-03': 'Independence Day (Observed)',
  '2026-09-07': 'Labor Day',
  '2026-11-26': 'Thanksgiving Day',
  '2026-12-25': 'Christmas Day',
};

const US_EARLY_CLOSE_2026 = new Set(['2026-11-27', '2026-12-24']);

function getZonedParts(date: Date, timeZone: string) {
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  });
  const parts = Object.fromEntries(dtf.formatToParts(date).map((p) => [p.type, p.value]));
  const hour = Number(parts.hour === '24' ? '0' : parts.hour);
  const minute = Number(parts.minute);
  const dateStr = `${parts.year}-${parts.month}-${parts.day}`;
  const timeStr = `${String(hour).padStart(2, '0')}:${parts.minute}:${parts.second} ${parts.timeZoneName ?? ''}`.trim();
  const isWeekend = parts.weekday === 'Sat' || parts.weekday === 'Sun';
  return {
    dateStr,
    weekday: parts.weekday ?? 'Mon',
    isWeekend,
    minutes: hour * 60 + minute,
    timeStr,
    tzShort: parts.timeZoneName ?? '',
  };
}

function formatIst(date: Date): string {
  return getZonedParts(date, 'Asia/Kolkata').timeStr;
}

export function getMarketSessionSchedule(
  region: Exclude<MarketRegion, 'AUTO'>,
  now = new Date(),
): MarketSessionSchedule {
  const istTimeFormatted = formatIst(now);

  if (region === 'CRYPTO') {
    return {
      region: 'CRYPTO',
      exchange: 'COINBASE / BINANCE / KRAKEN',
      timezone: 'UTC',
      phase: 'OPEN',
      isOpen: true,
      isDstActive: false,
      isHoliday: false,
      holidayName: null,
      localTimeFormatted: `${now.toISOString().slice(11, 19)} UTC`,
      istTimeFormatted,
      nextChangeUtc: null,
      nextChangeLabel: '24/7 Continuous Spot & Exchange Feeds',
      note: 'Cryptocurrency spot markets trade 24/7 globally.',
    };
  }

  if (region === 'INDIA') {
    const z = getZonedParts(now, 'Asia/Kolkata');
    const holidayName = INDIA_HOLIDAYS_2026[z.dateStr] ?? null;
    if (z.isWeekend || holidayName) {
      return {
        region: 'INDIA',
        exchange: 'NSE / BSE',
        timezone: 'Asia/Kolkata',
        phase: holidayName ? 'HOLIDAY' : 'CLOSED',
        isOpen: false,
        isDstActive: false,
        isHoliday: Boolean(holidayName),
        holidayName,
        localTimeFormatted: z.timeStr,
        istTimeFormatted,
        nextChangeUtc: null,
        nextChangeLabel: 'Opens 09:15 IST next trading day',
        note: holidayName ? `NSE/BSE Holiday: ${holidayName}` : 'Weekend: Indian equity & F&O markets closed.',
      };
    }

    let phase: MarketSessionPhase = 'CLOSED';
    let isOpen = false;
    let nextLabel = 'Opens 09:15 IST';
    if (z.minutes >= 540 && z.minutes < 555) {
      phase = 'PRE_MARKET';
      nextLabel = 'Market opens at 09:15 IST';
    } else if (z.minutes >= 555 && z.minutes < 900) {
      phase = 'OPEN';
      isOpen = true;
      nextLabel = 'Regular session closes 15:30 IST';
    } else if (z.minutes >= 900 && z.minutes <= 930) {
      phase = 'LATE_SESSION_RESTRICTED';
      isOpen = true;
      nextLabel = 'Closes at 15:30 IST (Late intraday caution)';
    }

    return {
      region: 'INDIA',
      exchange: 'NSE / BSE',
      timezone: 'Asia/Kolkata',
      phase,
      isOpen,
      isDstActive: false,
      isHoliday: false,
      holidayName: null,
      localTimeFormatted: z.timeStr,
      istTimeFormatted,
      nextChangeUtc: null,
      nextChangeLabel: nextLabel,
      note: 'NSE & BSE equity/F&O normal session: 09:15–15:30 IST.',
    };
  }

  if (region === 'USA') {
    const z = getZonedParts(now, 'America/New_York');
    const holidayName = US_HOLIDAYS_2026[z.dateStr] ?? null;
    const isDstActive = z.tzShort.includes('EDT');
    const isEarlyClose = US_EARLY_CLOSE_2026.has(z.dateStr);
    const closeMinutes = isEarlyClose ? 13 * 60 : 16 * 60;

    if (z.isWeekend || holidayName) {
      return {
        region: 'USA',
        exchange: 'NYSE / NASDAQ',
        timezone: 'America/New_York',
        phase: holidayName ? 'HOLIDAY' : 'CLOSED',
        isOpen: false,
        isDstActive,
        isHoliday: Boolean(holidayName),
        holidayName,
        localTimeFormatted: z.timeStr,
        istTimeFormatted,
        nextChangeUtc: null,
        nextChangeLabel: `Opens 09:30 ${z.tzShort || 'ET'} next trading day`,
        note: holidayName ? `US Market Holiday: ${holidayName}` : 'Weekend: US cash equities closed.',
      };
    }

    let phase: MarketSessionPhase = 'CLOSED';
    let isOpen = false;
    let nextLabel = `Opens 09:30 ${z.tzShort || 'ET'}`;

    if (z.minutes >= 4 * 60 && z.minutes < 9 * 60 + 30) {
      phase = 'PRE_MARKET';
      nextLabel = `Regular US open 09:30 ${z.tzShort || 'ET'}`;
    } else if (z.minutes >= 9 * 60 + 30 && z.minutes < closeMinutes) {
      phase = 'OPEN';
      isOpen = true;
      nextLabel = isEarlyClose
        ? `Early close at 13:00 ${z.tzShort || 'ET'}`
        : `Closes at 16:00 ${z.tzShort || 'ET'}`;
    } else if (z.minutes >= closeMinutes && z.minutes < 20 * 60) {
      phase = 'AFTER_HOURS';
      nextLabel = `Extended session ends 20:00 ${z.tzShort || 'ET'}`;
    }

    return {
      region: 'USA',
      exchange: 'NYSE / NASDAQ',
      timezone: 'America/New_York',
      phase,
      isOpen,
      isDstActive,
      isHoliday: false,
      holidayName: null,
      localTimeFormatted: z.timeStr,
      istTimeFormatted,
      nextChangeUtc: null,
      nextChangeLabel: nextLabel,
      note: isDstActive
        ? 'US EDT (DST active): regular hours 09:30–16:00 EDT (19:00–01:30 IST).'
        : 'US EST (Standard): regular hours 09:30–16:00 EST (20:00–02:30 IST).',
    };
  }

  if (region === 'FOREX' || region === 'COMMODITIES') {
    const z = getZonedParts(now, 'America/New_York');
    const dow = now.getUTCDay();
    const utcHour = now.getUTCHours();
    const fxClosedWeekend =
      dow === 6 ||
      (dow === 0 && utcHour < 22) ||
      (dow === 5 && utcHour >= 22);

    return {
      region,
      exchange: region === 'FOREX' ? 'OTC FX (24/5)' : 'COMEX / NYMEX / MCX',
      timezone: 'America/New_York',
      phase: fxClosedWeekend ? 'CLOSED' : 'OPEN',
      isOpen: !fxClosedWeekend,
      isDstActive: z.tzShort.includes('EDT'),
      isHoliday: false,
      holidayName: null,
      localTimeFormatted: z.timeStr,
      istTimeFormatted,
      nextChangeUtc: null,
      nextChangeLabel: fxClosedWeekend
        ? 'Opens Sunday 22:00 UTC (Tokyo/Sydney rollover)'
        : 'Open continuously until Friday 22:00 UTC (ex-maintenance)',
      note:
        region === 'COMMODITIES'
          ? 'Spot commodities trade ~23h Sun–Fri; MCX INR futures trade 09:00–23:30 IST separately.'
          : 'Global FX markets operate 24 hours a day from Sunday 22:00 UTC to Friday 22:00 UTC.',
    };
  }

  // GLOBAL_INDICES (Europe + Asia composite)
  const lon = getZonedParts(now, 'Europe/London');
  const tok = getZonedParts(now, 'Asia/Tokyo');
  const euOpen = !lon.isWeekend && lon.minutes >= 8 * 60 && lon.minutes < 16 * 60 + 30;
  const jpOpen = !tok.isWeekend && tok.minutes >= 9 * 60 && tok.minutes < 15 * 60 + 30;
  const openAny = euOpen || jpOpen;

  return {
    region: 'GLOBAL_INDICES',
    exchange: 'LSE / XETRA / TSE / HKEX',
    timezone: 'Europe/London',
    phase: openAny ? 'OPEN' : 'CLOSED',
    isOpen: openAny,
    isDstActive: lon.tzShort.includes('BST'),
    isHoliday: false,
    holidayName: null,
    localTimeFormatted: lon.timeStr,
    istTimeFormatted,
    nextChangeUtc: null,
    nextChangeLabel: openAny
      ? euOpen
        ? 'European cash indices active'
        : 'Asian cash indices active'
      : 'Awaiting Tokyo 09:00 JST or London 08:00 GMT/BST open',
    note: 'Covers major European & Asian equity benchmarks.',
  };
}

export interface AutoMarketSelection {
  selectedRegion: Exclude<MarketRegion, 'AUTO'>;
  selectedInstrumentId: string;
  reason: string;
  schedules: Record<Exclude<MarketRegion, 'AUTO'>, MarketSessionSchedule>;
}

const DEFAULT_INSTRUMENT_BY_REGION: Record<Exclude<MarketRegion, 'AUTO'>, string> = {
  INDIA: 'INDIA:NIFTY50',
  USA: 'USA:SPX',
  FOREX: 'FX:EURUSD',
  COMMODITIES: 'CMD:XAUUSD',
  CRYPTO: 'CRYPTO:BTCUSD',
  GLOBAL_INDICES: 'GLOBAL:GIFTNIFTY',
};

export function selectAutoGlobalMarket(options: {
  now?: Date;
  priorityOrder?: Exclude<MarketRegion, 'AUTO'>[];
  providerAvailableByRegion?: Partial<Record<Exclude<MarketRegion, 'AUTO'>, boolean>>;
} = {}): AutoMarketSelection {
  const now = options.now ?? new Date();
  const priority = options.priorityOrder ?? ['INDIA', 'USA', 'FOREX', 'COMMODITIES', 'CRYPTO'];
  const availability = options.providerAvailableByRegion ?? { CRYPTO: true };

  const regions: Exclude<MarketRegion, 'AUTO'>[] = [
    'INDIA',
    'USA',
    'FOREX',
    'COMMODITIES',
    'CRYPTO',
    'GLOBAL_INDICES',
  ];
  const schedules = Object.fromEntries(
    regions.map((r) => [r, getMarketSessionSchedule(r, now)]),
  ) as Record<Exclude<MarketRegion, 'AUTO'>, MarketSessionSchedule>;

  for (const region of priority) {
    const sched = schedules[region];
    const providerOk = availability[region] ?? false;
    if (sched.isOpen && providerOk) {
      return {
        selectedRegion: region,
        selectedInstrumentId: DEFAULT_INSTRUMENT_BY_REGION[region],
        reason: `Auto-selected ${region} (${sched.exchange}) because its session is OPEN and an authorized live provider is ready. Only analysis display changes; execution broker & orders are never switched automatically.`,
        schedules,
      };
    }
  }

  // Fallback to open market even if API key needed, or CRYPTO 24/7
  const firstOpen = priority.find((r) => schedules[r].isOpen) ?? 'CRYPTO';
  return {
    selectedRegion: firstOpen,
    selectedInstrumentId: DEFAULT_INSTRUMENT_BY_REGION[firstOpen],
    reason: `Defaulted to ${firstOpen} (${schedules[firstOpen].phase}) per configured priority after checking open calendars & provider availability.`,
    schedules,
  };
}
