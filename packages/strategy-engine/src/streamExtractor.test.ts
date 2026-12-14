import { describe, expect, it } from 'vitest';
import { extractStructuredInstruction } from './streamExtractor.js';
import { TranscriptEvent } from '@liquidity-intelligence/shared-types';

function makeEvent(text: string, timestampUtc = '2026-12-14T04:15:00.000Z'): TranscriptEvent {
  return {
    eventId: 'e-1',
    sessionId: 's-1',
    timestampUtc,
    timestampIst: '09:45:00 IST',
    language: 'hinglish',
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

  it('extracts conditional Hinglish CE BUY instruction and flags missing index if omitted', () => {
    const outNoIndex = extractStructuredInstruction(
      makeEvent('26000 CE ko 80 ke upar buy karna'),
      { referenceTimeUtc: '2026-12-14T04:15:30.000Z' },
    );
    expect(outNoIndex.action).toBe('BUY');
    expect(outNoIndex.strike).toBe(26000);
    expect(outNoIndex.optionType).toBe('CE');
    expect(outNoIndex.entryPremium).toBe(80);
    expect(outNoIndex.entryCondition).toBe('ABOVE 80');
    expect(outNoIndex.validationStatus).toBe('INCOMPLETE');

    const outWithIndex = extractStructuredInstruction(
      makeEvent('Nifty 26000 CE ko 80 ke upar buy karna SL 62 target 110'),
      { referenceTimeUtc: '2026-12-14T04:15:30.000Z' },
    );
    expect(outWithIndex.validationStatus).toBe('VALID');
    expect(outWithIndex.index).toBe('NIFTY 50');
    expect(outWithIndex.exchange).toBe('NFO');
    expect(outWithIndex.stopLoss).toBe(62);
    expect(outWithIndex.targets).toEqual([110]);
  });

  it('blocks entry on Hinglish negation "Abhi entry mat lena"', () => {
    const out = extractStructuredInstruction(makeEvent('Abhi entry mat lena'), {
      referenceTimeUtc: '2026-12-14T04:15:30.000Z',
    });
    expect(out.action).toBe('WAIT');
    expect(out.validationStatus).toBe('REJECTED_NEGATION');
  });

  it('extracts partial exit and cost-to-cost breakeven proposals', () => {
    const partial = extractStructuredInstruction(makeEvent('Half quantity book karo'), {
      referenceTimeUtc: '2026-12-14T04:15:30.000Z',
    });
    expect(partial.action).toBe('PARTIAL_EXIT');
    expect(partial.validationStatus).toBe('VALID');

    const be = extractStructuredInstruction(makeEvent('SL cost to cost karo'), {
      referenceTimeUtc: '2026-12-14T04:15:30.000Z',
    });
    expect(be.action).toBe('MOVE_SL_BREAKEVEN');
    expect(be.validationStatus).toBe('VALID');
  });

  it('rejects stale transcript events', () => {
    const out = extractStructuredInstruction(
      makeEvent('Nifty 24450 CE ko 96 ke upar buy karna', '2026-12-14T04:00:00.000Z'),
      { referenceTimeUtc: '2026-12-14T04:10:00.000Z', maxStaleSeconds: 120 },
    );
    expect(out.validationStatus).toBe('STALE');
  });
});
