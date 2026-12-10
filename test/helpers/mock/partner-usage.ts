import type { MockAnswer, MockApi } from '../mock-api.js';

/**
 * Routes of the simulated API for the partner usage commands, in the shapes
 * of the API (UsageAccountView, PartnerMachineView, PartnerKeyView,
 * settlements, usage by account, catalog and partner wallet). Nothing here
 * carries an address, an SSH command or any part of a model key.
 */

export const USAGE_PARTNER = '0197a000-0000-7000-8000-0000000000f1';
/** Active, GPU and AI models, service IDs 52055 and 52056. */
export const USAGE_ACCOUNT = '0193b1c2-0000-7000-8000-00000000d001';
/** Suspended by the partner (GPU only, service 52070). */
export const USAGE_SUSPENDED = '0193b2c3-0000-7000-8000-00000000d002';
/** Suspended by BladeCP (AI only, service 52080). */
export const USAGE_BLADECP = '0193b3c4-0000-7000-8000-00000000d003';
/** Ended (GPU only, service 52090). */
export const USAGE_TERMINATED = '0193b4c5-0000-7000-8000-00000000d004';
export const USAGE_FLAVOR = '0193a0c2-0000-7000-8000-00000000e001';
export const USAGE_FLAVOR_2X = '0193a0c2-0000-7000-8000-00000000e002';

type Status = 'active' | 'suspended' | 'terminating' | 'terminated';

export interface MockCapability {
  status: Status;
  externalServiceId: string;
  resourceVersion: number;
  deleteAfter: string | null;
}

export interface MockUsageAccount {
  uuid: string;
  partnerUuid: string;
  status: Status;
  suspendedBy: 'partner' | 'bladecp' | null;
  currency: 'BRL' | 'USD' | 'EUR';
  resourceVersion: number;
  capabilities: { gpu: MockCapability | null; ai: MockCapability | null };
  ceiling: Record<string, unknown>;
  limits: {
    dailySpendCapMicros: number | null;
    monthlySpendCapMicros: number | null;
    maxConcurrentMachines: number | null;
    allowedFlavorUuids: string[] | null;
    allowedModels: string[] | null;
  };
  spend: { todayMicros: number; monthMicros: number };
  machines: { running: number; hibernated: number };
  keys: { active: number };
  createdAt: string;
  updatedAt: string;
  terminatedAt: string | null;
}

export interface UsageState {
  accounts: MockUsageAccount[];
  machines: Map<string, Record<string, unknown>[]>;
  keys: Map<string, Record<string, unknown>[]>;
  settlements: Record<string, unknown>[];
  wallet: Record<string, unknown>;
  entries: Record<string, unknown>[];
  ssoCount: number;
  /** The next PATCH answers 409 stale_resource_version, as if the account changed. */
  staleOnce: boolean;
}

const BLADECP_DAILY = 200_000_000;
const BLADECP_MONTHLY = 2_000_000_000;
const BLADECP_MACHINES = 4;
const NOW = '2026-12-09T18:00:00.000Z';

export function usageState(api: MockApi): UsageState {
  return api.state<UsageState>('partnerUsage', () => ({
    accounts: [],
    machines: new Map(),
    keys: new Map(),
    settlements: [],
    wallet: walletView(),
    entries: [],
    ssoCount: 0,
    staleOnce: false,
  }));
}

function capability(service: string, status: Status = 'active'): MockCapability {
  return { status, externalServiceId: service, resourceVersion: 1, deleteAfter: null };
}

function account(
  uuid: string,
  partial: Partial<MockUsageAccount> & Pick<MockUsageAccount, 'capabilities'>,
): MockUsageAccount {
  return {
    uuid,
    partnerUuid: USAGE_PARTNER,
    status: 'active',
    suspendedBy: null,
    currency: 'BRL',
    resourceVersion: 1,
    ceiling: {
      creditCents: 25_000,
      readAt: '2026-12-09T17:55:00.000Z',
      receivedAt: '2026-12-09T17:55:02.000Z',
      unsettledMicros: 12_400_000,
      reserveMicros: 1_464_000,
      inFlightMicros: 0,
      availableMicros: 236_136_000,
      state: 'ok',
      stateReason: null,
    },
    limits: {
      dailySpendCapMicros: null,
      monthlySpendCapMicros: null,
      maxConcurrentMachines: null,
      allowedFlavorUuids: null,
      allowedModels: null,
    },
    spend: { todayMicros: 9_870_000, monthMicros: 148_050_000 },
    machines: { running: 1, hibernated: 1 },
    keys: { active: 2 },
    createdAt: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-09T17:00:00.000Z',
    terminatedAt: null,
    ...partial,
  };
}

