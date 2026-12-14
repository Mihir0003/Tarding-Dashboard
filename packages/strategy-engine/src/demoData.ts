import {
  BrokerAccountSummary,
  Candle,
  CapitalRiskSettings,
  DailyReport,
  GlobalMarketItem,
  IndexSymbol,
  MarketQuote,
  OptionChainRow,
  OptionChainSnapshot,
  OrderTicket,
  PositionRecord,
  Timeframe,
  TradeJournalEntry,
  TranscriptEvent,
} from '@liquidity-intelligence/shared-types';

const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '3m': 180,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '2h': 7200,
  '4h': 14400,
  '1d': 86400,
  '1w': 604800,
  '1M': 2592000,
};

export const DEFAULT_RISK_SETTINGS: CapitalRiskSettings = {
  totalAvailableCapitalInr: 250000,
  allocatedTradingCapitalInr: 100000,
  maxRiskPerTradeInr: 3000,
  maxDailyLossInr: 6000,
  maxTradesPerDay: 3,
  maxOpenPositions: 2,
  maxExposurePerIndexInr: 60000,
  allowNakedOptionSelling: false,
  lateIntradayCutoffIst: '15:00',
  eodSquareOffReviewIst: '15:20',
};

/**
 * Generates deterministic synthetic OHLC candles for Demo Mode.
 * Explicitly labelled as synthetic demo data.
 */
export function generateDemoCandles(
  index: IndexSymbol,
  timeframe: Timeframe,
  count = 140,
): Candle[] {
  const step = TIMEFRAME_SECONDS[timeframe];
  // Fixed deterministic anchor aligned to IST market hours so hydration & SSR match
  const baseEndSec = Math.floor(Date.UTC(2026, 11, 14, 9, 45, 0) / 1000);
  const startPrice = index === 'NIFTY 50' ? 24380 : 80420;
  const amp = index === 'NIFTY 50' ? 18 : 55;
  const candles: Candle[] = [];

  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const time = baseEndSec - (count - 1 - i) * step;
    const wave =
      Math.sin(i * 0.21) * amp * 0.65 +
      Math.cos(i * 0.08) * amp * 0.5 +
      (index === 'NIFTY 50' ? 1.4 : 4.2);
    const open = Number(price.toFixed(2));
    const close = Number((open + wave * 0.35).toFixed(2));
    const wickUp = Math.abs(Math.sin(i * 1.3 + 0.5)) * amp * 0.6 + 2;
    const wickDown = Math.abs(Math.cos(i * 1.1 + 0.2)) * amp * 0.55 + 2;
    const high = Number((Math.max(open, close) + wickUp).toFixed(2));
    const low = Number((Math.min(open, close) - wickDown).toFixed(2));
    // Index spot feeds typically lack real traded volume; keep null to test volume guard honestly
    candles.push({
      time,
      open,
      high,
      low,
      close,
      volume: null,
      isClosed: true,
    });
    price = close;
  }

  return candles;
}

export function getDemoQuote(index: IndexSymbol): MarketQuote {
  const candles = generateDemoCandles(index, '5m', 80);
  const last = candles[candles.length - 1];
  const first = candles[0];
  const change = Number((last.close - first.open).toFixed(2));
  const changePct = Number(((change / first.open) * 100).toFixed(2));
  return {
    symbol: index,
    exchange: index === 'SENSEX' ? 'BSE' : 'NSE',
    ltp: last.close,
    open: first.open,
    high: Math.max(...candles.slice(-20).map((c) => c.high)),
    low: Math.min(...candles.slice(-20).map((c) => c.low)),
    close: last.close,
    prevClose: first.open,
    change,
    changePct,
    volume: null,
    timestampUtc: new Date(last.time * 1000).toISOString(),
    sourceLabel: 'Demo Synthetic Feed',
    freshness: 'DEMO',
    isSimulated: true,
  };
}

