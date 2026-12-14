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
  if (/\bsensex\b|सेंसेक्स/.test(lower)) return 'SENSEX';
  if (/\bnifty(?:\s*50)?\b|निफ्टी/.test(lower)) return 'NIFTY 50';
  return fallbackIndex;
}

function resolveExchange(index: IndexSymbol | null): Exchange | null {
  if (!index) return null;
  return index === 'SENSEX' ? 'BFO' : 'NFO';
}

function detectOptionType(text: string, allowLastOnCorrection = false): OptionType | null {
  const matches = [
    ...text.matchAll(/(?:\b(ce|call)\b|कॉल|(?:\b(pe|put)\b|पुट))/gi),
  ];
  const hasCe = /\b(ce|call)\b|कॉल/i.test(text);
  const hasPe = /\b(pe|put)\b|पुट/i.test(text);
  if (hasCe && hasPe) {
    if (!allowLastOnCorrection || matches.length === 0) return null;
    const lastToken = matches[matches.length - 1][0].toLowerCase();
    return /pe|put|पुट/.test(lastToken) ? 'PE' : 'CE';
  }
  if (hasCe) return 'CE';
  if (hasPe) return 'PE';
  return null;
}

function extractStrike(text: string): number | null {
  const matches = [
    ...text.matchAll(/(\d{4,5})\s*(?:\b(?:ce|pe|call|put)\b|कॉल|पुट)/gi),
    ...text.matchAll(/(?:\b(?:ce|pe|call|put)\b|कॉल|पुट)\s*(\d{4,5})/gi),
  ];
  if (matches.length > 0) {
    // Use the latest strike mentioned (handles corrections like "24400 CE nahi 24500 CE")
    return Number(matches[matches.length - 1][1]);
  }
  return null;
}

function extractExplicitExpiry(text: string): string | null {
  const isoMatch = text.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (isoMatch) return isoMatch[1];
  const dayMonthMatch = text.match(
    /\b(\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:\s+20\d{2})?)\b/i,
  );
  if (dayMonthMatch) return dayMonthMatch[1];
  const relMatch = text.match(/\b(current\s*weekly|weekly\s*expiry|next\s*weekly|monthly\s*expiry)\b/i);
  if (relMatch) return relMatch[1].toUpperCase();
  return null;
}

function extractEntryPriceAndCondition(text: string): {
  entryPremium: number | null;
  entryCondition: string | null;
} {
  const aboveHindi = text.match(
    /(\d+(?:\.\d+)?)\s*(?:ke\s*upar|k\s*upar|upar|ke\s*above|के\s*ऊपर|के\s*पार)/i,
  );
  if (aboveHindi) {
    const price = Number(aboveHindi[1]);
    return { entryPremium: price, entryCondition: `ABOVE ${price}` };
  }
  const aboveEng = text.match(/\b(?:above|over|breakout\s*above)\s*(\d+(?:\.\d+)?)/i);
  if (aboveEng) {
    const price = Number(aboveEng[1]);
    return { entryPremium: price, entryCondition: `ABOVE ${price}` };
  }
  const belowEng = text.match(
    /(?:\b(?:below|under)\s*(\d+(?:\.\d+)?))|(?:(\d+(?:\.\d+)?)\s*(?:ke\s*niche|के\s*नीचे))/i,
  );
  if (belowEng) {
    const price = Number(belowEng[1] ?? belowEng[2]);
    return { entryPremium: price, entryCondition: `BELOW ${price}` };
  }
  const atPrice = text.match(/(?:@|at|near|around|pe|par|पर)\s*(\d+(?:\.\d+)?)/i);
  if (atPrice) {
    const price = Number(atPrice[1]);
    return { entryPremium: price, entryCondition: `AT ${price}` };
  }
  return { entryPremium: null, entryCondition: null };
}

function extractStopLoss(text: string): number | null {
  const m = text.match(
    /(?:\b(?:sl|stop\s*loss|stoploss)\b|एसएल|स्टॉप\s*लॉस)\s*(?:is|at|rakhna|rakho|lagao|रखना|रखो|:)?\s*(\d+(?:\.\d+)?)/i,
  );
  return m ? Number(m[1]) : null;
}