/** Four accounts (active, suspended by the partner, by BladeCP, ended) with machines and keys. */
export function seedUsage(api: MockApi): void {
  const state = usageState(api);
  state.accounts.push(
    account(USAGE_ACCOUNT, {
      capabilities: { gpu: capability('52055'), ai: capability('52056') },
      resourceVersion: 4,
    }),
    account(USAGE_SUSPENDED, {
      status: 'suspended',
      suspendedBy: 'partner',
      resourceVersion: 2,
      capabilities: { gpu: capability('52070', 'suspended'), ai: null },
      spend: { todayMicros: 0, monthMicros: 41_200_000 },
      machines: { running: 0, hibernated: 1 },
      keys: { active: 0 },
      ceiling: {
        creditCents: 0,
        readAt: '2026-12-09T17:55:00.000Z',
        receivedAt: '2026-12-09T17:55:01.000Z',
        unsettledMicros: 3_100_000,
        reserveMicros: 1_464_000,
        inFlightMicros: 0,
        availableMicros: -4_564_000,
        state: 'exhausted',
        stateReason: 'credit_exhausted',
      },
    }),
    account(USAGE_BLADECP, {
      status: 'suspended',
      suspendedBy: 'bladecp',
      currency: 'USD',
      capabilities: { gpu: null, ai: capability('52080', 'suspended') },
      spend: { todayMicros: 0, monthMicros: 2_310_000 },
      machines: { running: 0, hibernated: 0 },
      keys: { active: 0 },
    }),
    account(USAGE_TERMINATED, {
      status: 'terminated',
      capabilities: { gpu: capability('52090', 'terminated'), ai: null },
      spend: { todayMicros: 0, monthMicros: 0 },
      machines: { running: 0, hibernated: 0 },
      keys: { active: 0 },
      terminatedAt: '2026-12-05T10:00:00.000Z',
    }),
  );
  state.machines.set(USAGE_ACCOUNT, [
    {
      uuid: '0193d0e1-0000-7000-8000-00000000f001',
      name: 'train-01',
      state: 'running',
      gpuLabel: 'A100',
      gpuCount: 1,
      sale: { hourMicros: 9_870_000, hibernatedHourMicros: 61_000 },
      activeSince: '2026-12-09T08:00:00.000Z',
      hibernatedAt: null,
      hibernateReason: null,
      deleteAfter: null,
      monthSaleMicros: 118_440_000,
      createdAt: '2026-12-02T09:00:00.000Z',
    },
    {
      uuid: '0193d0e1-0000-7000-8000-00000000f002',
      name: 'infer-02',
      state: 'hibernated',
      gpuLabel: 'H100',
      gpuCount: 2,
      sale: { hourMicros: 31_200_000, hibernatedHourMicros: 122_000 },
      activeSince: null,
      hibernatedAt: '2026-12-08T22:00:00.000Z',
      hibernateReason: 'user',
      deleteAfter: null,
      monthSaleMicros: 29_610_000,
      createdAt: '2026-12-03T09:00:00.000Z',
    },
  ]);
  state.keys.set(USAGE_ACCOUNT, [
    {
      uuid: '0193e2f3-0000-7000-8000-00000000a101',
      name: 'chatbot',
      status: 'active',
      spendCapMicros: 50_000_000,
      currency: 'BRL',
      spentThisMonthMicros: 12_340_000,
      lastUsedAt: '2026-12-09T17:40:00.000Z',
      createdAt: '2026-12-01T12:10:00.000Z',
    },
    {
      uuid: '0193e2f3-0000-7000-8000-00000000a102',
      name: 'batch',
      status: 'capped',
      spendCapMicros: 5_000_000,
      currency: 'BRL',
      spentThisMonthMicros: 5_000_000,
      lastUsedAt: null,
      createdAt: '2026-12-04T12:10:00.000Z',
    },
  ]);
  state.settlements.push(
    settlement('stl_0193_0001', USAGE_ACCOUNT, '2026-12-09T15:00:00.000Z', 'pending', 1_010),
    settlement('stl_0193_0002', USAGE_ACCOUNT, '2026-12-09T16:00:00.000Z', 'pending', 993),
    settlement('stl_0193_0003', USAGE_SUSPENDED, '2026-12-08T10:00:00.000Z', 'partial', 310),
  );
  state.entries.push(
    entry(
      '0193f001-0000-7000-8000-000000000001',
      'usage',
      -8_410_000,
      2_491_590_000,
      'gpu',
      USAGE_ACCOUNT,
    ),
    entry(
      '0193f001-0000-7000-8000-000000000002',
      'usage',
      -1_210_000,
      2_490_380_000,
      'models',
      USAGE_ACCOUNT,
    ),
    entry('0193f001-0000-7000-8000-000000000003', 'top_up', 2_000_000_000, 2_500_000_000),
  );
}

