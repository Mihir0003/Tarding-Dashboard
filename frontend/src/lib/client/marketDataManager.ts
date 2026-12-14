import { Candle, Timeframe } from '@liquidity-intelligence/shared-types';

export type ProviderMode = 'STRICT_EXCHANGE' | 'AUTO_FALLBACK';

export type FeedStreamState =
  | 'LIVE_STREAMING'
  | 'REALTIME_SNAPSHOT'
  | 'CONNECTING'
  | 'RECONNECTING'
  | 'DELAYED_DATA'
  | 'STALE_DATA'
  | 'MARKET_CLOSED'
  | 'RATE_LIMITED'
  | 'AUTHENTICATION_REQUIRED'
  | 'DATA_UNAVAILABLE';

export interface NormalizedMarketTick {
  instrumentId: string;
  symbol: string;
  exchange: string;
  provider: string;
  price: number;
  open: number | null;
  high: number | null;
  low: number | null;
  volume24h: number | null;
  lastSize: number | null;
  sequence: number | null;
  eventTimestampUtc: string;
  eventEpochMs: number;
  browserReceiptMs: number;
  processingLatencyMs: number;
  isDelayed: boolean;
}

function perfNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function formatLatencyMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'N/A';
  if (ms < 0.05) return '< 0.1 ms';
  if (ms < 10) return `${ms.toFixed(2)} ms`;
  return `${Math.round(ms)} ms`;
}

export function computeChangeMetrics(
  currentPrice: number,
  referencePrice: number | null | undefined,
  precision = 2,
): { absoluteChange: number; percentChange: number } | null {
  if (
    referencePrice === null ||
    referencePrice === undefined ||
    !Number.isFinite(referencePrice) ||
    referencePrice <= 0 ||
    !Number.isFinite(currentPrice)
  ) {
    return null;
  }
  const absoluteChange = Number((currentPrice - referencePrice).toFixed(Math.max(2, precision)));
  const percentChange = Number((((currentPrice - referencePrice) / referencePrice) * 100).toFixed(2));
  return { absoluteChange, percentChange };
}

