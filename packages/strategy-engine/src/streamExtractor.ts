import {
  Exchange,
  ExtractedInstruction,
  ExtractedInstructionAction,
  IndexSymbol,
  OptionType,
  TranscriptEvent,
} from '@liquidity-intelligence/shared-types';

function formatIst(isoUtc: string): string {
  const date = new Date(isoUtc);
  const ist = new Date(date.getTime() + 19800 * 1000);
  return `${ist.toISOString().slice(11, 19)} IST`;
}

function detectIndex(text: string, fallbackIndex: IndexSymbol | null): IndexSymbol | null {
  const lower = text.toLowerCase();
  if (/\bsensex\b/i.test(lower)) return 'SENSEX';
  if (/\bnifty(?:\s*50)?\b/i.test(lower)) return 'NIFTY 50';
  return fallbackIndex;
}

function resolveExchange(index: IndexSymbol | null): Exchange | null {
  if (!index) return null;
  return index === 'SENSEX' ? 'BFO' : 'NFO';
}

function detectOptionType(text: string): OptionType | null {
  if (/\b(ce|call)\b/i.test(text)) return 'CE';
  if (/\b(pe|put)\b/i.test(text)) return 'PE';
  return null;
}

function extractStrike(text: string): number | null {
  // Match 4-5 digit strike near CE/PE or standalone round strike (e.g. 24500 CE, 80500 PE)
  const nearOption = text.match(/\b(\d{4,5})\s*(?:ce|pe|call|put)\b/i);
  if (nearOption) return Number(nearOption[1]);
  const reverseNearOption = text.match(/\b(?:ce|pe|call|put)\s*(\d{4,5})\b/i);
  if (reverseNearOption) return Number(reverseNearOption[1]);
  return null;
}

function extractEntryPriceAndCondition(text: string): {
  entryPremium: number | null;
  entryCondition: string | null;
} {
  // Patterns: "80 ke upar", "above 80", "@ 85", "at 120", "80 par", "below 70"
  const aboveHindi = text.match(/(\d+(?:\.\d+)?)\s*(?:ke\s*upar|k\s*upar|upar|ke\s*above)/i);
  if (aboveHindi) {
    const price = Number(aboveHindi[1]);
    return { entryPremium: price, entryCondition: `ABOVE ${price}` };
  }
  const aboveEng = text.match(/\b(?:above|over|breakout\s*above)\s*(\d+(?:\.\d+)?)/i);
  if (aboveEng) {
    const price = Number(aboveEng[1]);
    return { entryPremium: price, entryCondition: `ABOVE ${price}` };
  }
  const belowEng = text.match(/\b(?:below|under)\s*(\d+(?:\.\d+)?)/i);
  if (belowEng) {
    const price = Number(belowEng[1]);
    return { entryPremium: price, entryCondition: `BELOW ${price}` };
  }
  const atPrice = text.match(/(?:@|at|near|around|pe|par)\s*(\d+(?:\.\d+)?)/i);
  if (atPrice) {
    const price = Number(atPrice[1]);
    return { entryPremium: price, entryCondition: `AT ${price}` };
  }
  return { entryPremium: null, entryCondition: null };
}

function extractStopLoss(text: string): number | null {
  const m = text.match(/\b(?:sl|stop\s*loss|stoploss)\s*(?:is|at|rakhna|rakho|lagao|:)?\s*(\d+(?:\.\d+)?)/i);
  return m ? Number(m[1]) : null;
}

function extractTargets(text: string): number[] {
  const targets: number[] = [];
  const matches = text.matchAll(/\b(?:target|tgt|t1|t2|t3)\s*(?:is|at|:)?\s*(\d+(?:\.\d+)?)/gi);
  for (const m of matches) {
    const num = Number(m[1]);
    if (!Number.isNaN(num)) targets.push(num);
  }
  return targets;
}

function hasNegationOrWait(text: string): boolean {
  return /\b(mat\s*lena|mat\s*lo|mat\s*kharid|nahi\s*lena|abhi\s*nahi|avoid|skip|cancel|no\s*entry|don't\s*buy|do\s*not\s*buy|don't\s*enter|wait\s*karo|ruk\s*jao)\b/i.test(
    text,
  );
}

function isPureMarketCommentary(text: string): boolean {
  const hasExecutableVerb = /\b(buy|kharid|le\s*lo|lena|sell|bech|exit|book|sl|stoploss|stop\s*loss|target|tgt|cancel|cost\s*to\s*cost)\b/i.test(
    text,
  );
  const hasOptionSpec = /\b(ce|pe|call|put)\b/i.test(text);
  const commentaryWords = /\b(lag\s*raha|looks|view|bias|seems|might|may\s*go|bullish|bearish|resistance|support|mood)\b/i.test(
    text,
  );
  return commentaryWords && !hasExecutableVerb && !hasOptionSpec;
}

export interface StreamExtractionContext {
  defaultIndex?: IndexSymbol | null;
  referenceTimeUtc?: string;
  maxStaleSeconds?: number;
  recentInstructions?: ExtractedInstruction[];
}

/**
 * Parses and validates Hindi, English, and Hinglish trading commentary into structured events.
 * Treats all transcript text as untrusted input and never invents missing strikes/expiries/premiums.
 */
