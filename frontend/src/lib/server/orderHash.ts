import crypto from 'node:crypto';

export function computeOrderApprovalHash(params: {
  brokerId: string;
  executionMode: string;
  side: string;
  tradingSymbol: string;
  quantity: number;
  orderType: string;
  limitPrice: number | null;
  stopLoss: number | null;
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(params))
    .digest('hex')
    .slice(0, 24);
}