function settlement(
  reference: string,
  accountUuid: string,
  hourStart: string,
  status: 'pending' | 'applied' | 'partial',
  cents: number,
): Record<string, unknown> {
  const hourEnd = new Date(Date.parse(hourStart) + 3_600_000).toISOString();
  return {
    uuid: `0193c0d0-0000-7000-8000-${reference
      .slice(-12)
      .replace(/[^0-9]/g, '0')
      .padStart(12, '0')}`,
    reference,
    usageAccountUuid: accountUuid,
    externalServiceIds: { gpu: accountUuid === USAGE_ACCOUNT ? '52055' : '52070', ai: null },
    hourStart,
    hourEnd,
    currency: 'BRL',
    saleMicros: cents * 10_000 + 3_200,
    breakdown: { gpuMicros: cents * 10_000, aiMicros: 3_200 },
    carryInMicros: 0,
    carryOutMicros: 3_200,
    amountCents: cents,
    final: false,
    status,
    appliedCents: status === 'pending' ? null : status === 'partial' ? cents - 100 : cents,
    shortfallCents: status === 'partial' ? 100 : null,
    confirmedAt: status === 'pending' ? null : hourEnd,
    createdAt: hourEnd,
  };
}

function entry(
  uuid: string,
  type: string,
  amountMicros: number,
  balanceAfterMicros: number,
  product?: 'gpu' | 'models',
  accountUuid?: string,
): Record<string, unknown> {
  return {
    uuid,
    type,
    amountMicros,
    balanceAfterMicros,
    details: product ? { product, usageAccountUuid: accountUuid } : { method: 'card' },
    createdAt: NOW,
  };
}

function walletView(): Record<string, unknown> {
  return {
    wallet: {
      uuid: '0193aa00-0000-7000-8000-000000000001',
      currency: 'BRL',
      status: 'active',
      availableMicros: 2_500_000_000,
      heldMicros: 42_000_000,
      frozenAt: null,
    },
    state: 'ok',
    notices: { firstMicros: 600_000_000, secondMicros: 150_000_000, source: 'hours' },
    burnMicrosPerHour: 25_000_000,
    hoursLeft: 100,
    spentTodayMicros: 310_000_000,
    spentThisMonthMicros: 4_100_000_000,
    topUpUrl: 'https://hub.bladecp.com/partner/usage/balance',
  };
}