function extractTargets(text: string): number[] {
  const targets: number[] = [];
  const matches = text.matchAll(
    /(?:\b(?:target|tgt|t1|t2|t3)\b|टारगेट)\s*(?:is|at|:)?\s*(\d+(?:\.\d+)?)/gi,
  );
  for (const m of matches) {
    const num = Number(m[1]);
    if (!Number.isNaN(num)) targets.push(num);
  }
  return targets;
}

function isCorrectionPhrase(text: string): boolean {
  return /\b(correction|sorry|my\s*bad|nahi\s*nahi|instead|replace|update\s*strike|change\s*to)\b|गलती\s*से|नहीं\s*नहीं/i.test(
    text,
  );
}

function isAmbiguousPhrase(text: string): boolean {
  const hasBothCeAndPe =
    /\b(ce|call)\b|कॉल/i.test(text) && /\b(pe|put)\b|पुट/i.test(text) && !isCorrectionPhrase(text);
  const explicitOr = /\b(ya\s*phir|either|maybe|kuch\s*bhi|or\s*maybe)\b/i.test(text);
  return hasBothCeAndPe || explicitOr;
}

function hasNegationOrWait(text: string): boolean {
  return /\b(mat\s*lena|mat\s*lo|mat\s*kharid|nahi\s*lena|abhi\s*nahi|avoid|skip|no\s*entry|don't\s*buy|do\s*not\s*buy|don't\s*enter|wait\s*karo|ruk\s*jao)\b|मत\s*लेना|मत\s*लो|अभी\s*नहीं|इंतजार\s*करो/i.test(
    text,
  );
}