export function getDemoOptionChain(index: IndexSymbol): OptionChainSnapshot {
  const quote = getDemoQuote(index);
  const step = index === 'SENSEX' ? 100 : 50;
  const lotSize = index === 'SENSEX' ? 20 : 75;
  const exchange = index === 'SENSEX' ? 'BFO' : 'NFO';
  const expiry = index === 'SENSEX' ? '2026-12-18' : '2026-12-17';
  const symbolPrefix = index === 'SENSEX' ? 'SENSEX26D18' : 'NIFTY26D17';
  const atmStrike = Math.round(quote.ltp / step) * step;
  const rows: OptionChainRow[] = [];

  for (let offset = -5; offset <= 5; offset++) {
    const strike = atmStrike + offset * step;
    const dist = offset * step;
    const ceIntrinsic = Math.max(0, quote.ltp - strike);
    const peIntrinsic = Math.max(0, strike - quote.ltp);
    const timeVal = Math.max(18, (index === 'SENSEX' ? 240 : 95) - Math.abs(offset) * (index === 'SENSEX' ? 28 : 11));
    const ceLtp = Number((ceIntrinsic + timeVal).toFixed(2));
    const peLtp = Number((peIntrinsic + timeVal * 0.96).toFixed(2));
    const ceSpread = Number(Math.max(0.4, ceLtp * 0.008).toFixed(2));
    const peSpread = Number(Math.max(0.4, peLtp * 0.008).toFixed(2));

    rows.push({
      strike,
      expiry,
      callMoneyness: dist < 0 ? 'ITM' : dist === 0 ? 'ATM' : 'OTM',
      putMoneyness: dist > 0 ? 'ITM' : dist === 0 ? 'ATM' : 'OTM',
      ce: {
        tradingSymbol: `${symbolPrefix}${strike}CE`,
        instrumentToken: `DEMO-${exchange}-${strike}CE`,
        exchange,
        optionType: 'CE',
        strike,
        expiry,
        lotSize,
        ltp: ceLtp,
        bid: Number((ceLtp - ceSpread / 2).toFixed(2)),
        ask: Number((ceLtp + ceSpread / 2).toFixed(2)),
        spread: ceSpread,
        volume: Math.round(180000 / (1 + Math.abs(offset) * 0.45)),
        oi: Math.round(4200000 / (1 + Math.abs(offset) * 0.3)),
        oiChange: Math.round((offset >= 0 ? 1 : -1) * 145000 / (1 + Math.abs(offset) * 0.3)),
        iv: Number((13.4 + Math.abs(offset) * 0.45).toFixed(2)),
        greeks: {
          delta: Number((0.5 - offset * 0.075).toFixed(3)),
          gamma: Number((0.0018 / (1 + Math.abs(offset) * 0.3)).toFixed(4)),
          theta: Number((-11.4 / (1 + Math.abs(offset) * 0.25)).toFixed(2)),
          vega: Number((9.8 / (1 + Math.abs(offset) * 0.2)).toFixed(2)),
        },
        liquidityScore: Math.max(40, 96 - Math.abs(offset) * 8),
        verified: true,
        isSimulated: true,
      },
      pe: {
        tradingSymbol: `${symbolPrefix}${strike}PE`,
        instrumentToken: `DEMO-${exchange}-${strike}PE`,
        exchange,
        optionType: 'PE',
        strike,
        expiry,
        lotSize,
        ltp: peLtp,
        bid: Number((peLtp - peSpread / 2).toFixed(2)),
        ask: Number((peLtp + peSpread / 2).toFixed(2)),
        spread: peSpread,
        volume: Math.round(165000 / (1 + Math.abs(offset) * 0.45)),
        oi: Math.round(3950000 / (1 + Math.abs(offset) * 0.3)),
        oiChange: Math.round((offset <= 0 ? 1 : -1) * 132000 / (1 + Math.abs(offset) * 0.3)),
        iv: Number((13.8 + Math.abs(offset) * 0.48).toFixed(2)),
        greeks: {
          delta: Number((-0.5 - offset * 0.075).toFixed(3)),
          gamma: Number((0.0018 / (1 + Math.abs(offset) * 0.3)).toFixed(4)),
          theta: Number((-11.1 / (1 + Math.abs(offset) * 0.25)).toFixed(2)),
          vega: Number((9.6 / (1 + Math.abs(offset) * 0.2)).toFixed(2)),
        },
        liquidityScore: Math.max(40, 95 - Math.abs(offset) * 8),
        verified: true,
        isSimulated: true,
      },
    });
  }

  return {
    index,
    spotPrice: quote.ltp,
    atmStrike,
    expiry,
    availableExpiries: [expiry, '2026-12-24', '2026-12-31'],
    pcrOi: 1.08,
    pcrVolume: 1.02,
    maxPainStrike: atmStrike,
    freshness: 'DEMO',
    sourceLabel: 'Demo Synthetic Option Chain (Simulated)',
    timestampUtc: quote.timestampUtc,
    isSimulated: true,
    rows,
  };
}

