import type { Json } from '../../../src/api.js';
import type { MockAnswer, MockApi, MockRequest } from '../mock-api.js';

// The balance (/customer/me/wallet) as the API answers it, and the gates
// every GPU, AI models and balance route shares: the read and write scopes,
// the switch of actions that spend money and the usage block.

export const READ_SCOPES = ['gpu:read', 'ai:read', 'wallet:read'];
export const WRITE_SCOPES = ['gpu:write', 'ai:write'];
export const TOP_UP_URL = 'https://hub.bladecp.com/billing/wallet';

export const WALLET = '0198a000-0000-7000-8000-000000000901';

export interface UsageAccess {
  /** The switch "allow actions that spend money" of the Hub. */
  spendEnabled: boolean;
  /** GPU and AI models usage blocked for the account by BladeCP. */
  blocked: boolean;
}

export function usageAccess(api: MockApi): UsageAccess {
  return api.state('usage-access', () => ({ spendEnabled: true, blocked: false }));
}

/** Gives the key in use the read scopes, and the write ones when asked. */
export function grantUsageScopes(api: MockApi, write = true): void {
  const wanted = [...READ_SCOPES, ...(write ? WRITE_SCOPES : [])];
  const others = api.me.scopes.filter((s) => !READ_SCOPES.includes(s) && !WRITE_SCOPES.includes(s));
  api.me = { ...api.me, scopes: [...others, ...wanted] };
}

/** The 403 the scope middleware of the API answers. */
export function missingScope(api: MockApi, scope: string): MockAnswer {
  return {
    status: 403,
    body: {
      error: true,
      code: 'insufficient_scope',
      message: `Missing scope ${scope}`,
      required_scopes: [scope],
      granted_scopes: api.me.scopes,
    },
  };
}

/** Scope, usage block and spend switch, in the order the API checks them. */
export function usageGate(
  api: MockApi,
  request: MockRequest,
  read: string,
  write: string,
): MockAnswer | undefined {
  const writing = request.method !== 'GET';
  const scope = writing ? write : read;
  if (!api.me.scopes.includes(scope)) return missingScope(api, scope);
  const access = usageAccess(api);
  if (access.blocked) {
    return {
      status: 403,
      body: {
        error: true,
        code: 'usage_access_blocked',
        message: 'GPU, AI models and balance are not available for this account.',
      },
    };
  }
  if (writing && !access.spendEnabled) {
    return {
      status: 403,
      body: {
        error: true,
        code: 'spend_actions_disabled',
        message:
          'Actions that spend money are turned off for this account. Turn them on in the BladeCP Hub, under API keys.',
        action: 'enable_in_hub',
      },
    };
  }
  return undefined;
}

export interface WalletData {
  /** null before the first top-up. */
  wallet: Json | null;
  summary: Json;
  entries: Json[];
}

export function walletState(api: MockApi): WalletData {
  return api.state('wallet', () => ({
    wallet: {
      uuid: WALLET,
      currency: 'BRL',
      status: 'active',
      availableMicros: 412_500_000,
      heldMicros: 9_870_000,
      lowBalanceThresholdMicros: 50_000_000,
      frozenAt: null,
      createdAt: '2026-11-20T10:00:00.000Z',
    },
    summary: {
      spentThisMonthMicros: 210_000_000,
      spentTodayMicros: 23_000_000,
      spentLast7DaysMicros: 118_000_000,
      burnMicrosPerHour: 9_870_000,
      models: { microsPerHour: 410_000, last24hMicros: 8_200_000 },
      holds: [
        {
          purpose: 'gpu_runtime',
          subjectType: 'gpu_instance',
          subjectId: '0198e100-0000-7000-8000-000000000101',
          label: 'gpu-01, A100',
          rateMicrosPerHour: 9_870_000,
          remainingMicros: 4_100_000,
          expiresAt: '2026-12-09T18:40:00.000Z',
        },
      ],
      openUsage: [
        {
          product: 'gpu',
          subjectType: 'gpu_instance',
          subjectId: '0198e100-0000-7000-8000-000000000101',
          amountMicros: 5_770_000,
          since: '2026-12-09T18:00:00.000Z',
        },
      ],
      autoTopUp: { enabled: true, thresholdMicros: 50_000_000, amountMicros: 200_000_000 },
      notices: [],
    },
    entries: seedEntries(),
  }));
}

function seedEntries(): Json[] {
  const entries: Json[] = [];
  let balance = 412_500_000;
  for (let i = 0; i < 24; i += 1) {
    const hour = String(23 - (i % 24)).padStart(2, '0');
    const day = String(9 - Math.floor(i / 12)).padStart(2, '0');
    const kind = i % 6;
    const entry: Json =
      i === 5
        ? {
            uuid: `0198b000-0000-7000-8000-${String(i).padStart(12, '0')}`,
            type: 'top_up',
            amountMicros: 200_000_000,
            balanceAfterMicros: balance,
            details: { method: 'pix' },
            createdAt: `2026-12-${day}T${hour}:05:00.000Z`,
          }
        : kind === 4
          ? {
              uuid: `0198b000-0000-7000-8000-${String(i).padStart(12, '0')}`,
              type: 'usage',
              amountMicros: -1_234_567,
              balanceAfterMicros: balance,
              details: { product: 'models', meter: 'tokens' },
              createdAt: `2026-12-${day}T${hour}:02:00.000Z`,
            }
          : {
              uuid: `0198b000-0000-7000-8000-${String(i).padStart(12, '0')}`,
              type: 'usage',
              amountMicros: -9_870_000,
              balanceAfterMicros: balance,
              details: {
                product: 'gpu',
                subject: 'gpu-01, A100',
                meter: 'runtime',
                period: `2026-12-${day}T${hour}:00:00.000Z`,
              },
              createdAt: `2026-12-${day}T${hour}:02:00.000Z`,
            };
    entry.currency = 'BRL';
    entries.push(entry);
    balance -= entry.amountMicros as number;
  }
  return entries;
}

const FILTERS: Record<string, (entry: Json) => boolean> = {
  topups: (e) => e.type === 'top_up',
  gpu: (e) => (e.details as Json).product === 'gpu',
  models: (e) => (e.details as Json).product === 'models',
};

/** Routes of the simulated API for the balance commands. */
export function install(api: MockApi): void {
  api.routes.push((request) => {
    if (request.path !== '/customer/me/wallet' && request.path !== '/customer/me/wallet/entries') {
      return undefined;
    }
    if (request.method !== 'GET') {
      return {
        status: 405,
        body: { error: true, code: 'method_not_allowed', message: 'Method not allowed' },
      };
    }
    const gate = usageGate(api, request, 'wallet:read', 'wallet:read');
    if (gate) return gate;
    const state = walletState(api);
    if (request.path === '/customer/me/wallet') {
      if (!state.wallet)
        return { status: 200, body: { data: { wallet: null, topUpUrl: TOP_UP_URL } } };
      return {
        status: 200,
        body: { data: { wallet: state.wallet, ...state.summary, topUpUrl: TOP_UP_URL } },
      };
    }
    const page = Math.max(1, Number(request.query.get('page') ?? 1) || 1);
    const limit = Math.min(100, Math.max(1, Number(request.query.get('limit') ?? 20) || 20));
    const filter = FILTERS[request.query.get('filter') ?? ''];
    const all = filter ? state.entries.filter(filter) : state.entries;
    return {
      status: 200,
      body: {
        data: all.slice((page - 1) * limit, page * limit),
        meta: {
          page,
          limit,
          total: all.length,
          totalPages: Math.max(1, Math.ceil(all.length / limit)),
        },
      },
    };
  });
}
