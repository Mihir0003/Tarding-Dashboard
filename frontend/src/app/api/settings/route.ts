import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  CapitalRiskSettingsSchema,
  CombinedStrategySettingsSchema,
  ExecutionModeSchema,
  IndicatorConfigSchema,
  StrategyModeSchema,
} from '@liquidity-intelligence/shared-types';
import { isLiveTradingKillSwitchActive } from '@/lib/server/auth';
import { requireAuthorizedRequest } from '@/lib/server/http';
import { appendAuditLog, getServerState, persistServerState } from '@/lib/server/store';

const UpdateSettingsSchema = z.object({
  executionMode: ExecutionModeSchema.optional(),
  strategyMode: StrategyModeSchema.optional(),
  emergencyKillSwitch: z.boolean().optional(),
  riskSettings: CapitalRiskSettingsSchema.optional(),
  strategySettings: CombinedStrategySettingsSchema.optional(),
  indicators: IndicatorConfigSchema.optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'settings-get');
  if ('error' in auth) return auth.error;

  const state = getServerState();
  return NextResponse.json({
    executionMode: state.executionMode,
    strategyMode: state.strategyMode,
    emergencyKillSwitch: state.emergencyKillSwitch,
    liveTradingEnvEnabled: !isLiveTradingKillSwitchActive(),
    riskSettings: state.riskSettings,
    strategySettings: state.strategySettings,
    indicators: state.indicators,
    auditLogs: state.auditLogs.slice(0, 30),
  });
}

export async function PUT(req: NextRequest) {
  const auth = await requireAuthorizedRequest(req, 'settings-put');
  if ('error' in auth) return auth.error;

  const body = await req.json().catch(() => ({}));
  const parsed = UpdateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const state = getServerState();
  if (parsed.data.executionMode === 'CONFIRMED_LIVE' && isLiveTradingKillSwitchActive()) {
    return NextResponse.json(
      {
        error:
          'Cannot switch to CONFIRMED_LIVE while LIVE_TRADING_ENABLED is false. Complete broker, static IP, and regulatory compliance checks first.',
      },
      { status: 403 },
    );
  }

  if (parsed.data.executionMode) state.executionMode = parsed.data.executionMode;
  if (parsed.data.strategyMode) state.strategyMode = parsed.data.strategyMode;
  if (parsed.data.emergencyKillSwitch !== undefined) {
    state.emergencyKillSwitch = parsed.data.emergencyKillSwitch;
    appendAuditLog(
      'SECURITY',
      `Emergency Kill Switch set to ${parsed.data.emergencyKillSwitch}`,
      auth.user.email,
    );
  }
  if (parsed.data.riskSettings) {
    state.riskSettings = { ...parsed.data.riskSettings, allowNakedOptionSelling: false };
    appendAuditLog('RISK', 'Updated capital and risk settings.', auth.user.email);
  }
  if (parsed.data.strategySettings) {
    state.strategySettings = parsed.data.strategySettings;
  }
  if (parsed.data.indicators) {
    state.indicators = parsed.data.indicators;
  }

  await persistServerState();

  return NextResponse.json({
    executionMode: state.executionMode,
    strategyMode: state.strategyMode,
    emergencyKillSwitch: state.emergencyKillSwitch,
    riskSettings: state.riskSettings,
    strategySettings: state.strategySettings,
    indicators: state.indicators,
  });
}
