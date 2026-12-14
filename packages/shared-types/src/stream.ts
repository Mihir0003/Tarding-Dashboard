import { z } from 'zod';
import { BrokerIdSchema, ExecutionModeSchema } from './broker.js';
import { ExchangeSchema, IndexSymbolSchema, OptionTypeSchema } from './market.js';
import { StrategyModeSchema } from './strategy.js';

export const StreamInputProviderTypeSchema = z.enum([
  'CREATOR_AUDIO_FEED',
  'AUTHORIZED_LIVE_CAPTIONS',
  'AUTHORIZED_TRANSCRIPTION_FEED',
  'CREATOR_STRUCTURED_SIGNALS',
  'MANUAL_TRANSCRIPT',
  'SIMULATED_STREAM_EVENTS',
]);
export type StreamInputProviderType = z.infer<typeof StreamInputProviderTypeSchema>;

export const StreamSessionStateSchema = z.enum([
  'IDLE',
  'MONITORING',
  'PAUSED',
  'STOPPED',
  'STREAM_ENDED',
  'ERROR',
]);
export type StreamSessionState = z.infer<typeof StreamSessionStateSchema>;

export const TranscriptLanguageSchema = z.enum(['hi', 'en', 'hinglish']);
export type TranscriptLanguage = z.infer<typeof TranscriptLanguageSchema>;

export const TranscriptEventSchema = z.object({
  eventId: z.string(),
  sessionId: z.string(),
  timestampUtc: z.string(),
  timestampIst: z.string(),
  language: TranscriptLanguageSchema,
  text: z.string(),
  sourceProvider: StreamInputProviderTypeSchema,
  confidence: z.number().min(0).max(1),
  isSimulated: z.boolean(),
});
export type TranscriptEvent = z.infer<typeof TranscriptEventSchema>;

export const ExtractedInstructionActionSchema = z.enum([
  'BUY',
  'SELL',
  'WAIT',
  'EXIT',
  'PARTIAL_EXIT',
  'MOVE_SL_BREAKEVEN',
  'MODIFY_SL',
  'CANCEL_ORDER',
  'COMMENTARY_ONLY',
]);
export type ExtractedInstructionAction = z.infer<typeof ExtractedInstructionActionSchema>;

export const InstructionValidationStatusSchema = z.enum([
  'VALID',
  'INCOMPLETE',
  'AMBIGUOUS',
  'CONTRADICTORY',
  'STALE',
  'DUPLICATE',
  'REJECTED_NEGATION',
  'NON_EXECUTABLE_COMMENTARY',
]);
export type InstructionValidationStatus = z.infer<typeof InstructionValidationStatusSchema>;

export const ExtractedInstructionSchema = z.object({
  instructionId: z.string(),
  transcriptEventId: z.string(),
  timestampUtc: z.string(),
  timestampIst: z.string(),
  action: ExtractedInstructionActionSchema,
  index: IndexSymbolSchema.nullable(),
  exchange: ExchangeSchema.nullable(),
  strike: z.number().nullable(),
  expiry: z.string().nullable(),
  optionType: OptionTypeSchema.nullable(),
  entryPremium: z.number().nullable(),
  entryCondition: z.string().nullable(),
  stopLoss: z.number().nullable(),
  targets: z.array(z.number()),
  holdingDurationExplicit: z.string().nullable(),
  invalidationCondition: z.string().nullable(),
  isCorrection: z.boolean().default(false),
  contextInherited: z.boolean().default(false),
  validationStatus: InstructionValidationStatusSchema,
  rejectionReasons: z.array(z.string()),
  evidenceExcerpt: z.string(),
  sourceType: z.enum(['AUDIO', 'VISUAL', 'MANUAL', 'SIMULATED']),
  isSimulated: z.boolean(),
});
export type ExtractedInstruction = z.infer<typeof ExtractedInstructionSchema>;

export const StreamSessionConfigSchema = z.object({
  youtubeUrl: z.string().url().optional().or(z.literal('')),
  providerType: StreamInputProviderTypeSchema,
  indices: z.array(IndexSymbolSchema).min(1),
  brokerId: BrokerIdSchema,
  allocatedCapitalInr: z.number().positive(),
  strategyMode: StrategyModeSchema,
  executionMode: ExecutionModeSchema,
  monitoringStartIst: z.string().default('09:15'),
  monitoringEndIst: z.string().default('15:30'),
});
export type StreamSessionConfig = z.infer<typeof StreamSessionConfigSchema>;
