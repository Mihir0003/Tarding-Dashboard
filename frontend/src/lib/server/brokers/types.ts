import {
  BrokerAccountSummary,
  BrokerConnectionStatus,
  BrokerId,
  Candle,
  IndexSymbol,
  InstrumentMetadata,
  MarketQuote,
  OptionChainSnapshot,
  OrderTicket,
  PositionRecord,
  Timeframe,
} from '@liquidity-intelligence/shared-types';

export interface BrokerComplianceChecklist {
  brokerAuthorized: boolean;
  staticIpSatisfied: boolean;
  marketSessionValid: boolean;
  instrumentVerified: boolean;
  availableFundsVerified: boolean;
  riskLimitsPassed: boolean;
  dailyLossLimitOk: boolean;
  quoteFresh: boolean;
  explicitOrderApproved: boolean;
  liveKillSwitchUnlocked: boolean;
  allPassed: boolean;
  blockers: string[];
}

export interface BrokerOrderResult {
  success: boolean;
  brokerOrderId: string | null;
  uniqueOrderId: string | null;
  status: OrderTicket['status'];
  filledQuantity: number;
  averageFillPrice: number | null;
  message: string;
  uncertainTimeout?: boolean;
}

export interface BrokerCapabilities {
  supportsLiveQuotes: boolean;
  supportsHistoricalCandles: boolean;
  supportsOptionChain: boolean;
  supportsNativeStopLoss: boolean;
  supportsTrailingStop: boolean;
  supportsOrderModify: boolean;
  supportsPartialExit: boolean;
  notes?: string;
}

export interface BrokerAccountProfile {
  clientId: string | null;
  name: string | null;
  segments: string[];
}

export interface IBrokerAdapter {
  readonly brokerId: BrokerId;
  getCapabilities(): BrokerCapabilities;
  getStatus(): Promise<BrokerAccountSummary>;
  getAccountProfile(): Promise<BrokerAccountProfile>;
  validateSession(): Promise<{
    valid: boolean;
    expiresAtUtc: string | null;
    status?: BrokerConnectionStatus;
    reason?: string;
  }>;
  getFunds(): Promise<{
    availableFundsInr: number;
    availableMarginInr?: number;
    marginUsedInr: number;
    isSimulated: boolean;
  }>;
  getInstruments(index: IndexSymbol): Promise<InstrumentMetadata[]>;
  getQuote(index: IndexSymbol): Promise<MarketQuote | null>;
  getCandles(index: IndexSymbol, timeframe: Timeframe, count?: number): Promise<Candle[]>;
  getOptionChain(index: IndexSymbol): Promise<OptionChainSnapshot | null>;
  getPositions(): Promise<PositionRecord[]>;
  getOrders(): Promise<OrderTicket[]>;
  getTradeBook(): Promise<OrderTicket[]>;
  placeOrder(ticket: OrderTicket): Promise<BrokerOrderResult>;
  modifyOrder(orderId: string, patch: { limitPrice?: number; stopLoss?: number }): Promise<BrokerOrderResult>;
  cancelOrder(orderId: string): Promise<BrokerOrderResult>;
  reconcileOrder(order: OrderTicket): Promise<BrokerOrderResult>;
}
