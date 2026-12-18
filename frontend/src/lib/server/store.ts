import fs from 'node:fs';
import path from 'node:path';
import {
  BrokerAccountSummary,
  BrokerId,
  CapitalRiskSettings,
  ChartDrawing,
  CombinedStrategySettings,
  ExecutionMode,
  ExtractedInstruction,
  IndicatorConfig,
  IndexSymbol,
  MarketRegion,
  OrderTicket,
  PositionRecord,
  StreamSessionConfig,
  StreamSessionState,
  StrategyMode,
  TradeJournalEntry,
  TranscriptEvent,
  WatchlistItemConfig,
} from '@liquidity-intelligence/shared-types';
import {
  DEFAULT_RISK_SETTINGS,
  extractStructuredInstruction,
  getDemoBrokers,
  getDemoJournalEntries,
  getDemoOrders,
  getDemoPositions,
  getDemoTranscriptEvents,
} from '@liquidity-intelligence/strategy-engine';
import { isTestFixtureMode } from './auth';
import {
  getServerSupabaseConfig,
  readDurableSnapshot,
  supabaseServerRest,
  writeDurableSnapshot,
} from './persistence';

export interface AuditLogItem {
  id: string;
  timestampUtc: string;
  category: string;
  message: string;
  actor: string;
}

export interface StreamExecutionLog {
  id: string;
  timestampUtc: string;
  instructionId: string;
  outcome: string;
  executed: boolean;
  reason: string;
  crossCheckSummary?: string;
}

export interface ServerState {
  activeExecutionBroker: BrokerId;
  activeMarketDataProvider: BrokerId;
  executionMode: ExecutionMode;
  strategyMode: StrategyMode;
  selectedIndex: IndexSymbol;
  selectedMarketRegion: MarketRegion;
  autoMarketSwitching: boolean;
  selectedGlobalInstrumentId: string;
  marketPriorityOrder: Exclude<MarketRegion, 'AUTO'>[];
  watchlist: WatchlistItemConfig[];
  drawings: ChartDrawing[];
  emergencyKillSwitch: boolean;
  riskSettings: CapitalRiskSettings;
  strategySettings: CombinedStrategySettings;
  indicators: IndicatorConfig;
  brokers: BrokerAccountSummary[];
  paperOrders: OrderTicket[];
  paperPositions: PositionRecord[];
  liveOrders: OrderTicket[];
  livePositions: PositionRecord[];
  journal: TradeJournalEntry[];
  streamState: StreamSessionState;
  streamConfig: StreamSessionConfig;
  transcriptEvents: TranscriptEvent[];
  extractedInstructions: ExtractedInstruction[];
  streamExecutions: StreamExecutionLog[];
  seenStreamInstructionKeys: Set<string>;
  seenIdempotencyKeys: Set<string>;
  seenWebhookIds: Set<string>;
  auditLogs: AuditLogItem[];
}

export const DEFAULT_GLOBAL_WATCHLIST: WatchlistItemConfig[] = [
  { instrumentId: 'CRYPTO:BTCUSD', group: 'CRYPTO', favorite: true, order: 1 },
  { instrumentId: 'CRYPTO:ETHUSD', group: 'CRYPTO', favorite: true, order: 2 },
  { instrumentId: 'CRYPTO:SOLUSD', group: 'CRYPTO', favorite: false, order: 3 },
  { instrumentId: 'INDIA:NIFTY50', group: 'INDIA', favorite: true, order: 4 },
  { instrumentId: 'INDIA:SENSEX', group: 'INDIA', favorite: false, order: 5 },
  { instrumentId: 'INDIA:RELIANCE', group: 'INDIA', favorite: false, order: 6 },
  { instrumentId: 'USA:SPX', group: 'USA', favorite: true, order: 7 },
  { instrumentId: 'USA:NDX', group: 'USA', favorite: true, order: 8 },
  { instrumentId: 'USA:AAPL', group: 'USA', favorite: false, order: 9 },
  { instrumentId: 'USA:NVDA', group: 'USA', favorite: false, order: 10 },
  { instrumentId: 'FX:EURUSD', group: 'FOREX', favorite: true, order: 11 },
  { instrumentId: 'FX:USDINR', group: 'FOREX', favorite: true, order: 12 },
  { instrumentId: 'CMD:XAUUSD', group: 'COMMODITIES', favorite: true, order: 13 },
  { instrumentId: 'MCX:GOLD', group: 'COMMODITIES', favorite: false, order: 14 },
  { instrumentId: 'GLOBAL:GIFTNIFTY', group: 'GLOBAL_INDICES', favorite: false, order: 15 },
];