export function extractStructuredInstruction(
  event: TranscriptEvent,
  ctx: StreamExtractionContext = {},
): ExtractedInstruction {
  const text = event.text.trim();
  const timestampIst = event.timestampIst || formatIst(event.timestampUtc);
  const maxStaleSeconds = ctx.maxStaleSeconds ?? 120;
  const refMs = ctx.referenceTimeUtc ? Date.parse(ctx.referenceTimeUtc) : Date.now();
  const eventMs = Date.parse(event.timestampUtc);
  const isStale = !Number.isNaN(eventMs) && !Number.isNaN(refMs) && (refMs - eventMs) / 1000 > maxStaleSeconds;

  const index = detectIndex(text, ctx.defaultIndex ?? null);
  const exchange = resolveExchange(index);
  const strike = extractStrike(text);
  const optionType = detectOptionType(text);
  const { entryPremium, entryCondition } = extractEntryPriceAndCondition(text);
  const stopLoss = extractStopLoss(text);
  const targets = extractTargets(text);

  let action: ExtractedInstructionAction = 'COMMENTARY_ONLY';
  const rejectionReasons: string[] = [];

  if (/\b(cost\s*to\s*cost|breakeven|break\s*even|be\s*pe)\b/i.test(text)) {
    action = 'MOVE_SL_BREAKEVEN';
  } else if (/\b(half\s*quantity\s*book|half\s*book|50%\s*book|partial\s*exit|partial\s*book|aadha\s*book)\b/i.test(text)) {
    action = 'PARTIAL_EXIT';
  } else if (/\b(cancel\s*pending|order\s*cancel|cancel\s*karo|cancel\s*order)\b/i.test(text)) {
    action = 'CANCEL_ORDER';
  } else if (/\b(exit\s*all|sab\s*exit|full\s*exit|nikal\s*jao|close\s*position)\b/i.test(text)) {
    action = 'EXIT';
  } else if (hasNegationOrWait(text)) {
    action = 'WAIT';
    rejectionReasons.push('Instruction contains negation or explicit wait directive.');
  } else if (/\b(modify\s*sl|sl\s*trail|trail\s*sl|sl\s*shift|sl\s*update)\b/i.test(text)) {
    action = 'MODIFY_SL';
  } else if (isPureMarketCommentary(text)) {
    action = 'COMMENTARY_ONLY';
    rejectionReasons.push('General market commentary is non-executable.');
  } else if (/\b(buy|kharid|le\s*lo|lena|enter|long)\b/i.test(text)) {
    action = 'BUY';
  } else if (/\b(sell|short|bech)\b/i.test(text)) {
    action = 'SELL';
  }

  let validationStatus: ExtractedInstruction['validationStatus'] = 'VALID';

  if (action === 'COMMENTARY_ONLY') {
    validationStatus = 'NON_EXECUTABLE_COMMENTARY';
  } else if (action === 'WAIT') {
    validationStatus = 'REJECTED_NEGATION';
  } else if (isStale) {
    validationStatus = 'STALE';
    rejectionReasons.push(`Transcript event older than ${maxStaleSeconds}s freshness threshold.`);
  } else if (action === 'BUY' || action === 'SELL') {
    if (!index) rejectionReasons.push('Index (NIFTY 50 or SENSEX) not specified.');
    if (!strike) rejectionReasons.push('Option strike price missing.');
    if (!optionType) rejectionReasons.push('Option type (CE/PE) missing.');
    if (entryPremium === null) rejectionReasons.push('Entry premium/condition missing.');

    // Check contradictions against recent valid instructions within 180 seconds
    const recent = ctx.recentInstructions ?? [];
    const contradictory = recent.find((prev) => {
      if (prev.validationStatus !== 'VALID') return false;
      const dt = Math.abs(Date.parse(event.timestampUtc) - Date.parse(prev.timestampUtc)) / 1000;
      if (dt > 180) return false;
      if (prev.index === index && prev.optionType && optionType && prev.optionType !== optionType && prev.action === 'BUY' && action === 'BUY') {
        return true;
      }
      return false;
    });

    if (contradictory) {
      validationStatus = 'CONTRADICTORY';
      rejectionReasons.push(
        `Contradicts recent ${contradictory.index ?? ''} ${contradictory.optionType ?? ''} instruction from ${contradictory.timestampIst}.`,
      );
    } else if (rejectionReasons.length > 0) {
      validationStatus = 'INCOMPLETE';
    }
  } else if (action === 'MODIFY_SL' && stopLoss === null) {
    validationStatus = 'INCOMPLETE';
    rejectionReasons.push('Stop-loss value missing for SL modification.');
  }

  const sourceType: ExtractedInstruction['sourceType'] =
    event.sourceProvider === 'SIMULATED_STREAM_EVENTS'
      ? 'SIMULATED'
      : event.sourceProvider === 'MANUAL_TRANSCRIPT'
        ? 'MANUAL'
        : 'AUDIO';

  return {
    instructionId: `inst-${event.eventId}`,
    transcriptEventId: event.eventId,
    timestampUtc: event.timestampUtc,
    timestampIst,
    action,
    index,
    exchange,
    strike,
    expiry: null, // Never fabricated from spoken audio; must be resolved via verified instrument metadata
    optionType,
    entryPremium,
    entryCondition,
    stopLoss,
    targets,
    holdingDurationExplicit: null,
    invalidationCondition:
      stopLoss !== null ? `Exit if option premium breaks below ${stopLoss}` : null,
    validationStatus,
    rejectionReasons,
    evidenceExcerpt: text,
    sourceType,
    isSimulated: event.isSimulated,
  };
}