export function getDemoBrokers(activeBroker: 'mock' | 'groww' | 'angel_one' = 'mock'): BrokerAccountSummary[] {
  const now = new Date().toISOString();
  return [
    {
      brokerId: 'mock',
      displayName: 'MockBroker (Paper & Demo Engine)',
      status: 'CONNECTED',
      apiAccessStatus: 'Active (Local Simulated Adapter)',
      marketDataPermission: true,
      executionPermission: true,
      availableFundsInr: 100000,
      marginUsedInr: 7240,
      sessionExpiryUtc: null,
      lastSyncUtc: now,
      isActiveExecutionBroker: activeBroker === 'mock',
      isActiveDataProvider: true,
      isSimulated: true,
      staticIpRequired: false,
      staticIpConfigured: true,
      notes: 'Simulated paper trading account. Isolated from real broker ledgers.',
    },
    {
      brokerId: 'groww',
      displayName: 'Groww Trading API',
      status: 'REQUIRES_AUTH',
      apiAccessStatus: 'Official API Key / Token Not Configured',
      marketDataPermission: false,
      executionPermission: false,
      availableFundsInr: 0,
      marginUsedInr: 0,
      sessionExpiryUtc: null,
      lastSyncUtc: null,
      isActiveExecutionBroker: activeBroker === 'groww',
      isActiveDataProvider: false,
      isSimulated: false,
      staticIpRequired: false,
      staticIpConfigured: false,
      notes: 'Requires official Groww Trading API credentials (and Groww API access plan if applicable). Never collects user password.',
    },
    {
      brokerId: 'angel_one',
      displayName: 'Angel One SmartAPI',
      status: 'REQUIRES_AUTH',
      apiAccessStatus: 'SmartAPI Credentials & Static IP Required',
      marketDataPermission: false,
      executionPermission: false,
      availableFundsInr: 0,
      marginUsedInr: 0,
      sessionExpiryUtc: null,
      lastSyncUtc: null,
      isActiveExecutionBroker: activeBroker === 'angel_one',
      isActiveDataProvider: false,
      isSimulated: false,
      staticIpRequired: true,
      staticIpConfigured: false,
      notes: 'Requires official SmartAPI Key, Client Code, MPIN, TOTP, and whitelisted static IP per exchange/broker rules.',
    },
  ];
}