function createProductionBrokers(): BrokerAccountSummary[] {
  return [
    {
      brokerId: 'groww',
      displayName: 'Groww Trading API',
      status: 'NOT_CONNECTED',
      apiAccessStatus: 'NOT_CONNECTED',
      accountIdentifierMasked: null,
      marketDataPermission: false,
      executionPermission: false,
      availableFundsInr: 0,
      availableMarginInr: 0,
      marginUsedInr: 0,
      sessionExpiryUtc: null,
      lastSyncUtc: null,
      isActiveExecutionBroker: false,
      isActiveDataProvider: false,
      isSimulated: false,
      staticIpRequired: true,
      staticIpConfigured: Boolean(process.env.GROWW_STATIC_IP),
      lastError: null,
      notes: 'NOT_CONNECTED — configure official Groww API key/token on the server.',
    },
    {
      brokerId: 'angel_one',
      displayName: 'Angel One SmartAPI',
      status: 'NOT_CONNECTED',
      apiAccessStatus: 'NOT_CONNECTED',
      accountIdentifierMasked: null,
      marketDataPermission: false,
      executionPermission: false,
      availableFundsInr: 0,
      availableMarginInr: 0,
      marginUsedInr: 0,
      sessionExpiryUtc: null,
      lastSyncUtc: null,
      isActiveExecutionBroker: false,
      isActiveDataProvider: true,
      isSimulated: false,
      staticIpRequired: true,
      staticIpConfigured: Boolean(process.env.ANGEL_ONE_STATIC_IP),
      lastError: null,
      notes: 'NOT_CONNECTED — configure SmartAPI key, client code, MPIN, TOTP, and static IP.',
    },
  ];
}

function createInitialState(forceFixture = false): ServerState {
  const useFixtures = forceFixture || isTestFixtureMode();
  const demoEvents = useFixtures ? getDemoTranscriptEvents('demo-session-1') : [];
  const demoInstructions = useFixtures
    ? demoEvents.map((evt) =>
        extractStructuredInstruction(evt, {
          defaultIndex: 'NIFTY 50',
          referenceTimeUtc: '2026-12-14T04:30:00.000Z',
          maxStaleSeconds: 3600,
        }),
      )
    : [];

  return {
    activeExecutionBroker: useFixtures ? 'mock' : 'angel_one',
    activeMarketDataProvider: useFixtures ? 'mock' : 'angel_one',
    executionMode: useFixtures ? 'PAPER_TRADING' : 'MONITOR_ONLY',
    strategyMode: useFixtures ? 'hybrid' : 'technical_combined',
    selectedIndex: 'NIFTY 50',
    selectedMarketRegion: 'AUTO',
    autoMarketSwitching: true,
    selectedGlobalInstrumentId: 'CRYPTO:BTCUSD',
    marketPriorityOrder: ['INDIA', 'USA', 'FOREX', 'COMMODITIES', 'CRYPTO'],
    watchlist: [...DEFAULT_GLOBAL_WATCHLIST],
    drawings: [],
    emergencyKillSwitch: false,
    riskSettings: { ...DEFAULT_RISK_SETTINGS },
    strategySettings: {
      primaryTimeframe: '5m',
      higherTimeframe: '1h',
      scalpingTimeframe: '3m',
      scalpingHtf: '30m',
      liquiditySwingLength: 5,
      ltfPivotLength: 3,
      htfLookback: 10,
      atrPeriod: 14,
      minDisplacementAtr: 0.5,
      stopBufferAtr: 0.15,
      cisdConfirmationRequired: true,
      breakerConfirmationRequired: true,
      higherTimeframeBiasEnabled: true,
      maxTradesPerDay: 3,
      targetRMultiples: [1.5, 2.5, 4.0],
      moveToBreakevenAfterTarget1: true,
    },
    indicators: {
      vwap: true,
      ema9: true,
      ema21: true,
      ema50: false,
      ema200: false,
      rsi: true,
      macd: false,
      atr: true,
      adx: false,
      volumeConfirmation: false,
      pdhPdl: true,
      orb: false,
      indiaVixFilter: true,
      oiFilter: true,
      ivFilter: false,
    },
    brokers: useFixtures ? getDemoBrokers('mock') : createProductionBrokers(),
    paperOrders: useFixtures ? getDemoOrders() : [],
    paperPositions: useFixtures ? getDemoPositions() : [],
    liveOrders: [], // Strictly isolated from paper orders
    livePositions: [], // Strictly isolated from paper positions
    journal: useFixtures ? getDemoJournalEntries() : [],
    streamState: 'IDLE',
    streamConfig: {
      youtubeUrl: '',
      providerType: useFixtures ? 'SIMULATED_STREAM_EVENTS' : 'MANUAL_TRANSCRIPT',
      indices: ['NIFTY 50'],
      brokerId: useFixtures ? 'mock' : 'angel_one',
      allocatedCapitalInr: 100000,
      strategyMode: 'hybrid',
      executionMode: useFixtures ? 'PAPER_TRADING' : 'MONITOR_ONLY',
      monitoringStartIst: '09:15',
      monitoringEndIst: '15:30',
    },
    transcriptEvents: demoEvents,
    extractedInstructions: demoInstructions,
    streamExecutions: [],
    seenStreamInstructionKeys: new Set(),
    seenIdempotencyKeys: useFixtures ? new Set(['idem-demo-101']) : new Set(),
    seenWebhookIds: new Set(),
    auditLogs: [
      {
        id: 'audit-init',
        timestampUtc: new Date().toISOString(),
        category: 'SYSTEM',
        message: useFixtures
          ? 'Initialized test fixture state (LIVE_TRADING_ENABLED=false).'
          : 'Initialized production terminal in live-data-only mode (no synthetic market data, LIVE_TRADING_ENABLED=false).',
        actor: 'system',
      },
    ],
  };
}