export const TF_SECONDS: Record<Timeframe, number> = {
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

const COINBASE_TO_ID: Record<string, { id: string; symbol: string }> = {
  'BTC-USD': { id: 'CRYPTO:BTCUSD', symbol: 'BTCUSD' },
  'ETH-USD': { id: 'CRYPTO:ETHUSD', symbol: 'ETHUSD' },
  'SOL-USD': { id: 'CRYPTO:SOLUSD', symbol: 'SOLUSD' },
  'XRP-USD': { id: 'CRYPTO:XRPUSD', symbol: 'XRPUSD' },
};

const KRAKEN_TO_ID: Record<string, { id: string; symbol: string }> = {
  'BTC/USD': { id: 'CRYPTO:BTCUSD', symbol: 'BTCUSD' },
  'XBT/USD': { id: 'CRYPTO:BTCUSD', symbol: 'BTCUSD' },
  'ETH/USD': { id: 'CRYPTO:ETHUSD', symbol: 'ETHUSD' },
  'SOL/USD': { id: 'CRYPTO:SOLUSD', symbol: 'SOLUSD' },
  'XRP/USD': { id: 'CRYPTO:XRPUSD', symbol: 'XRPUSD' },
  'BTC/USDT': { id: 'CRYPTO:BTCUSDT', symbol: 'BTCUSDT' },
  'ETH/USDT': { id: 'CRYPTO:ETHUSDT', symbol: 'ETHUSDT' },
};

const BINANCE_TO_ID: Record<string, { id: string; symbol: string }> = {
  BTCUSDT: { id: 'CRYPTO:BTCUSDT', symbol: 'BTCUSDT' },
  ETHUSDT: { id: 'CRYPTO:ETHUSDT', symbol: 'ETHUSDT' },
  SOLUSDT: { id: 'CRYPTO:SOLUSDT', symbol: 'SOLUSDT' },
  BNBUSDT: { id: 'CRYPTO:BNBUSDT', symbol: 'BNBUSDT' },
};

const WS_SUPPORTED_IDS = new Set<string>([
  ...Object.values(COINBASE_TO_ID).map((v) => v.id),
  ...Object.values(KRAKEN_TO_ID).map((v) => v.id),
  ...Object.values(BINANCE_TO_ID).map((v) => v.id),
]);

export function parseCoinbaseTickerMessage(
  msg: Record<string, unknown>,
  nowMs = Date.now(),
): NormalizedMarketTick | null {
  if (msg.type !== 'ticker' || typeof msg.product_id !== 'string') return null;
  const mapping = COINBASE_TO_ID[msg.product_id];
  if (!mapping) return null;

  const price = Number(msg.price);
  if (!Number.isFinite(price) || price <= 0) return null;

  const timeStr = typeof msg.time === 'string' ? msg.time : new Date(nowMs).toISOString();
  const parsedMs = Date.parse(timeStr);
  const eventEpochMs = Number.isFinite(parsedMs) ? parsedMs : nowMs;
  const lastSizeRaw = msg.last_size !== undefined ? Number(msg.last_size) : null;

  return {
    instrumentId: mapping.id,
    symbol: mapping.symbol,
    exchange: 'COINBASE',
    provider: 'Coinbase Exchange WebSocket',
    price,
    open: msg.open_24h !== undefined ? Number(msg.open_24h) || null : null,
    high: msg.high_24h !== undefined ? Number(msg.high_24h) || null : null,
    low: msg.low_24h !== undefined ? Number(msg.low_24h) || null : null,
    volume24h: msg.volume_24h !== undefined ? Number(msg.volume_24h) || null : null,
    lastSize: lastSizeRaw !== null && Number.isFinite(lastSizeRaw) ? lastSizeRaw : null,
    sequence: typeof msg.sequence === 'number' ? msg.sequence : null,
    eventTimestampUtc: timeStr,
    eventEpochMs,
    browserReceiptMs: nowMs,
    processingLatencyMs: Math.max(0, Date.now() - nowMs),
    isDelayed: false,
  };
}

export function parseKrakenTickerMessage(
  msg: Record<string, unknown>,
  nowMs = Date.now(),
): NormalizedMarketTick | null {
  if (msg.channel !== 'ticker' || !Array.isArray(msg.data) || msg.data.length === 0) {
    return null;
  }
  const item = msg.data[0] as Record<string, unknown>;
  const sym = typeof item.symbol === 'string' ? item.symbol : '';
  const mapping = KRAKEN_TO_ID[sym];
  if (!mapping) return null;

  const price = Number(item.last);
  if (!Number.isFinite(price) || price <= 0) return null;

  return {
    instrumentId: mapping.id,
    symbol: mapping.symbol,
    exchange: 'KRAKEN',
    provider: 'Kraken WebSocket v2',
    price,
    open: item.open !== undefined ? Number(item.open) || null : null,
    high: item.high !== undefined ? Number(item.high) || null : null,
    low: item.low !== undefined ? Number(item.low) || null : null,
    volume24h: item.volume !== undefined ? Number(item.volume) || null : null,
    lastSize: item.last_qty !== undefined ? Number(item.last_qty) || null : null,
    sequence: null,
    eventTimestampUtc: new Date(nowMs).toISOString(),
    eventEpochMs: nowMs,
    browserReceiptMs: nowMs,
    processingLatencyMs: 0,
    isDelayed: false,
  };
}

export function parseBinanceTickerMessage(
  msg: Record<string, unknown>,
  nowMs = Date.now(),
): NormalizedMarketTick | null {
  const payload = (msg.data && typeof msg.data === 'object' ? msg.data : msg) as Record<
    string,
    unknown
  >;
  if (payload.e !== '24hrTicker' || typeof payload.s !== 'string') return null;
  const mapping = BINANCE_TO_ID[payload.s];
  if (!mapping) return null;

  const price = Number(payload.c);
  if (!Number.isFinite(price) || price <= 0) return null;
  const eventEpochMs = typeof payload.E === 'number' ? payload.E : nowMs;

  return {
    instrumentId: mapping.id,
    symbol: mapping.symbol,
    exchange: 'BINANCE',
    provider: 'Binance Spot WebSocket',
    price,
    open: payload.o !== undefined ? Number(payload.o) || null : null,
    high: payload.h !== undefined ? Number(payload.h) || null : null,
    low: payload.l !== undefined ? Number(payload.l) || null : null,
    volume24h: payload.v !== undefined ? Number(payload.v) || null : null,
    lastSize: payload.Q !== undefined ? Number(payload.Q) || null : null,
    sequence: typeof payload.L === 'number' ? payload.L : null,
    eventTimestampUtc: new Date(eventEpochMs).toISOString(),
    eventEpochMs,
    browserReceiptMs: nowMs,
    processingLatencyMs: Math.max(0, Date.now() - nowMs),
    isDelayed: false,
  };
}

export function applyTickToCandle(
  candles: Candle[],
  tickPrice: number,
  lastSize: number | null,
  eventEpochSec: number,
  timeframeSec: number,
): { candles: Candle[]; latestBar: Candle; rolledOver: boolean } {
  const bucketTime = Math.floor(eventEpochSec / timeframeSec) * timeframeSec;
  const validVol = lastSize !== null && Number.isFinite(lastSize) && lastSize > 0 ? lastSize : 0;

  if (candles.length === 0) {
    const first: Candle = {
      time: bucketTime,
      open: tickPrice,
      high: tickPrice,
      low: tickPrice,
      close: tickPrice,
      volume: validVol > 0 ? validVol : null,
      isClosed: false,
    };
    return { candles: [first], latestBar: first, rolledOver: true };
  }

  const next = candles.slice();
  const last = next[next.length - 1];

  if (bucketTime < last.time) {
    return { candles, latestBar: last, rolledOver: false };
  }

  if (bucketTime === last.time) {
    const updated: Candle = {
      ...last,
      high: Math.max(last.high, tickPrice),
      low: Math.min(last.low, tickPrice),
      close: tickPrice,
      volume:
        validVol > 0
          ? Number(((last.volume ?? 0) + validVol).toFixed(6))
          : last.volume,
      isClosed: false,
    };
    next[next.length - 1] = updated;
    return { candles: next, latestBar: updated, rolledOver: false };
  }

  next[next.length - 1] = { ...last, isClosed: true };
  const rolled: Candle = {
    time: bucketTime,
    open: tickPrice,
    high: tickPrice,
    low: tickPrice,
    close: tickPrice,
    volume: validVol > 0 ? validVol : null,
    isClosed: false,
  };
  next.push(rolled);
  if (next.length > 350) next.shift();
  return { candles: next, latestBar: rolled, rolledOver: true };
}

export function isFeedStale(
  lastEventMs: number | null,
  isMarketOpen: boolean,
  thresholdMs = 20_000,
  nowMs = Date.now(),
): boolean {
  if (!isMarketOpen) return false;
  if (lastEventMs === null) return false;
  return nowMs - lastEventMs > thresholdMs;
}

export function computeReconnectDelayMs(
  attempt: number,
  randomFn: () => number = Math.random,
): number {
  const exp = Math.min(30_000, 1000 * Math.pow(2, Math.min(attempt, 5)));
  const jitter = Math.floor(randomFn() * 450);
  return exp + jitter;
}

export interface StreamTelemetry {
  connectionState: FeedStreamState;
  providerMode: ProviderMode;
  requestedExchange: string;
  provider: string;
  exchange: string;
  transport: 'WEBSOCKET' | 'REST_SNAPSHOT' | 'NONE';
  lastEventUtc: string | null;
  lastEventEpochMs: number | null;
  lastSuccessFetchUtc: string | null;
  processingLatencyMs: number | null;
  medianProcessingLatencyMs: number | null;
  p95ProcessingLatencyMs: number | null;
  connectionLatencyMs: number | null;
  exchangeAgeMs: number | null;
  eventsPerSecond: number;
  reconnectAttempts: number;
  fallbackActive: boolean;
  fallbackReason?: string | null;
  isStale: boolean;
  error: string | null;
}

type ChannelId = 'coinbase' | 'kraken' | 'binance';
type TickListener = (tick: NormalizedMarketTick, telemetry: StreamTelemetry) => void;
type StatusListener = (telemetry: StreamTelemetry) => void;

export function supportsBrowserWebSocket(instrumentId: string): boolean {
  return WS_SUPPORTED_IDS.has(instrumentId);
}

export function channelToExchange(channel: ChannelId): 'COINBASE' | 'KRAKEN' | 'BINANCE' {
  return channel === 'coinbase' ? 'COINBASE' : channel === 'kraken' ? 'KRAKEN' : 'BINANCE';
}

export function channelToProviderName(channel: ChannelId): string {
  return channel === 'coinbase'
    ? 'Coinbase Exchange WebSocket'
    : channel === 'kraken'
      ? 'Kraken WebSocket v2'
      : 'Binance Spot WebSocket';
}

export function resolvePrimaryChannelForInstrument(
  instrumentId: string,
  preferredExchange?: string,
): ChannelId {
  const exch = preferredExchange?.toUpperCase();
  if (exch === 'KRAKEN') return 'kraken';
  if (exch === 'BINANCE' || instrumentId.endsWith('USDT')) return 'binance';
  return 'coinbase';
}

export function resolveFallbackChannel(
  primary: ChannelId,
  instrumentId: string,
): ChannelId | null {
  if (primary === 'coinbase') return 'kraken';
  if (primary === 'binance' && (instrumentId === 'CRYPTO:BTCUSDT' || instrumentId === 'CRYPTO:ETHUSDT')) {
    return 'kraken';
  }
  if (primary === 'kraken' && !instrumentId.endsWith('USDT')) {
    return 'coinbase';
  }
  return null;
}

/**
 * Evaluates whether an incoming WebSocket tick from `tick.exchange` is permitted
 * under the current requested exchange, active channel, and provider mode.
 * Never allows cross-exchange contamination in STRICT_EXCHANGE mode or stale mixed events.
 */
export function shouldAcceptTickForActiveStream(params: {
  tickExchange: string;
  tickInstrumentId: string;
  targetInstrumentId: string;
  providerMode: ProviderMode;
  requestedChannel: ChannelId;
  activeChannel: ChannelId;
}): boolean {
  if (params.tickInstrumentId !== params.targetInstrumentId) return false;
  const normalizedTick = params.tickExchange.toUpperCase();
  if (params.providerMode === 'STRICT_EXCHANGE') {
    return normalizedTick === channelToExchange(params.requestedChannel);
  }
  return normalizedTick === channelToExchange(params.activeChannel);
}

/**
 * Centralized singleton WebSocket MarketDataManager running directly in the browser.
 * Separates requested vs active exchange, enforces STRICT_EXCHANGE isolation,
 * includes Coinbase's official heartbeat channel to prevent idle disconnects,
 * and cleans up fallback sockets whenever primary recovers or mode changes.
 */
class BrowserMarketDataManager {
  private sockets = new Map<ChannelId, WebSocket>();
  private reconnectTimers = new Map<ChannelId, ReturnType<typeof setTimeout>>();
  private intentionalCloses = new WeakSet<WebSocket>();
  private attempts = new Map<ChannelId, number>();
  private lastSequences = new Map<string, number>();
  private lastHeartbeatMs = new Map<ChannelId, number>();
  private latestTicks = new Map<string, NormalizedMarketTick>();
  private listeners = new Set<TickListener>();
  private statusListeners = new Set<StatusListener>();
  private eventTimestampsWindow: number[] = [];
  private processingSamplesMs: number[] = [];
  private connectStartedMs = new Map<ChannelId, number>();
  private connectionLatencyByChannel = new Map<ChannelId, number>();
  private activeInstrumentId = 'CRYPTO:BTCUSD';
  private preferredExchange: string | undefined = 'COINBASE';
  private providerMode: ProviderMode = 'STRICT_EXCHANGE';
  private requestedChannel: ChannelId = 'coinbase';
  private activeChannel: ChannelId = 'coinbase';
  private onlineBound = false;

  public telemetry: StreamTelemetry = {
    connectionState: 'CONNECTING',
    providerMode: 'STRICT_EXCHANGE',
    requestedExchange: 'COINBASE',
    provider: 'Coinbase Exchange WebSocket',
    exchange: 'COINBASE',
    transport: 'WEBSOCKET',
    lastEventUtc: null,
    lastEventEpochMs: null,
    lastSuccessFetchUtc: null,
    processingLatencyMs: null,
    medianProcessingLatencyMs: null,
    p95ProcessingLatencyMs: null,
    connectionLatencyMs: null,
    exchangeAgeMs: null,
    eventsPerSecond: 0,
    reconnectAttempts: 0,
    fallbackActive: false,
    fallbackReason: null,
    isStale: false,
    error: null,
  };

  subscribe(fn: TickListener, onStatus?: StatusListener): () => void {
    this.listeners.add(fn);
    if (onStatus) this.statusListeners.add(onStatus);
    if (typeof window !== 'undefined' && !this.onlineBound) {
      this.onlineBound = true;
      window.addEventListener('online', () => this.reconnectAll());
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.ensureConnected(
            this.activeInstrumentId,
            this.preferredExchange,
            this.providerMode,
          );
        }
      });
    }
    return () => {
      this.listeners.delete(fn);
      if (onStatus) this.statusListeners.delete(onStatus);
    };
  }

  private emitStatus(): void {
    for (const fn of this.statusListeners) {
      fn(this.telemetry);
    }
  }

  getLatestTick(instrumentId: string, exchange?: string): NormalizedMarketTick | undefined {
    if (exchange) {
      return this.latestTicks.get(`${exchange.toUpperCase()}:${instrumentId}`);
    }
    return this.latestTicks.get(`${channelToExchange(this.activeChannel)}:${instrumentId}`);
  }

  private closeChannel(channel: ChannelId): void {
    const timer = this.reconnectTimers.get(channel);
    if (timer) {
      clearTimeout(timer);
      this.reconnectTimers.delete(channel);
    }
    const ws = this.sockets.get(channel);
    if (ws) {
      this.intentionalCloses.add(ws);
      try {
        ws.close(1000, 'Provider switched');
      } catch {
        // Ignore close errors
      }
      this.sockets.delete(channel);
    }
    this.attempts.delete(channel);
  }

  ensureConnected(
    instrumentId: string,
    preferredExchange?: string,
    providerMode: ProviderMode = this.providerMode,
  ): void {
    this.activeInstrumentId = instrumentId;
    this.preferredExchange = preferredExchange;
    this.providerMode = providerMode;

    const primary = resolvePrimaryChannelForInstrument(instrumentId, preferredExchange);
    this.requestedChannel = primary;

    if (!supportsBrowserWebSocket(instrumentId)) {
      this.closeChannel('coinbase');
      this.closeChannel('kraken');
      this.closeChannel('binance');
      return;
    }

    // Switching requested primary or switching to STRICT_EXCHANGE resets active channel & closes incompatible sockets
    if (providerMode === 'STRICT_EXCHANGE') {
      this.activeChannel = primary;
      (['coinbase', 'kraken', 'binance'] as ChannelId[]).forEach((ch) => {
        if (ch !== primary) this.closeChannel(ch);
      });
      this.telemetry = {
        ...this.telemetry,
        providerMode,
        requestedExchange: channelToExchange(primary),
        exchange: channelToExchange(primary),
        provider: channelToProviderName(primary),
        fallbackActive: false,
        fallbackReason: null,
      };
    } else {
      // In AUTO_FALLBACK, only force activeChannel = primary if primary is open or no fallback currently owns it
      const primaryOpen = this.sockets.get(primary)?.readyState === WebSocket.OPEN;
      if (primaryOpen || this.activeChannel !== resolveFallbackChannel(primary, instrumentId)) {
        this.activeChannel = primary;
      }
      this.telemetry = {
        ...this.telemetry,
        providerMode,
        requestedExchange: channelToExchange(primary),
      };
    }

    if (typeof window === 'undefined' || typeof WebSocket === 'undefined') return;
    this.connectChannel(primary);
  }

  reconnectAll(): void {
    this.closeChannel('coinbase');
    this.closeChannel('kraken');
    this.closeChannel('binance');
    this.activeChannel = this.requestedChannel;
    this.ensureConnected(
      this.activeInstrumentId,
      this.preferredExchange,
      this.providerMode,
    );
  }

  private connectChannel(channel: ChannelId): void {
    const existing = this.sockets.get(channel);
    if (
      existing &&
      (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    const url =
      channel === 'coinbase'
        ? 'wss://ws-feed.exchange.coinbase.com'
        : channel === 'kraken'
          ? 'wss://ws.kraken.com/v2'
          : 'wss://stream.binance.com:9443/stream?streams=btcusdt@ticker/ethusdt@ticker/solusdt@ticker/bnbusdt@ticker';

    if (channel === this.activeChannel) {
      this.telemetry = {
        ...this.telemetry,
        connectionState: (this.attempts.get(channel) ?? 0) > 0 ? 'RECONNECTING' : 'CONNECTING',
      };
      this.emitStatus();
    }

    try {
      this.connectStartedMs.set(channel, perfNow());
      const ws = new WebSocket(url);
      this.sockets.set(channel, ws);

      ws.onopen = () => {
        if (this.sockets.get(channel) !== ws) return;
        const started = this.connectStartedMs.get(channel);
        if (started !== undefined) {
          this.connectionLatencyByChannel.set(channel, Number((perfNow() - started).toFixed(2)));
        }
        this.attempts.set(channel, 0);
        this.lastHeartbeatMs.set(channel, Date.now());

        if (channel === 'coinbase') {
          // Subscribe immediately with heartbeat channel so idle periods do not close socket
          ws.send(
            JSON.stringify({
              type: 'subscribe',
              product_ids: Object.keys(COINBASE_TO_ID),
              channels: ['ticker', 'heartbeat'],
            }),
          );
        } else if (channel === 'kraken') {
          ws.send(
            JSON.stringify({
              method: 'subscribe',
              params: {
                channel: 'ticker',
                symbol: ['BTC/USD', 'ETH/USD', 'SOL/USD', 'XRP/USD', 'BTC/USDT', 'ETH/USDT'],
              },
            }),
          );
        }

        // Primary recovered! Switch back cleanly and tear down any temporary fallback socket
        if (channel === this.requestedChannel && this.activeChannel !== channel) {
          const oldFallback = this.activeChannel;
          this.activeChannel = channel;
          if (oldFallback !== channel) {
            this.closeChannel(oldFallback);
          }
          this.telemetry = {
            ...this.telemetry,
            connectionState: 'LIVE_STREAMING',
            exchange: channelToExchange(channel),
            provider: channelToProviderName(channel),
            transport: 'WEBSOCKET',
            fallbackActive: false,
            fallbackReason: null,
            reconnectAttempts: 0,
            error: null,
          };
          this.emitStatus();
        } else if (channel === this.activeChannel) {
          this.telemetry = {
            ...this.telemetry,
            connectionState: 'LIVE_STREAMING',
            exchange: channelToExchange(channel),
            provider: channelToProviderName(channel),
            transport: 'WEBSOCKET',
            reconnectAttempts: 0,
          };
          this.emitStatus();
        }
      };

      ws.onmessage = (evt) => {
        if (this.sockets.get(channel) !== ws) return;
        const receiptEpochMs = Date.now();
        const parseStartPerf = perfNow();
        try {
          const parsed = JSON.parse(String(evt.data)) as Record<string, unknown>;
          if (parsed.type === 'heartbeat' || parsed.channel === 'heartbeat') {
            this.lastHeartbeatMs.set(channel, receiptEpochMs);
            return;
          }

          const tick =
            channel === 'coinbase'
              ? parseCoinbaseTickerMessage(parsed, receiptEpochMs)
              : channel === 'kraken'
                ? parseKrakenTickerMessage(parsed, receiptEpochMs)
                : parseBinanceTickerMessage(parsed, receiptEpochMs);
          if (!tick) return;

          const seqKey = `${tick.exchange}:${tick.instrumentId}`;
          if (tick.sequence !== null) {
            const prevSeq = this.lastSequences.get(seqKey);
            if (prevSeq !== undefined && tick.sequence <= prevSeq) return;
            this.lastSequences.set(seqKey, tick.sequence);
          }

          // Store tick under its true exchange identity ONLY (never overwrite unrelated exchange)
          this.latestTicks.set(`${tick.exchange}:${tick.instrumentId}`, tick);

          const isActiveForMainChart = shouldAcceptTickForActiveStream({
            tickExchange: tick.exchange,
            tickInstrumentId: tick.instrumentId,
            targetInstrumentId: this.activeInstrumentId,
            providerMode: this.providerMode,
            requestedChannel: this.requestedChannel,
            activeChannel: this.activeChannel,
          });

          if (!isActiveForMainChart) {
            // Still deliver watchlist-scoped tick if it isn't polluting an active STRICT_EXCHANGE instrument
            if (tick.instrumentId !== this.activeInstrumentId) {
              for (const listener of this.listeners) {
                listener(tick, this.telemetry);
              }
            }
            return;
          }

          this.eventTimestampsWindow.push(receiptEpochMs);
          this.eventTimestampsWindow = this.eventTimestampsWindow.filter(
            (t) => receiptEpochMs - t <= 1000,
          );

          const procMs = Number(Math.max(0.01, perfNow() - parseStartPerf).toFixed(2));
          this.processingSamplesMs.push(procMs);
          if (this.processingSamplesMs.length > 100) this.processingSamplesMs.shift();
          const sortedSamples = [...this.processingSamplesMs].sort((a, b) => a - b);
          const median = sortedSamples[Math.floor(sortedSamples.length * 0.5)] ?? procMs;
          const p95 =
            sortedSamples[Math.min(sortedSamples.length - 1, Math.floor(sortedSamples.length * 0.95))] ??
            procMs;

          const isFallback =
            this.providerMode === 'AUTO_FALLBACK' && channel !== this.requestedChannel;
          const fbReason = isFallback
            ? `${channelToExchange(this.requestedChannel)} WebSocket disconnected; active fallback ${channelToExchange(channel)} (${channelToProviderName(channel)}).`
            : null;

          this.telemetry = {
            connectionState: 'LIVE_STREAMING',
            providerMode: this.providerMode,
            requestedExchange: channelToExchange(this.requestedChannel),
            provider: tick.provider,
            exchange: tick.exchange,
            transport: 'WEBSOCKET',
            lastEventUtc: tick.eventTimestampUtc,
            lastEventEpochMs: tick.eventEpochMs,
            lastSuccessFetchUtc: new Date(receiptEpochMs).toISOString(),
            processingLatencyMs: procMs,
            medianProcessingLatencyMs: median,
            p95ProcessingLatencyMs: p95,
            connectionLatencyMs: this.connectionLatencyByChannel.get(channel) ?? null,
            exchangeAgeMs: Math.max(0, receiptEpochMs - tick.eventEpochMs),
            eventsPerSecond: this.eventTimestampsWindow.length,
            reconnectAttempts: 0,
            fallbackActive: isFallback,
            fallbackReason: fbReason,
            isStale: false,
            error: fbReason,
          };

          for (const listener of this.listeners) {
            listener(tick, this.telemetry);
          }
        } catch {
          // Ignore non-JSON frames cleanly
        }
      };

      ws.onerror = () => {
        // Handled cleanly in onclose
      };

      ws.onclose = (evt) => {
        if (this.sockets.get(channel) === ws) {
          this.sockets.delete(channel);
        }
        if (this.intentionalCloses.has(ws)) return;

        const nextAttempt = (this.attempts.get(channel) ?? 0) + 1;
        this.attempts.set(channel, nextAttempt);
        const closeDetail = evt?.reason ? ` (${evt.reason})` : evt?.code ? ` (code ${evt.code})` : '';

        // STRICT_EXCHANGE: Never open fallback; keep requested exchange and reconnect cleanly
        if (this.providerMode === 'STRICT_EXCHANGE') {
          this.telemetry = {
            ...this.telemetry,
            connectionState: 'RECONNECTING',
            exchange: channelToExchange(this.requestedChannel),
            provider: channelToProviderName(this.requestedChannel),
            fallbackActive: false,
            fallbackReason: null,
            reconnectAttempts: nextAttempt,
            error: `${channelToExchange(channel)} WebSocket disconnected${closeDetail}; strict reconnect scheduled.`,
          };
          this.emitStatus();
        } else if (channel === this.requestedChannel) {
          // AUTO_FALLBACK: switch active channel explicitly to fallback & synchronize UI/candles
          const fb = resolveFallbackChannel(channel, this.activeInstrumentId);
          if (fb && this.listeners.size > 0) {
            const fbReason = `${channelToExchange(channel)} WebSocket disconnected${closeDetail}; switched active provider to ${channelToProviderName(fb)}.`;
            this.activeChannel = fb;
            this.telemetry = {
              ...this.telemetry,
              connectionState: 'CONNECTING',
              exchange: channelToExchange(fb),
              provider: channelToProviderName(fb),
              fallbackActive: true,
              fallbackReason: fbReason,
              reconnectAttempts: nextAttempt,
              error: fbReason,
            };
            this.emitStatus();
            this.connectChannel(fb);
          }
        }

        if (this.listeners.size === 0 || nextAttempt > 12) return;
        const timer = setTimeout(() => {
          this.connectChannel(channel);
        }, computeReconnectDelayMs(nextAttempt));
        this.reconnectTimers.set(channel, timer);
      };
    } catch (err) {
      this.telemetry = {
        ...this.telemetry,
        connectionState: 'DATA_UNAVAILABLE',
        error: err instanceof Error ? err.message : 'WebSocket creation failed',
      };
      this.emitStatus();
    }
  }
}

let singletonManager: BrowserMarketDataManager | null = null;
export function getMarketDataManager(): BrowserMarketDataManager {
  if (!singletonManager) {
    singletonManager = new BrowserMarketDataManager();
  }
  return singletonManager;
}