export function getDemoGlobalIntelligence(): GlobalMarketItem[] {
  const now = '2026-12-14T09:45:00.000Z';
  return [
    {
      id: 'banknifty',
      name: 'BANK NIFTY',
      category: 'INDIA_INDEX',
      value: '52,480.40',
      change: '+0.42%',
      sentiment: 'BULLISH',
      freshness: 'DEMO',
      sourceLabel: 'Demo Market Feed',
      timestampUtc: now,
      isSimulated: true,
      contextNote: 'Simulated banking index reference.',
    },
    {
      id: 'giftnifty',
      name: 'GIFT NIFTY',
      category: 'INDIA_INDEX',
      value: '24,495.00',
      change: '+0.18%',
      sentiment: 'BULLISH',
      freshness: 'DEMO',
      sourceLabel: 'Demo Market Feed',
      timestampUtc: now,
      isSimulated: true,
      contextNote: 'Simulated pre-session derivative indication.',
    },
    {
      id: 'indiavix',
      name: 'INDIA VIX',
      category: 'INDIA_INDEX',
      value: '13.65',
      change: '-2.10%',
      sentiment: 'NEUTRAL',
      freshness: 'DEMO',
      sourceLabel: 'Demo Volatility Feed',
      timestampUtc: now,
      isSimulated: true,
      contextNote: 'Moderate volatility regime; standard option premium decay.',
    },
    {
      id: 'fii-dii',
      name: 'FII / DII Cash Flow',
      category: 'FLOW_DATA',
      value: 'FII -₹410 Cr | DII +₹1,180 Cr',
      change: 'Net +₹770 Cr',
      sentiment: 'NEUTRAL',
      freshness: 'DEMO',
      sourceLabel: 'Demo Institutional Flow',
      timestampUtc: now,
      isSimulated: true,
      contextNote: 'Context only; not an automatic trading signal.',
    },
    {
      id: 'us-spx',
      name: 'S&P 500 / Nasdaq / Dow',
      category: 'GLOBAL_EQUITY',
      value: 'SPX 6,052 | NDX 21,410 | DJI 43,920',
      change: '+0.31%',
      sentiment: 'BULLISH',
      freshness: 'DEMO',
      sourceLabel: 'Demo Global Feed',
      timestampUtc: now,
      isSimulated: true,
      contextNote: 'Overnight US equity context.',
    },
    {
      id: 'crude-usdinr',
      name: 'Brent Crude & USD/INR',
      category: 'COMMODITY_FX',
      value: '$73.40/bbl | ₹84.82',
      change: '+0.15%',
      sentiment: 'NEUTRAL',
      freshness: 'DEMO',
      sourceLabel: 'Demo Macro Feed',
      timestampUtc: now,
      isSimulated: true,
      contextNote: 'Stable commodity and FX backdrop.',
    },
    {
      id: 'macro-rbi-fed',
      name: 'RBI / US Fed Calendar',
      category: 'MACRO_EVENT',
      value: 'No Tier-1 Rate Decision Today',
      change: 'Scheduled Watch',
      sentiment: 'NEUTRAL',
      freshness: 'DEMO',
      sourceLabel: 'Demo Economic Calendar',
      timestampUtc: now,
      isSimulated: true,
      contextNote: 'Treat scheduled policy windows as volatility risk events.',
    },
  ];
}

export function getDemoTranscriptEvents(sessionId = 'demo-session-1'): TranscriptEvent[] {
  return [
    {
      eventId: 'evt-1',
      sessionId,
      timestampUtc: '2026-12-14T04:05:00.000Z',
      timestampIst: '09:35:00 IST',
      language: 'hinglish',
      text: 'Nifty bullish lag raha hai, opening range ke upar sustain kar raha hai.',
      sourceProvider: 'SIMULATED_STREAM_EVENTS',
      confidence: 0.94,
      isSimulated: true,
    },
    {
      eventId: 'evt-2',
      sessionId,
      timestampUtc: '2026-12-14T04:12:00.000Z',
      timestampIst: '09:42:00 IST',
      language: 'hinglish',
      text: 'Abhi entry mat lena, pullback ka wait karo.',
      sourceProvider: 'SIMULATED_STREAM_EVENTS',
      confidence: 0.96,
      isSimulated: true,
    },
    {
      eventId: 'evt-3',
      sessionId,
      timestampUtc: '2026-12-14T04:18:00.000Z',
      timestampIst: '09:48:00 IST',
      language: 'hinglish',
      text: 'Nifty 24450 CE ko 96 ke upar buy karna, SL 76, Target 125.',
      sourceProvider: 'SIMULATED_STREAM_EVENTS',
      confidence: 0.95,
      isSimulated: true,
    },
    {
      eventId: 'evt-4',
      sessionId,
      timestampUtc: '2026-12-14T04:29:00.000Z',
      timestampIst: '09:59:00 IST',
      language: 'hinglish',
      text: 'Half quantity book karo aur SL cost to cost karo.',
      sourceProvider: 'SIMULATED_STREAM_EVENTS',
      confidence: 0.93,
      isSimulated: true,
    },
  ];
}