const globalForStore = globalThis as unknown as { __liServerState?: ServerState };

export function getServerState(): ServerState {
  if (!globalForStore.__liServerState) {
    const base = createInitialState();
    const shouldLoadDisk = process.env.NODE_ENV !== 'test' || Boolean(process.env.LI_LOCAL_STATE_FILE);
    const saved = shouldLoadDisk ? readDurableSnapshot() : null;
    if (saved) {
      if (typeof saved.activeExecutionBroker === 'string') {
        base.activeExecutionBroker = saved.activeExecutionBroker as BrokerId;
      }
      if (typeof saved.activeMarketDataProvider === 'string') {
        base.activeMarketDataProvider = saved.activeMarketDataProvider as BrokerId;
      }
      if (typeof saved.executionMode === 'string') {
        base.executionMode = saved.executionMode as ExecutionMode;
      }
      if (typeof saved.strategyMode === 'string') {
        base.strategyMode = saved.strategyMode as StrategyMode;
      }
      if (typeof saved.emergencyKillSwitch === 'boolean') {
        base.emergencyKillSwitch = saved.emergencyKillSwitch;
      }
      if (saved.riskSettings) base.riskSettings = saved.riskSettings as CapitalRiskSettings;
      if (typeof saved.selectedMarketRegion === 'string') {
        base.selectedMarketRegion = saved.selectedMarketRegion as MarketRegion;
      }
      if (typeof saved.autoMarketSwitching === 'boolean') {
        base.autoMarketSwitching = saved.autoMarketSwitching;
      }
      if (typeof saved.selectedGlobalInstrumentId === 'string') {
        base.selectedGlobalInstrumentId = saved.selectedGlobalInstrumentId;
      }
      if (Array.isArray(saved.watchlist)) base.watchlist = saved.watchlist as WatchlistItemConfig[];
      if (Array.isArray(saved.drawings)) base.drawings = saved.drawings as ChartDrawing[];
      if (Array.isArray(saved.paperOrders)) base.paperOrders = saved.paperOrders as OrderTicket[];
      if (Array.isArray(saved.paperPositions)) base.paperPositions = saved.paperPositions as PositionRecord[];
      if (Array.isArray(saved.liveOrders)) base.liveOrders = saved.liveOrders as OrderTicket[];
      if (Array.isArray(saved.livePositions)) base.livePositions = saved.livePositions as PositionRecord[];
      if (Array.isArray(saved.journal)) base.journal = saved.journal as TradeJournalEntry[];
      if (Array.isArray(saved.seenIdempotencyKeys)) {
        base.seenIdempotencyKeys = new Set(saved.seenIdempotencyKeys as string[]);
      }
      if (Array.isArray(saved.auditLogs)) base.auditLogs = saved.auditLogs as AuditLogItem[];
    }
    globalForStore.__liServerState = base;
  }
  return globalForStore.__liServerState;
}

