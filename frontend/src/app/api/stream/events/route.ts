import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  IndexSymbolSchema,
  TranscriptEvent,
  TranscriptLanguageSchema,
} from '@liquidity-intelligence/shared-types';
import { extractStructuredInstruction } from '@liquidity-intelligence/strategy-engine';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState } from '@/lib/server/store';

const IngestTranscriptSchema = z.object({
  text: z.string().min(2).max(1000),
  language: TranscriptLanguageSchema.default('hinglish'),
  defaultIndex: IndexSymbolSchema.optional(),
  timestampUtc: z.string().optional(),
  isSimulated: z.boolean().default(false),
});

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'stream-events');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  return NextResponse.json({
    streamState: state.streamState,
    transcriptEvents: state.transcriptEvents,
    extractedInstructions: state.extractedInstructions,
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
      { error: 'Stream has ended; new stream-derived entries are blocked.' },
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
    sourceProvider: parsed.data.isSimulated ? 'SIMULATED_STREAM_EVENTS' : 'MANUAL_TRANSCRIPT',
    confidence: 1.0,
    isSimulated: parsed.data.isSimulated,
  };

  const instruction = extractStructuredInstruction(evt, {
    defaultIndex: parsed.data.defaultIndex ?? state.streamConfig.indices[0] ?? 'NIFTY 50',
    referenceTimeUtc: new Date().toISOString(),
    maxStaleSeconds: 180,
    recentInstructions: state.extractedInstructions.slice(0, 10),
  });

  state.transcriptEvents.unshift(evt);
  state.extractedInstructions.unshift(instruction);
  appendAuditLog(
    'STREAM_EXTRACT',
    `Extracted [${instruction.action} / ${instruction.validationStatus}] from transcript`,
    auth.user.email,
  );

  return NextResponse.json({
    event: evt,
    instruction,
  });
}