export function getDemoPositions(): PositionRecord[] {
  return [
    {
      positionId: 'pos-demo-1',
      brokerId: 'mock',
      executionMode: 'PAPER_TRADING',
      strategySource: 'hybrid',
      index: 'NIFTY 50',
      exchange: 'NFO',
      tradingSymbol: 'NIFTY26D1724450CE',
      instrumentToken: 'DEMO-NFO-24450CE',
      strike: 24450,
      expiry: '2026-12-17',
      optionType: 'CE',
      lotSize: 75,
      filledQuantity: 75,
      remainingQuantity: 75,
      averageEntryPrice: 96.5,
      currentMarketPrice: 108.2,
      unrealizedPnlInr: 877.5,
      realizedPnlInr: 0,
      stopLoss: 76,
      stopLossStatus: 'SOFTWARE_MONITORED',
      target1: 125,
      target2: 145,
      targetStatus: 'PENDING',
      openedAtUtc: '2026-12-14T04:18:10.000Z',
      isSimulated: true,
    },
  ];
}

export function getDemoOrders(): OrderTicket[] {
  return [
    {
      orderId: 'ord-demo-101',
      brokerOrderId: 'MOCK-ORD-101',
      idempotencyKey: 'idem-demo-101',
      brokerId: 'mock',
      executionMode: 'PAPER_TRADING',
      strategySource: 'hybrid',
      side: 'BUY',
      index: 'NIFTY 50',
      exchange: 'NFO',
      tradingSymbol: 'NIFTY26D1724450CE',
      instrumentToken: 'DEMO-NFO-24450CE',
      strike: 24450,
      expiry: '2026-12-17',
      optionType: 'CE',
      lots: 1,
      lotSize: 75,
      quantity: 75,
      filledQuantity: 75,
      averageFillPrice: 96.5,
      orderType: 'LIMIT',
      limitPrice: 97.0,
      triggerPrice: null,
      stopLoss: 76.0,
      target1: 125.0,
      target2: 145.0,
      status: 'FILLED',
      approvalHash: 'demo-hash-101',
      confirmationExpiresAtUtc: '2026-12-14T04:20:00.000Z',
      createdAtUtc: '2026-12-14T04:18:05.000Z',
      updatedAtUtc: '2026-12-14T04:18:10.000Z',
      checks: {
        userAuthenticated: true,
        brokerConnected: true,
        quoteFresh: true,
        instrumentVerified: true,
        riskApproved: true,
        dailyLossOk: true,
        duplicateChecked: true,
        explicitApproved: true,
        liveKillSwitchAllows: false,
      },
      estimatedChargesInr: 58.4,
      rejectionReason: null,
      isSimulated: true,
    },
  ];
}

export function getDemoJournalEntries(): TradeJournalEntry[] {
  return [
    {
      journalId: 'jrnl-demo-1',
      tradeDateIst: '2026-12-14',
      brokerId: 'mock',
      executionMode: 'PAPER_TRADING',
      strategySource: 'hybrid',
      index: 'NIFTY 50',
      contract: 'NIFTY26D1724400CE',
      entryTimeUtc: '2026-12-14T03:55:00.000Z',
      exitTimeUtc: '2026-12-14T04:10:00.000Z',
      quantity: 75,
      entryPremium: 112.0,
      exitPremium: 131.5,
      stopLoss: 94.0,
      targets: [130, 148],
      realizedPnlInr: 1401.2,
      chargesInr: 61.3,
      signalEvidence: ['HTF EMA alignment UP', 'Option liquidity score 95/100'],
      transcriptExcerpt: 'Simulated demo session entry validation',
      exitReason: 'TARGET_1',
      executionStatus: 'FILLED',
      notes: 'Simulated paper trade in Demo Mode.',
      isSimulated: true,
    },
  ];
}

export function getDemoDailyReport(): DailyReport {
  return {
    reportDateIst: '2026-12-14',
    generatedAtUtc: '2026-12-14T10:05:00.000Z',
    isSimulated: true,
    totalTrades: 1,
    winningTrades: 1,
    losingTrades: 0,
    grossPnlInr: 1462.5,
    totalChargesInr: 61.3,
    netPnlInr: 1401.2,
    breakdownByStrategy: [
      {
        strategySource: 'hybrid',
        executionMode: 'PAPER_TRADING',
        trades: 1,
        netPnlInr: 1401.2,
      },
    ],
    observations: [
      'All values above are simulated Demo Mode paper-trading outputs.',
      'Original Pine Script strategies are pending user-supplied .pine source files.',
    ],
  };
}
