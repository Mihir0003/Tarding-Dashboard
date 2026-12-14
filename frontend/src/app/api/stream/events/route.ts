import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  IndexSymbolSchema,
  TranscriptEvent,
  TranscriptLanguageSchema,
} from '@liquidity-intelligence/shared-types';
import {
  extractStructuredInstruction,
  generateDemoCandles,
  getDemoOptionChain,
  processStreamInstructionForPaperTrading,
} from '@liquidity-intelligence/strategy-engine';
import { isDemoModeEnabled } from '@/lib/server/auth';
import { getBrokerAdapter } from '@/lib/server/brokers/registry';
import { requireAuthorizedRequest } from '@/lib/server/http';
import {
  appendAuditLog,
  checkPineSourceFiles,
  getServerState,
  persistServerState,
} from '@/lib/server/store';

const IngestTranscriptSchema = z.object({
  text: z.string().min(2).max(1000),
  language: TranscriptLanguageSchema.default('hinglish'),
  defaultIndex: IndexSymbolSchema.optional(),
  timestampUtc: z.string().optional(),
  isSimulated: z.boolean().default(false),
  autoPaperExecute: z.boolean().default(true),
});

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'stream-events');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  return NextResponse.json({
    streamState: state.streamState,
    streamConfig: state.streamConfig,
    transcriptEvents: state.transcriptEvents,
    extractedInstructions: state.extractedInstructions,
    streamExecutions: state.streamExecutions,
    paperPositions: state.paperPositions,
    paperOrders: state.paperOrders,
  });
}

export async function POST(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'stream-events-post');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = IngestTranscriptSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const state = getServerState();
  if (state.streamState === 'STREAM_ENDED') {
    return NextResponse.json(
      {
        error:
          'Stream has ended; new stream-derived entries are blocked while existing positions continue independent reconciliation.',
      },
      { status: 409 },
    );
  }

  const nowIso = parsed.data.timestampUtc ?? new Date().toISOString();
  const istTime = `${new Date(Date.parse(nowIso) + 19800 * 1000).toISOString().slice(11, 19)} IST`;
  const evt: TranscriptEvent = {
    eventId: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sessionId: 'manual-or-live-session',
    timestampUtc: nowIso,
    timestampIst: istTime,
    language: parsed.data.language,
    text: parsed.data.text,
    sourceProvider: parsed.data.isSimulated
      ? 'SIMULATED_STREAM_EVENTS'
      : state.streamConfig.providerType,
    confidence: 1.0,
    isSimulated: parsed.data.isSimulated,
  };

  const instruction = extractStructuredInstruction(evt, {
    defaultIndex: parsed.data.defaultIndex ?? state.streamConfig.indices[0] ?? 'NIFTY 50',
    referenceTimeUtc: new Date().toISOString(),
    maxStaleSeconds: 180,
    recentInstructions: state.extractedInstructions.slice(0, 12),
  });

  state.transcriptEvents.unshift(evt);
  state.extractedInstructions.unshift(instruction);

  let paperExecution = null;
  if (parsed.data.autoPaperExecute) {
    const idx = instruction.index ?? state.streamConfig.indices[0] ?? 'NIFTY 50';
    const pineFiles = checkPineSourceFiles();
    const activeBroker = state.brokers.find(
      (b) => b.brokerId === state.activeExecutionBroker,
    );
    const useDemo = isDemoModeEnabled() && state.activeMarketDataProvider === 'mock';
    const optionChain = useDemo
      ? getDemoOptionChain(idx)
      : await getBrokerAdapter(state.activeMarketDataProvider)
          .getOptionChain(idx)
          .catch(() => null);
    const candles = useDemo
      ? generateDemoCandles(idx, '5m', 140)
      : await getBrokerAdapter(state.activeMarketDataProvider)
          .getCandles(idx, '5m', 140)
          .catch(() => []);
    const execResult = processStreamInstructionForPaperTrading({
      instruction,
      streamState: state.streamState,
      executionMode: state.streamConfig.executionMode,
      strategyMode: state.streamConfig.strategyMode,
      emergencyKillSwitch: state.emergencyKillSwitch,
      optionChain,
      candles,
      riskSettings: state.riskSettings,
      brokerFundsInr: activeBroker?.availableFundsInr,
      openPositions: state.paperPositions,
      pendingOrders: state.paperOrders,
      seenInstructionKeys: state.seenStreamInstructionKeys,
      ...pineFiles,
    });

    state.paperPositions = execResult.updatedPositions;
    state.paperOrders = execResult.updatedOrders;
    if (execResult.newJournalEntries.length > 0) {
      state.journal.unshift(...execResult.newJournalEntries);
    }

    const logItem = {
      id: `sexec-${Date.now()}`,
      timestampUtc: new Date().toISOString(),
      instructionId: instruction.instructionId,
      outcome: execResult.outcome,
      executed: execResult.executed,
      reason: execResult.reason,
      crossCheckSummary: execResult.crossCheckSummary,
    };
    state.streamExecutions.unshift(logItem);
    paperExecution = logItem;
  }

  appendAuditLog(
    'STREAM_EXTRACT',
    `Extracted [${instruction.action} / ${instruction.validationStatus}]${paperExecution ? ` -> ${paperExecution.outcome}` : ''}`,
    auth.user.email,
  );
  await persistServerState();

  return NextResponse.json({
    event: evt,
    instruction,
    paperExecution,
    streamState: state.streamState,
  });
}
