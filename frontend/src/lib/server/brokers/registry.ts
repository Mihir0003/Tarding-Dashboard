import { BrokerId, OrderTicket } from '@liquidity-intelligence/shared-types';
import { isLiveTradingKillSwitchActive } from '../auth';
import { getIndianMarketSessionInfo } from '../marketSession';
import { getServerState } from '../store';
import { AngelOneBrokerAdapter } from './angelOne';
import { isBrokerStatusConnected } from './credentialVault';
import { GrowwBrokerAdapter } from './groww';
import { MockBrokerAdapter } from './mock';
import { BrokerComplianceChecklist, IBrokerAdapter } from './types';

export function getBrokerAdapter(brokerId: BrokerId): IBrokerAdapter {
  switch (brokerId) {
    case 'groww':
      return new GrowwBrokerAdapter();
    case 'angel_one':
      return new AngelOneBrokerAdapter();
    case 'mock':
    default:
      return new MockBrokerAdapter();
  }
}

export async function evaluateLiveComplianceChecklist(params: {
  brokerId: BrokerId;
  order?: OrderTicket;
}): Promise<BrokerComplianceChecklist> {
  const adapter = getBrokerAdapter(params.brokerId);
  const status = await adapter.getStatus();
  const session = getIndianMarketSessionInfo();
  const state = getServerState();

  const brokerAuthorized = params.brokerId !== 'mock' && isBrokerStatusConnected(status.status);
  const staticIpSatisfied = !status.staticIpRequired || status.staticIpConfigured;
  const marketSessionValid = session.isTradingWindowOpen;
  const instrumentVerified = params.order ? params.order.checks.instrumentVerified : true;
  const availableFundsVerified =
    params.brokerId === 'mock' || status.availableFundsInr > 0;
  const riskLimitsPassed = params.order ? params.order.checks.riskApproved : true;
  const dailyLossLimitOk = params.order ? params.order.checks.dailyLossOk : true;
  const quoteFresh = params.order ? params.order.checks.quoteFresh : true;
  const explicitOrderApproved = params.order ? params.order.checks.explicitApproved : false;
  const liveKillSwitchUnlocked = !isLiveTradingKillSwitchActive() && !state.emergencyKillSwitch;

  const blockers: string[] = [];
  if (!liveKillSwitchUnlocked) blockers.push('LIVE_TRADING_ENABLED=false or Emergency Kill Switch active.');
  if (!brokerAuthorized) blockers.push(`Broker ${params.brokerId} is not authenticated.`);
  if (!staticIpSatisfied) blockers.push('Mandatory SEBI static IP is not configured/whitelisted.');
  if (!marketSessionValid) blockers.push(`Indian F&O session is currently ${session.phase}.`);
  if (!availableFundsVerified) blockers.push('Broker available funds not verified (> ₹0 required).');
  if (!riskLimitsPassed) blockers.push('Order fails capital/risk sizing limits.');

  return {
    brokerAuthorized,
    staticIpSatisfied,
    marketSessionValid,
    instrumentVerified,
    availableFundsVerified,
    riskLimitsPassed,
    dailyLossLimitOk,
    quoteFresh,
    explicitOrderApproved,
    liveKillSwitchUnlocked,
    allPassed:
      brokerAuthorized &&
      staticIpSatisfied &&
      marketSessionValid &&
      instrumentVerified &&
      availableFundsVerified &&
      riskLimitsPassed &&
      dailyLossLimitOk &&
      quoteFresh &&
      explicitOrderApproved &&
      liveKillSwitchUnlocked,
    blockers,
  };
}