function isPureMarketCommentary(text: string): boolean {
  const hasExecutableVerb =
    /\b(buy|kharid|le\s*lo|lena|sell|bech|exit|book|sl|stoploss|stop\s*loss|target|tgt|cancel|cost\s*to\s*cost)\b|खरीद|बेच|बुक|एग्जिट|कैंसल/i.test(
      text,
    );
  const hasOptionSpec = /\b(ce|pe|call|put)\b|कॉल|पुट/i.test(text);
  const commentaryWords =
    /\b(lag\s*raha|looks|view|bias|seems|might|may\s*go|bullish|bearish|resistance|support|mood)\b|लग\s*रहा|तेजी|मंदी/i.test(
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
 * Parses and validates Hindi (Devanagari & Romanized), English, and Hinglish trading commentary.
 * Maintains short-lived multi-turn conversation context and rejects stale, incomplete,
 * ambiguous, duplicate, and contradictory instructions.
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
  const isStale =
    !Number.isNaN(eventMs) && !Number.isNaN(refMs) && (refMs - eventMs) / 1000 > maxStaleSeconds;

  const isCorrection = isCorrectionPhrase(text);
  const recent = ctx.recentInstructions ?? [];
  const latestContext = recent.find((prev) => {
    const dt = Math.abs(eventMs - Date.parse(prev.timestampUtc)) / 1000;
    return dt <= 120 && (prev.index !== null || prev.strike !== null);
  });

  let index = detectIndex(text, null);
  let strike = extractStrike(text);
  let optionType = detectOptionType(text, isCorrection);
  let expiry = extractExplicitExpiry(text);
  let contextInherited = false;

  // Inherit conversation context only for recent follow-up turns or corrections
  if (latestContext && (!index || !strike || !optionType)) {
    if (!index && latestContext.index) {
      index = latestContext.index;
      contextInherited = true;
    }
    if (!strike && latestContext.strike && (isCorrection || /\b(ab|now|trigger|entry|buy|kharid)\b/i.test(text))) {
      strike = latestContext.strike;
      contextInherited = true;
    }
    if (!optionType && latestContext.optionType && (isCorrection || /\b(ab|now|trigger|entry|buy|kharid)\b/i.test(text))) {
      optionType = latestContext.optionType;
      contextInherited = true;
    }
    if (!expiry && latestContext.expiry) {
      expiry = latestContext.expiry;
    }
  }

  if (!index) {
    index = ctx.defaultIndex ?? null;
  }

  const exchange = resolveExchange(index);
  const { entryPremium, entryCondition } = extractEntryPriceAndCondition(text);
  const stopLoss = extractStopLoss(text);
  const targets = extractTargets(text);

  let action: ExtractedInstructionAction = 'COMMENTARY_ONLY';
  const rejectionReasons: string[] = [];

  if (/\b(cost\s*to\s*cost|breakeven|break\s*even|be\s*pe)\b|कॉस्ट\s*टू\s*कॉस्ट/i.test(text)) {
    action = 'MOVE_SL_BREAKEVEN';
  } else if (
    /\b(half\s*quantity\s*book|half\s*book|50%\s*book|partial\s*exit|partial\s*book|aadha\s*book)\b|आधा\s*(?:क्वांटिटी\s*)?बुक/i.test(
      text,
    )
  ) {
    action = 'PARTIAL_EXIT';
  } else if (/\b(cancel\s*pending|order\s*cancel|cancel\s*karo|cancel\s*order)\b|ऑर्डर\s*कैंसल|कैंसल\s*करो/i.test(text)) {
    action = 'CANCEL_ORDER';
  } else if (/\b(exit\s*all|sab\s*exit|full\s*exit|nikal\s*jao|close\s*position)\b|सब\s*एग्जिट|निकल\s*जाओ/i.test(text)) {
    action = 'EXIT';
  } else if (hasNegationOrWait(text)) {
    action = 'WAIT';
    rejectionReasons.push('Instruction contains negation or explicit wait directive.');
  } else if (/\b(modify\s*sl|sl\s*trail|trail\s*sl|sl\s*shift|sl\s*update)\b|एसएल\s*ट्रेल/i.test(text)) {
    action = 'MODIFY_SL';
  } else if (isPureMarketCommentary(text)) {
    action = 'COMMENTARY_ONLY';
    rejectionReasons.push('General market commentary is non-executable.');
  } else if (/\b(buy|kharid|le\s*lo|lena|enter|long)\b|खरीद|ले\s*लो/i.test(text)) {
    action = 'BUY';
  } else if (/\b(sell|short|bech)\b|बेच/i.test(text)) {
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
  } else if (isAmbiguousPhrase(text)) {
    validationStatus = 'AMBIGUOUS';
    rejectionReasons.push('Ambiguous instruction mentions conflicting or indecisive alternatives.');
  } else if (action === 'BUY' || action === 'SELL') {
    if (!index) rejectionReasons.push('Index (NIFTY 50 or SENSEX) not specified.');
    if (!strike) rejectionReasons.push('Option strike price missing.');
    if (!optionType) rejectionReasons.push('Option type (CE/PE) missing.');
    if (entryPremium === null) rejectionReasons.push('Entry premium/condition missing.');

    const duplicate = recent.find((prev) => {
      if (prev.validationStatus !== 'VALID') return false;
      const dt = Math.abs(eventMs - Date.parse(prev.timestampUtc)) / 1000;
      if (dt > 90) return false;
      return (
        prev.action === action &&
        prev.index === index &&
        prev.strike === strike &&
        prev.optionType === optionType &&
        prev.entryPremium === entryPremium
      );
    });

    const contradictory = !isCorrection
      ? recent.find((prev) => {
          if (prev.validationStatus !== 'VALID') return false;
          const dt = Math.abs(eventMs - Date.parse(prev.timestampUtc)) / 1000;
          if (dt > 180) return false;
          return (
            prev.index === index &&
            prev.optionType !== null &&
            optionType !== null &&
            prev.optionType !== optionType &&
            prev.action === 'BUY' &&
            action === 'BUY'
          );
        })
      : undefined;

    if (duplicate) {
      validationStatus = 'DUPLICATE';
      rejectionReasons.push(
        `Duplicate ${index ?? ''} ${strike ?? ''} ${optionType ?? ''} instruction already captured at ${duplicate.timestampIst}.`,
      );
    } else if (contradictory) {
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
    expiry,
    optionType,
    entryPremium,
    entryCondition,
    stopLoss,
    targets,
    holdingDurationExplicit: null,
    invalidationCondition:
      stopLoss !== null ? `Exit if option premium breaks below ${stopLoss}` : null,
    isCorrection,
    contextInherited,
    validationStatus,
    rejectionReasons,
    evidenceExcerpt: text,
    sourceType,
    isSimulated: event.isSimulated,
  };
}