export function persistServerState(): void {
  const state = getServerState();
  if (process.env.NODE_ENV !== 'test' || Boolean(process.env.LI_LOCAL_STATE_FILE)) {
    writeDurableSnapshot({
      activeExecutionBroker: state.activeExecutionBroker,
      activeMarketDataProvider: state.activeMarketDataProvider,
      executionMode: state.executionMode,
      strategyMode: state.strategyMode,
      emergencyKillSwitch: state.emergencyKillSwitch,
      riskSettings: state.riskSettings,
      selectedMarketRegion: state.selectedMarketRegion,
      autoMarketSwitching: state.autoMarketSwitching,
      selectedGlobalInstrumentId: state.selectedGlobalInstrumentId,
      watchlist: state.watchlist,
      drawings: state.drawings,
      paperOrders: state.paperOrders,
      paperPositions: state.paperPositions,
      liveOrders: state.liveOrders,
      livePositions: state.livePositions,
      journal: state.journal,
      seenIdempotencyKeys: Array.from(state.seenIdempotencyKeys),
      auditLogs: state.auditLogs,
    });
  }
}

export function resetDemoState(): ServerState {
  globalForStore.__liServerState = createInitialState(true);
  persistServerState();
  return globalForStore.__liServerState;
}

export function appendAuditLog(category: string, message: string, actor = 'single-user'): void {
  const state = getServerState();
  const entry: AuditLogItem = {
    id: `audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestampUtc: new Date().toISOString(),
    category,
    message,
    actor,
  };
  state.auditLogs.unshift(entry);
  if (state.auditLogs.length > 200) {
    state.auditLogs.length = 200;
  }
  persistServerState();

  if (getServerSupabaseConfig()) {
    void supabaseServerRest('audit_logs', {
      method: 'POST',
      body: {
        category: entry.category,
        message: entry.message,
        metadata: { actor: entry.actor },
      },
    });
  }
}

/**
 * Reconciles MockBroker available funds and margin used against open paper positions
 * and realized paper journal P&L so capital availability reflects actual paper trades.
 */
export function syncMockBrokerFunds(): void {
  const state = getServerState();
  const baseCapital = state.riskSettings.allocatedTradingCapitalInr;
  const marginUsed = Number(
    state.paperPositions
      .reduce((sum, p) => sum + p.averageEntryPrice * p.remainingQuantity, 0)
      .toFixed(2),
  );
  const realizedPaperPnl = Number(
    state.journal
      .filter((j) => j.executionMode === 'PAPER_TRADING')
      .reduce((sum, j) => sum + j.realizedPnlInr, 0)
      .toFixed(2),
  );
  const available = Number(Math.max(0, baseCapital + realizedPaperPnl - marginUsed).toFixed(2));
  state.brokers = state.brokers.map((b) =>
    b.brokerId === 'mock'
      ? {
          ...b,
          marginUsedInr: marginUsed,
          availableFundsInr: available,
          lastSyncUtc: new Date().toISOString(),
        }
      : b,
  );
}

export function checkPineSourceFiles(): {
  hasLiquidityHunterSource: boolean;
  hasHtfSweepCisdSource: boolean;
} {
  const candidates = [
    path.resolve(process.cwd(), 'strategies/pine'),
    path.resolve(process.cwd(), '../strategies/pine'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) {
      return {
        hasLiquidityHunterSource: fs.existsSync(path.join(dir, 'liquidity-hunter.pine')),
        hasHtfSweepCisdSource: fs.existsSync(path.join(dir, 'htf-sweep-cisd.pine')),
      };
    }
  }
  return {
    hasLiquidityHunterSource: false,
    hasHtfSweepCisdSource: false,
  };
}
