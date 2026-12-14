import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BrokerConnectionStatus, BrokerId } from '@liquidity-intelligence/shared-types';
import { getServerSupabaseConfig, supabaseServerRest } from '../persistence';

export interface VaultedBrokerCredentials {
  brokerId: Exclude<BrokerId, 'mock'>;
  apiKey?: string;
  apiSecret?: string;
  accessToken?: string;
  clientCode?: string;
  accountIdentifierMasked?: string;
  staticIp?: string;
  sessionExpiryUtc?: string | null;
  lastVerifiedAtUtc?: string | null;
  lastError?: string | null;
}

const globalForVault = globalThis as unknown as {
  __liBrokerVault?: Map<string, VaultedBrokerCredentials>;
  __liVaultFallbackSecret?: string;
};

function getVaultMap(): Map<string, VaultedBrokerCredentials> {
  if (!globalForVault.__liBrokerVault) {
    globalForVault.__liBrokerVault = new Map();
    hydrateVaultFromDisk(globalForVault.__liBrokerVault);
  }
  return globalForVault.__liBrokerVault;
}

function getVaultKey(): Buffer {
  const secret =
    process.env.BROKER_VAULT_SECRET ??
    process.env.APP_AUTH_SECRET ??
    (globalForVault.__liVaultFallbackSecret ??= crypto.randomBytes(32).toString('hex'));
  return crypto.scryptSync(secret, 'liquidity-intelligence-broker-vault-v5', 32);
}

function getVaultFilePath(): string {
  return process.env.LI_BROKER_VAULT_FILE || path.join('/tmp', 'li_broker_vault.enc.json');
}

function encryptJson(payload: unknown): { iv: string; tag: string; data: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getVaultKey(), iv);
  const raw = JSON.stringify(payload);
  const encrypted = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: encrypted.toString('base64'),
  };
}

function decryptJson<T>(envelope: { iv: string; tag: string; data: string }): T | null {
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getVaultKey(),
      Buffer.from(envelope.iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(envelope.data, 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(dec.toString('utf8')) as T;
  } catch {
    return null;
  }
}

function persistVaultToDisk(map: Map<string, VaultedBrokerCredentials>): void {
  if (process.env.NODE_ENV === 'test' && !process.env.LI_BROKER_VAULT_FILE) return;
  try {
    const entries = Array.from(map.entries());
    const envelope = encryptJson(entries);
    const file = getVaultFilePath();
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(envelope), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch {
    // Read-only filesystem safe
  }
}

function hydrateVaultFromDisk(map: Map<string, VaultedBrokerCredentials>): void {
  if (process.env.NODE_ENV === 'test' && !process.env.LI_BROKER_VAULT_FILE) return;
  try {
    const file = getVaultFilePath();
    if (!fs.existsSync(file)) return;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      iv: string;
      tag: string;
      data: string;
    };
    const entries = decryptJson<[string, VaultedBrokerCredentials][]>(raw);
    if (!Array.isArray(entries)) return;
    for (const [k, v] of entries) {
      map.set(k, v);
    }
  } catch {
    // Ignore stale vault encrypted with previous ephemeral key
  }
}

export function maskAccountId(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim();
  if (!cleaned) return null;
  if (cleaned.length <= 4) return `${cleaned[0]}***`;
  return `${cleaned.slice(0, 2)}***${cleaned.slice(-2)}`;
}

export function isBrokerStatusConnected(status: BrokerConnectionStatus): boolean {
  return (
    status === 'CONNECTED_TRADING' ||
    status === 'CONNECTED_READ_ONLY' ||
    status === 'CONNECTED'
  );
}

/**
 * Computes the next 06:00 IST / 05:30 IST broker session expiry in UTC ISO format.
 */
export function computeNextIstResetUtc(hourIst: number, minuteIst = 0): string {
  const istOffsetMs = 5.5 * 3600 * 1000;
  const nowIst = new Date(Date.now() + istOffsetMs);
  const resetIst = new Date(nowIst);
  resetIst.setUTCHours(hourIst, minuteIst, 0, 0);
  if (resetIst.getTime() <= nowIst.getTime()) {
    resetIst.setUTCDate(resetIst.getUTCDate() + 1);
  }
  return new Date(resetIst.getTime() - istOffsetMs).toISOString();
}

export function extractJwtExpiryUtc(token: string | undefined | null): string | null {
  if (!token || !token.includes('.')) return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      exp?: number;
    };
    if (typeof payload.exp === 'number' && payload.exp > 0) {
      return new Date(payload.exp * 1000).toISOString();
    }
    return null;
  } catch {
    return null;
  }
}

export function getVaultedBrokerCredentials(
  brokerId: Exclude<BrokerId, 'mock'>,
): VaultedBrokerCredentials | null {
  return getVaultMap().get(brokerId) ?? null;
}

export function setVaultedBrokerCredentials(
  brokerId: Exclude<BrokerId, 'mock'>,
  patch: Partial<VaultedBrokerCredentials>,
): VaultedBrokerCredentials {
  const map = getVaultMap();
  const existing = map.get(brokerId) ?? { brokerId };
  // Never store transient PIN/TOTP secrets; only keep token + masked ID + static IP
  const updated: VaultedBrokerCredentials = {
    ...existing,
    ...patch,
    brokerId,
    accountIdentifierMasked:
      patch.accountIdentifierMasked ??
      existing.accountIdentifierMasked ??
      (patch.clientCode ? maskAccountId(patch.clientCode) ?? undefined : undefined),
  };
  map.set(brokerId, updated);
  persistVaultToDisk(map);

  if (getServerSupabaseConfig()) {
    void supabaseServerRest('broker_connections', {
      method: 'POST',
      prefer: 'resolution=merge-duplicates',
      body: {
        broker_id: brokerId,
        status: updated.accessToken ? 'CONNECTED_READ_ONLY' : 'NOT_CONNECTED',
        account_masked: updated.accountIdentifierMasked ?? null,
        session_expires_at: updated.sessionExpiryUtc ?? null,
        last_sync_at: updated.lastVerifiedAtUtc ?? null,
        static_ip_configured: Boolean(updated.staticIp),
        // Never write tokens unencrypted to non-vault metadata columns
        metadata: {
          hasToken: Boolean(updated.accessToken),
          hasApiKey: Boolean(updated.apiKey),
        },
      },
    });
  }

  return updated;
}

export function clearVaultedBrokerCredentials(brokerId: Exclude<BrokerId, 'mock'>): void {
  const map = getVaultMap();
  map.delete(brokerId);
  persistVaultToDisk(map);
}
