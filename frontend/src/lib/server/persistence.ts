import fs from 'node:fs';
import path from 'node:path';

/**
 * In-process async mutex ensuring concurrent order previews/confirmations and
 * risk checks execute sequentially per key (prevents race-condition double spends).
 */
const mutexQueues = new Map<string, Promise<unknown>>();

export async function withConcurrencyLock<T>(
  lockKey: string,
  fn: () => Promise<T>,
): Promise<T> {
  const prev = mutexQueues.get(lockKey) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  mutexQueues.set(
    lockKey,
    prev.then(() => current),
  );

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (mutexQueues.get(lockKey) === current) {
      mutexQueues.delete(lockKey);
    }
  }
}

export interface SupabaseConfig {
  url: string;
  serviceRoleKey: string;
}

export function getServerSupabaseConfig(): SupabaseConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) return null;
  return { url: url.replace(/\/$/, ''), serviceRoleKey: key };
}

/**
 * Server-side only Supabase REST upsert/query helper.
 * Never exposed to client bundles; uses SUPABASE_SERVICE_ROLE_KEY strictly on server.
 */
export async function supabaseServerRest<T = unknown>(
  tablePath: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    prefer?: string;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const cfg = getServerSupabaseConfig();
  if (!cfg) {
    return {
      ok: false,
      status: 503,
      data: null,
      error: 'Supabase server credentials not configured.',
    };
  }
  const fetchFn = options.fetchImpl ?? fetch;
  try {
    const headers: Record<string, string> = {
      apikey: cfg.serviceRoleKey,
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      'Content-Type': 'application/json',
    };
    if (options.prefer) headers.Prefer = options.prefer;

    const res = await fetchFn(`${cfg.url}/rest/v1/${tablePath}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      return { ok: false, status: res.status, data: null, error: errText || `HTTP ${res.status}` };
    }
    const text = await res.text();
    const parsed = text ? (JSON.parse(text) as T) : null;
    return { ok: true, status: res.status, data: parsed };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      data: null,
      error: err instanceof Error ? err.message : 'Supabase REST error',
    };
  }
}

/**
 * Local durable JSON checkpoint used when Supabase is unconfigured so server restarts
 * preserve paper trades, risk settings, journal, stream events, and audit logs.
 */
export function getLocalPersistencePath(): string {
  return process.env.LI_LOCAL_STATE_FILE || path.join('/tmp', 'liquidity_intelligence_state.json');
}

export function writeDurableSnapshot(snapshot: Record<string, unknown>): void {
  try {
    const file = getLocalPersistencePath();
    const tmpFile = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(snapshot), 'utf-8');
    fs.renameSync(tmpFile, file);
  } catch {
    // Best-effort in serverless read-only environments
  }
}

export function readDurableSnapshot(): Record<string, unknown> | null {
  try {
    const file = getLocalPersistencePath();
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf-8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}