function catalogView(currency: string): Record<string, unknown> {
  return {
    currency,
    updatedAt: NOW,
    partnerWalletCurrency: 'BRL',
    margin: {
      gpu: { mode: 'follow_direct', marginBps: null, effectiveFrom: '2026-12-01T00:00:00.000Z' },
      ai: { mode: 'percent', marginBps: 3000, effectiveFrom: '2026-12-09T19:00:00.000Z' },
    },
    gpu: {
      gate: { open: true },
      guaranteeDays: 30,
      noticeDays: 7,
      flavors: [
        {
          uuid: USAGE_FLAVOR,
          gpuLabel: 'A100',
          gpuCount: 1,
          vramGb: 80,
          vcpu: 28,
          ramGb: 120,
          diskGb: 100,
          country: 'CA',
          inStock: true,
          requiresAccess: false,
          wholesale: { hourMicros: 8_410_000, hibernatedHourMicros: 52_000 },
          direct: { hourMicros: 9_870_000, hibernatedHourMicros: 61_000 },
          sale: { hourMicros: 9_870_000, hibernatedHourMicros: 61_000 },
          marginBps: 1736,
          nextPrice: null,
        },
        {
          uuid: USAGE_FLAVOR_2X,
          gpuLabel: 'H100',
          gpuCount: 2,
          vramGb: 160,
          vcpu: 56,
          ramGb: 360,
          diskGb: 200,
          country: 'US',
          inStock: false,
          requiresAccess: true,
          wholesale: { hourMicros: 26_600_000, hibernatedHourMicros: 104_000 },
          direct: { hourMicros: 31_200_000, hibernatedHourMicros: 122_000 },
          sale: { hourMicros: 31_200_000, hibernatedHourMicros: 122_000 },
          marginBps: 1729,
          nextPrice: null,
        },
      ],
    },
    ai: {
      gate: { open: true },
      baseUrl: 'https://api.bladecp.com/api/v1/inference/v1',
      models: [
        {
          id: 'deepseek-v3.2',
          name: 'DeepSeek V3.2',
          author: 'DeepSeek',
          license: 'MIT',
          contextTokens: 131072,
          maxOutputTokens: 8192,
          capabilities: ['tools', 'json'],
          available: true,
          retiringDate: null,
          wholesale: { inputMicrosPerM: 1_210_000, outputMicrosPerM: 4_840_000 },
          direct: { inputMicrosPerM: 1_610_000, outputMicrosPerM: 6_450_000 },
          sale: { inputMicrosPerM: 1_573_000, outputMicrosPerM: 6_292_000 },
          marginBps: 3000,
        },
      ],
    },
    pendingChanges: [
      { kind: 'gpu_price', subject: USAGE_FLAVOR, effectiveFrom: '2026-12-12T00:00:00.000Z' },
    ],
  };
}

