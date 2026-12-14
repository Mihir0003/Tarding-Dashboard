import { PineStrategyStatus } from '@liquidity-intelligence/shared-types';

export interface PineSourceRequirement {
  strategyKey: 'liquidity_hunter' | 'htf_sweep_cisd';
  displayName: string;
  author: string;
  expectedPath: string;
  status: PineStrategyStatus;
  message: string;
}

export function getPineStrategyRequirements(opts?: {
  hasLiquidityHunterSource?: boolean;
  hasHtfSweepCisdSource?: boolean;
}): Record<'liquidity_hunter' | 'htf_sweep_cisd', PineSourceRequirement> {
  const lhReady = Boolean(opts?.hasLiquidityHunterSource);
  const cisdReady = Boolean(opts?.hasHtfSweepCisdSource);

  return {
    liquidity_hunter: {
      strategyKey: 'liquidity_hunter',
      displayName: 'Liquidity Hunter | Clean Signals',
      author: 'ReubenMiles',
      expectedPath: 'strategies/pine/liquidity-hunter.pine',
      status: lhReady ? 'READY' : 'PENDING_PINE_SOURCE',
      message: lhReady
        ? 'Original Pine Script source verified.'
        : 'Original Pine Script source file strategies/pine/liquidity-hunter.pine is missing. Per project rules, exact strategy logic is withheld until the original source is provided.',
    },
    htf_sweep_cisd: {
      strategyKey: 'htf_sweep_cisd',
      displayName: 'HTF Sweep CISD Setups v1.7.1',
      author: 'WillyAlgoTrader',
      expectedPath: 'strategies/pine/htf-sweep-cisd.pine',
      status: cisdReady ? 'READY' : 'PENDING_PINE_SOURCE',
      message: cisdReady
        ? 'Original Pine Script source verified.'
        : 'Original Pine Script source file strategies/pine/htf-sweep-cisd.pine is missing. Per project rules, exact strategy logic is withheld until the original source is provided.',
    },
  };
}
