import {
  BrokerAccountSummary,
  Candle,
  IndexSymbol,
  InstrumentMetadata,
  MarketQuote,
  OptionChainSnapshot,
  OrderTicket,
  PositionRecord,
  Timeframe,
} from '@liquidity-intelligence/shared-types';
import {
  generateDemoCandles,
  getDemoOptionChain,
  getDemoQuote,
} from '@liquidity-intelligence/strategy-engine';
import { getServerState } from '../store';
import {
  BrokerAccountProfile,
  BrokerCapabilities,
  BrokerOrderResult,
  IBrokerAdapter,
} from './types';

export class MockBrokerAdapter implements IBrokerAdapter {
  readonly brokerId = 'mock' as const;

  getCapabilities(): BrokerCapabilities {
    return {
      supportsLiveQuotes: true,
      supportsHistoricalCandles: true,
      supportsOptionChain: true,
      supportsNativeStopLoss: true,
      supportsTrailingStop: true,
      supportsOrderModify: true,
      supportsPartialExit: true,
      notes: 'Simulated local MockBroker supports all paper/demo workflow capabilities.',
    };
  }

  async getAccountProfile(): Promise<BrokerAccountProfile> {
    return {
      clientId: 'MOCK-DEMO-001',
      name: 'Personal Paper Account (Simulated)',
      segments: ['NFO', 'BFO'],
    };
  }

  async getStatus(): Promise<BrokerAccountSummary> {
    const state = getServerState();
    const existing = state.brokers.find((b) => b.brokerId === 'mock');
    return (
      existing ?? {
        brokerId: 'mock',
        displayName: 'MockBroker (Paper & Demo Engine)',
        status: 'CONNECTED',
        apiAccessStatus: 'Active (Local Simulated Adapter)',
        marketDataPermission: true,
        executionPermission: true,
        availableFundsInr: state.riskSettings.allocatedTradingCapitalInr,
        marginUsedInr: 0,
        sessionExpiryUtc: null,
        lastSyncUtc: new Date().toISOString(),
        isActiveExecutionBroker: state.activeExecutionBroker === 'mock',
        isActiveDataProvider: state.activeMarketDataProvider === 'mock',
        isSimulated: true,
        staticIpRequired: false,
        staticIpConfigured: true,
        notes: 'Simulated paper trading account. Strictly isolated from real broker ledgers.',
      }
    );
  }

  async validateSession() {
    return { valid: true, expiresAtUtc: null };
  }

  async getFunds() {
    const status = await this.getStatus();
    return {
      availableFundsInr: status.availableFundsInr,
      marginUsedInr: status.marginUsedInr,
      isSimulated: true,
    };
  }

  async getInstruments(index: IndexSymbol): Promise<InstrumentMetadata[]> {
    const chain = getDemoOptionChain(index);
    const items: InstrumentMetadata[] = [];
    for (const row of chain.rows) {
      for (const opt of [row.ce, row.pe]) {
        if (!opt) continue;
        items.push({
          exchange: opt.exchange,
          tradingSymbol: opt.tradingSymbol,
          instrumentToken: opt.instrumentToken,
          underlying: index,
          strike: opt.strike,
          expiry: opt.expiry,
          optionType: opt.optionType,
          lotSize: opt.lotSize,
          tickSize: 0.05,
          verified: true,
          provider: 'MockBroker Simulated Master',
        });
      }
    }
    return items;
  }

  async getQuote(index: IndexSymbol): Promise<MarketQuote | null> {
    return getDemoQuote(index);
  }

  async getCandles(index: IndexSymbol, timeframe: Timeframe, count = 140): Promise<Candle[]> {
    return generateDemoCandles(index, timeframe, count);
  }

  async getOptionChain(index: IndexSymbol): Promise<OptionChainSnapshot | null> {
    return getDemoOptionChain(index);
  }

  async getPositions(): Promise<PositionRecord[]> {
    return getServerState().paperPositions;
  }

  async getOrders(): Promise<OrderTicket[]> {
    return getServerState().paperOrders;
  }

  async getTradeBook(): Promise<OrderTicket[]> {
    return getServerState().paperOrders.filter((o) => o.status === 'FILLED');
  }

  async placeOrder(ticket: OrderTicket): Promise<BrokerOrderResult> {
    const fillPrice = ticket.limitPrice ?? 100;
    return {
      success: true,
      brokerOrderId: `MOCK-ORD-${Math.floor(1000 + Math.random() * 9000)}`,
      uniqueOrderId: ticket.idempotencyKey,
      status: 'FILLED',
      filledQuantity: ticket.quantity,
      averageFillPrice: fillPrice,
      message: `MockBroker simulated fill @ ₹${fillPrice}.`,
    };
  }

  async modifyOrder(orderId: string): Promise<BrokerOrderResult> {
    return {
      success: true,
      brokerOrderId: orderId,
      uniqueOrderId: null,
      status: 'OPEN',
      filledQuantity: 0,
      averageFillPrice: null,
      message: `MockBroker order ${orderId} modified.`,
    };
  }

  async cancelOrder(orderId: string): Promise<BrokerOrderResult> {
    return {
      success: true,
      brokerOrderId: orderId,
      uniqueOrderId: null,
      status: 'CANCELLED',
      filledQuantity: 0,
      averageFillPrice: null,
      message: `MockBroker order ${orderId} cancelled.`,
    };
  }

  async reconcileOrder(order: OrderTicket): Promise<BrokerOrderResult> {
    return {
      success: true,
      brokerOrderId: order.brokerOrderId,
      uniqueOrderId: order.idempotencyKey,
      status: order.status,
      filledQuantity: order.filledQuantity,
      averageFillPrice: order.averageFillPrice,
      message: `Reconciled MockBroker order ${order.orderId}: ${order.status}.`,
    };
  }
}