function usageView(accountView: MockUsageAccount, group: string): Record<string, unknown> {
  const rows =
    group === 'hour'
      ? [
          { period: '2026-12-09T15:00:00.000Z', gpu: 9_870_000, ai: 32_000 },
          { period: '2026-12-09T16:00:00.000Z', gpu: 9_870_000, ai: 61_000 },
        ]
      : [
          { period: '2026-12-08', gpu: 118_440_000, ai: 1_540_000 },
          { period: '2026-12-09', gpu: 29_610_000, ai: 460_000 },
        ];
  const full = rows.map((r) => ({
    period: r.period,
    gpuMicros: r.gpu,
    aiMicros: r.ai,
    totalMicros: r.gpu + r.ai,
    gpuHours: r.gpu / 9_870_000,
    aiInputTokens: 120_000,
    aiOutputTokens: 40_000,
    wholesaleMicros: Math.round((r.gpu + r.ai) * 0.85),
  }));
  const sum = (key: 'gpuMicros' | 'aiMicros' | 'totalMicros' | 'wholesaleMicros') =>
    full.reduce((total, r) => total + r[key], 0);
  return {
    currency: accountView.currency,
    wholesaleCurrency: 'BRL',
    group,
    rows: full,
    totals: {
      gpuMicros: sum('gpuMicros'),
      aiMicros: sum('aiMicros'),
      totalMicros: sum('totalMicros'),
      wholesaleMicros: sum('wholesaleMicros'),
    },
    debitedCents: 13_820,
    pendingCents: 2_003,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function usageError(status: number, code: string, message: string): MockAnswer {
  return { status, body: { error: true, code, message } };
}

const notFoundAccount = () => usageError(404, 'usage_account_not_found', 'Usage account not found');

function view(a: MockUsageAccount): Record<string, unknown> {
  const min = (bladecp: number, partner: number | null) =>
    partner === null ? bladecp : Math.min(bladecp, partner);
  return {
    ...a,
    effectiveLimits: {
      dailySpendCapMicros: min(BLADECP_DAILY, a.limits.dailySpendCapMicros),
      monthlySpendCapMicros: min(BLADECP_MONTHLY, a.limits.monthlySpendCapMicros),
      maxConcurrentMachines: min(BLADECP_MACHINES, a.limits.maxConcurrentMachines),
      multiGpu: false,
    },
  };
}

function live(a: MockUsageAccount): MockCapability[] {
  return [a.capabilities.gpu, a.capabilities.ai].filter(
    (c): c is MockCapability => c !== null && c.status !== 'terminated',
  );
}

/** The status of the account from its live capabilities. */
function derive(a: MockUsageAccount): void {
  const caps = live(a);
  if (caps.length === 0) a.status = 'terminated';
  else if (caps.some((c) => c.status === 'active')) a.status = 'active';
  else if (caps.every((c) => c.status === 'terminating')) a.status = 'terminating';
  else a.status = 'suspended';
  if (a.status === 'active') a.suspendedBy = null;
}

function targets(a: MockUsageAccount, which: unknown): MockCapability[] {
  if (which === 'gpu' || which === 'ai') {
    const cap = a.capabilities[which];
    return cap ? [cap] : [];
  }
  return live(a);
}

function transition(a: MockUsageAccount, which: unknown, to: Status, from: Status[]): MockAnswer {
  if (a.status === 'terminated') {
    return usageError(409, 'usage_account_terminated', 'Usage account terminated');
  }
  let changed = false;
  for (const cap of targets(a, which)) {
    if (from.includes(cap.status) && cap.status !== to) {
      cap.status = to;
      cap.resourceVersion += 1;
      cap.deleteAfter = to === 'terminating' ? '2026-12-16T18:00:00.000Z' : null;
      changed = true;
    }
  }
  if (changed) {
    a.resourceVersion += 1;
    derive(a);
  }
  return { status: 200, body: { data: view(a) } };
}

function patchLimits(state: UsageState, a: MockUsageAccount, body: unknown): MockAnswer {
  if (!isRecord(body) || !isRecord(body.limits)) {
    return usageError(400, 'invalid_request', 'Invalid request');
  }
  if (state.staleOnce) {
    state.staleOnce = false;
    return usageError(409, 'stale_resource_version', 'Resource version mismatch');
  }
  if (
    body.expectedResourceVersion !== undefined &&
    body.expectedResourceVersion !== a.resourceVersion
  ) {
    return usageError(409, 'stale_resource_version', 'Resource version mismatch');
  }
  const limits = body.limits;
  const flavors = limits.allowedFlavorUuids;
  if (Array.isArray(flavors) && flavors.some((f) => f !== USAGE_FLAVOR && f !== USAGE_FLAVOR_2X)) {
    return usageError(422, 'unknown_flavor', 'Unknown flavor');
  }
  const models = limits.allowedModels;
  if (Array.isArray(models) && models.some((m) => m !== 'deepseek-v3.2')) {
    return usageError(422, 'unknown_models', 'Unknown models');
  }
  for (const key of Object.keys(a.limits) as (keyof MockUsageAccount['limits'])[]) {
    if (key in limits) (a.limits as Record<string, unknown>)[key] = limits[key];
  }
  a.resourceVersion += 1;
  return { status: 200, body: { data: view(a) } };
}

function page<T>(items: T[], query: URLSearchParams, max: number) {
  const limit = Math.min(max, Number(query.get('limit') ?? 20) || 20);
  const current = Math.max(1, Number(query.get('page') ?? 1) || 1);
  const total = items.length;
  return {
    data: items.slice((current - 1) * limit, current * limit),
    meta: { page: current, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

export function install(api: MockApi): void {
  api.routes.push((request) => {
    const { method, path, query, body } = request;
    if (!path.startsWith('/customer/usage/')) return undefined;
    // The usage routes answer 404 to a key that is not a partner.
    if (!api.partner) return usageError(404, 'not_a_partner', 'Not a partner');
    const state = usageState(api);

    if (path === '/customer/usage/accounts' && method === 'GET') {
      let items = [...state.accounts].reverse();
      const status = query.get('status');
      if (status) items = items.filter((a) => a.status === status);
      const which = query.get('capability');
      if (which === 'gpu' || which === 'ai') items = items.filter((a) => a.capabilities[which]);
      const body = page(items.map(view), query, 100);
      return { status: 200, body };
    }
    const lookup = /^\/customer\/usage\/accounts\/by-external-service\/([^/]+)$/.exec(path);
    if (lookup && method === 'GET') {
      const service = decodeURIComponent(lookup[1]!);
      const found = state.accounts.find(
        (a) =>
          a.capabilities.gpu?.externalServiceId === service ||
          a.capabilities.ai?.externalServiceId === service,
      );
      return {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          data: found ? { found: true, account: view(found) } : { found: false, account: null },
        },
      };
    }
    if (path === '/customer/usage/settlements' && method === 'GET') {
      let items = [...state.settlements];
      // The API lists the pending ones when no status is sent.
      const status = query.get('status') || 'pending';
      if (!['pending', 'applied', 'partial'].includes(status)) {
        return usageError(422, 'invalid_status', 'invalid_status');
      }
      items = items.filter((s) => s.status === status);
      const accountUuid = query.get('usageAccountUuid');
      if (accountUuid) items = items.filter((s) => s.usageAccountUuid === accountUuid);
      const limit = Number(query.get('limit') ?? 100) || 100;
      return { status: 200, body: { data: items.slice(0, limit) } };
    }
    if (path === '/customer/usage/catalog' && method === 'GET') {
      // The currency is required: without it the API refuses it like an unknown one.
      const currency = query.get('currency') ?? '';
      if (!['BRL', 'USD', 'EUR'].includes(currency)) {
        return usageError(422, 'currency_not_allowed', 'Currency not allowed');
      }
      return { status: 200, body: { data: catalogView(currency) } };
    }
    if (path === '/customer/usage/wallet' && method === 'GET') {
      return { status: 200, body: { data: state.wallet } };
    }
    if (path === '/customer/usage/wallet/entries' && method === 'GET') {
      const filter = query.get('filter');
      const items = state.entries.filter((e) => {
        if (filter === 'topups') return e.type === 'top_up';
        if (filter === 'gpu' || filter === 'models') {
          return isRecord(e.details) && e.details.product === filter;
        }
        return true;
      });
      return { status: 200, body: page(items, query, 100) };
    }

    const match = /^\/customer\/usage\/accounts\/([^/]+)(?:\/([a-z-]+(?:\/[a-z-]+)?))?$/.exec(path);
    if (!match) return undefined;
    const id = decodeURIComponent(match[1]!);
    const action = match[2];
    const a = state.accounts.find((item) => item.uuid === id);
    if (!a) return notFoundAccount();
    const payload = isRecord(body) ? body : {};

    if (!action && method === 'GET') return { status: 200, body: { data: view(a) } };
    if (!action && method === 'PATCH') return patchLimits(state, a, body);
    if (!action && method === 'DELETE') {
      return transition(a, query.get('capability'), 'terminating', ['active', 'suspended']);
    }
    if (action === 'usage' && method === 'GET') {
      const from = query.get('from');
      const to = query.get('to');
      if (from && to && from > to) return usageError(422, 'invalid_period', 'invalid_period');
      const group = query.get('group') === 'hour' ? 'hour' : 'day';
      return { status: 200, body: { data: usageView(a, group) } };
    }
    if (action === 'gpu/instances' && method === 'GET') {
      return { status: 200, body: { data: state.machines.get(a.uuid) ?? [] } };
    }
    if (action === 'ai/keys' && method === 'GET') {
      return { status: 200, body: { data: state.keys.get(a.uuid) ?? [] } };
    }
    if (method !== 'POST') return undefined;
    if (action === 'suspend') {
      const answer = transition(a, payload.capability, 'suspended', ['active']);
      if (answer.status === 200 && a.status === 'suspended' && !a.suspendedBy) {
        a.suspendedBy = 'partner';
      }
      return answer;
    }
    if (action === 'reactivate') {
      if (a.suspendedBy === 'bladecp') {
        return usageError(409, 'suspended_by_bladecp', 'Suspended by BladeCP');
      }
      return transition(a, payload.capability, 'active', ['suspended', 'terminating']);
    }
    if (action === 'gpu/hibernate-all') {
      const running = (state.machines.get(a.uuid) ?? []).filter((m) => m.state === 'running');
      for (const m of running) m.state = 'hibernating';
      return { status: 202, body: { data: { hibernating: running.length } } };
    }
    if (action === 'sso-link') {
      const destination = payload.destination;
      if (destination !== 'gpu' && destination !== 'ai') {
        return usageError(400, 'invalid_request', 'destination is required');
      }
      const cap = a.capabilities[destination];
      if (a.status === 'terminated' || !cap || cap.status === 'terminated') {
        return usageError(409, 'usage_account_not_eligible', 'Not eligible');
      }
      state.ssoCount += 1;
      return {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
        body: {
          data: {
            url: `https://secure.bladecp.com/provision-link/pl${state.ssoCount}Xq8Lm3Vt7Rk2Nc5Bw9Hd4Fy1`,
          },
        },
      };
    }
    return undefined;
  });
}
