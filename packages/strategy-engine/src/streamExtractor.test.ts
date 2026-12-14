import { describe, expect, it } from 'vitest';
import { extractStructuredInstruction } from './streamExtractor.js';
import { ExtractedInstruction, TranscriptEvent } from '@liquidity-intelligence/shared-types';

function makeEvent(
  text: string,
  timestampUtc = '2026-12-14T04:15:00.000Z',
  id = 'e-1',
  language: 'hi' | 'en' | 'hinglish' = 'hinglish',
): TranscriptEvent {
  return {
    eventId: id,
    sessionId: 's-1',
    timestampUtc,
    timestampIst: '09:45:00 IST',
    language,
    text,
    sourceProvider: 'SIMULATED_STREAM_EVENTS',
    confidence: 0.95,
    isSimulated: true,
  };
}

describe('Hindi / English / Hinglish Stream Instruction Extractor', () => {
  it('treats general commentary as NON_EXECUTABLE_COMMENTARY', () => {
    const out = extractStructuredInstruction(makeEvent('Nifty bullish lag raha hai'), {
      referenceTimeUtc: '2026-12-14T04:15:30.000Z',
    });
    expect(out.action).toBe('COMMENTARY_ONLY');
    expect(out.validationStatus).toBe('NON_EXECUTABLE_COMMENTARY');
  });

  it('extracts conditional Hinglish CE BUY instruction and flags incomplete contract', () => {
    const outNoIndex = extractStructuredInstruction(
      makeEvent('26000 CE ko 80 ke upar buy karna'),
      { referenceTimeUtc: '2026-12-14T04:15:30.000Z' },
    );
    expect(outNoIndex.action).toBe('BUY');
    expect(outNoIndex.strike).toBe(26000);
    expect(outNoIndex.optionType).toBe('CE');
    expect(outNoIndex.entryPremium).toBe(80);
    expect(outNoIndex.validationStatus).toBe('INCOMPLETE');

    const outWithIndex = extractStructuredInstruction(
      makeEvent('Nifty 26000 CE ko 80 ke upar buy karna SL 62 target 110 17 Dec'),
      { referenceTimeUtc: '2026-12-14T04:15:30.000Z' },
    );
    expect(outWithIndex.validationStatus).toBe('VALID');
    expect(outWithIndex.index).toBe('NIFTY 50');
    expect(outWithIndex.exchange).toBe('NFO');
    expect(outWithIndex.expiry).toBe('17 Dec');
    expect(outWithIndex.stopLoss).toBe(62);
    expect(outWithIndex.targets).toEqual([110]);
  });

  it('supports Hindi Devanagari BUY, negation, partial exit, and breakeven', () => {
    const hindiBuy = extractStructuredInstruction(
      makeEvent(
        'निफ्टी 24450 कॉल 96 के ऊपर खरीदना एसएल 76 टारगेट 125',
        '2026-12-14T04:15:00.000Z',
        'hi-1',
        'hi',
      ),
      { referenceTimeUtc: '2026-12-14T04:15:30.000Z' },
    );
    expect(hindiBuy.action).toBe('BUY');
    expect(hindiBuy.index).toBe('NIFTY 50');
    expect(hindiBuy.strike).toBe(24450);
    expect(hindiBuy.optionType).toBe('CE');
    expect(hindiBuy.entryPremium).toBe(96);
    expect(hindiBuy.stopLoss).toBe(76);
    expect(hindiBuy.validationStatus).toBe('VALID');

    const hindiNeg = extractStructuredInstruction(
      makeEvent('अभी एंट्री मत लेना', '2026-12-14T04:15:00.000Z', 'hi-2', 'hi'),
      { referenceTimeUtc: '2026-12-14T04:15:30.000Z' },
    );
    expect(hindiNeg.validationStatus).toBe('REJECTED_NEGATION');

    const hindiPartial = extractStructuredInstruction(
      makeEvent('आधा क्वांटिटी बुक करो', '2026-12-14T04:15:00.000Z', 'hi-3', 'hi'),
      { referenceTimeUtc: '2026-12-14T04:15:30.000Z' },
    );
    expect(hindiPartial.action).toBe('PARTIAL_EXIT');
    expect(hindiPartial.validationStatus).toBe('VALID');

    const hindiBe = extractStructuredInstruction(
      makeEvent('एसएल कॉस्ट टू कॉस्ट करो', '2026-12-14T04:15:00.000Z', 'hi-4', 'hi'),
      { referenceTimeUtc: '2026-12-14T04:15:30.000Z' },
    );
    expect(hindiBe.action).toBe('MOVE_SL_BREAKEVEN');
    expect(hindiBe.validationStatus).toBe('VALID');
  });

  it('maintains multi-turn conversation context, handles corrections, and rejects duplicates/ambiguity/stale', () => {
    const turn1 = extractStructuredInstruction(
      makeEvent('Nifty 24450 CE watch karo', '2026-12-14T04:15:00.000Z', 'c-1'),
      { referenceTimeUtc: '2026-12-14T04:15:20.000Z' },
    );
    const turn2 = extractStructuredInstruction(
      makeEvent('Ab 96 ke upar buy karna SL 76', '2026-12-14T04:15:30.000Z', 'c-2'),
      {
        referenceTimeUtc: '2026-12-14T04:15:40.000Z',
        recentInstructions: [turn1],
      },
    );
    expect(turn2.contextInherited).toBe(true);
    expect(turn2.index).toBe('NIFTY 50');
    expect(turn2.strike).toBe(24450);
    expect(turn2.optionType).toBe('CE');
    expect(turn2.validationStatus).toBe('VALID');

    // Duplicate repeated instruction within 90s
    const dup = extractStructuredInstruction(
      makeEvent('Nifty 24450 CE 96 ke upar buy karna', '2026-12-14T04:15:50.000Z', 'c-3'),
      {
        referenceTimeUtc: '2026-12-14T04:16:00.000Z',
        recentInstructions: [turn2],
      },
    );
    expect(dup.validationStatus).toBe('DUPLICATE');

    // Correction overrides strike without contradictory block
    const correction = extractStructuredInstruction(
      makeEvent(
        'Sorry 24450 CE nahi, Nifty 24500 PE ko 82 ke upar buy karna SL 65',
        '2026-12-14T04:16:10.000Z',
        'c-4',
      ),
      {
        referenceTimeUtc: '2026-12-14T04:16:20.000Z',
        recentInstructions: [turn2],
      },
    );
    expect(correction.isCorrection).toBe(true);
    expect(correction.strike).toBe(24500);
    expect(correction.optionType).toBe('PE');
    expect(correction.validationStatus).toBe('VALID');

    // Ambiguous instruction
    const ambig = extractStructuredInstruction(
      makeEvent('Nifty 24450 CE or PE maybe 90 pe buy', '2026-12-14T04:16:30.000Z', 'c-5'),
      { referenceTimeUtc: '2026-12-14T04:16:40.000Z' },
    );
    expect(ambig.validationStatus).toBe('AMBIGUOUS');

    // Stale delayed signal
    const stale = extractStructuredInstruction(
      makeEvent('Nifty 24450 CE ko 96 ke upar buy karna', '2026-12-14T04:00:00.000Z', 'c-6'),
      { referenceTimeUtc: '2026-12-14T04:10:00.000Z', maxStaleSeconds: 120 },
    );
    expect(stale.validationStatus).toBe('STALE');
  });

  it('rejects contradictory directional calls within 180s', () => {
    const recentCe: ExtractedInstruction = extractStructuredInstruction(
      makeEvent('Nifty 24450 CE ko 96 ke upar buy karna', '2026-12-14T04:15:00.000Z', 'x-1'),
      { referenceTimeUtc: '2026-12-14T04:15:10.000Z' },
    );
    const conflictingPe = extractStructuredInstruction(
      makeEvent('Nifty 24450 PE ko 92 ke upar buy karna', '2026-12-14T04:15:30.000Z', 'x-2'),
      {
        referenceTimeUtc: '2026-12-14T04:15:40.000Z',
        recentInstructions: [recentCe],
      },
    );
    expect(conflictingPe.validationStatus).toBe('CONTRADICTORY');
  });
});
