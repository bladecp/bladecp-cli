// `bladecp partner usage ...`: the GPU and AI models accounts a partner sells
// to its customers. The partner reads the accounts, their
// limits, spend, machines and model keys, suspends, reactivates and ends
// them, opens the customer's Panel with a one-time link, and reads the
// settlements, its catalog and its own balance. Creating an account and
// debiting the credit are flows of the BladeCP WHMCS module, reachable through
// `bladecp api`. A partner never sees an address, an SSH command or any part
// of a key of its customers: the API does not send them and nothing here asks.

import { randomUUID } from 'node:crypto';

import type { OperationId } from '../api/operations.js';
import {
  type BladecpApi,
  dataList,
  dataObject,
  invalidResponse,
  isRecord,
  type Json,
} from '../api.js';
import type { OptionValues } from '../args.js';
import type { Ctx } from '../context.js';
import { ExitCode } from '../errors.js';
import { formatDate, MICROS_PER_UNIT, shortIds, type Tone } from '../format.js';
import type { MessageKey } from '../i18n/index.js';
import { isIdPrefix, resolveId } from '../ids.js';
import { safeText } from '../sanitize.js';
import {
  type Column,
  type DetailRow,
  type Next,
  showDetail,
  showDone,
  showList,
  showOnce,
  statusColumn,
} from '../ui/views.js';
import {
  confirmAction,
  emitData,
  type Handler,
  type Handlers,
  optFlag,
  optList,
  optString,
  partnerOnly,
  signedInApi,
  usageError,
} from './common.js';
import {
  amountOption,
  count,
  dayText,
  minutesText,
  money,
  num,
  rangeOption,
  record,
  records,
  text,
  word,
} from './usage-common.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL = /[\u0000-\u001f\u007f]/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Credit and settlements come in whole cents from the API; 1 cent = 10,000 micros. */
const MICROS_PER_CENT = MICROS_PER_UNIT / 100;

const CAPABILITIES = ['gpu', 'ai'] as const;
const REASONS = ['non_payment', 'partner_request', 'abuse', 'other'] as const;
const ACCOUNT_STATUSES = ['active', 'suspended', 'terminating', 'terminated'] as const;
const SETTLEMENT_STATUSES = ['pending', 'applied', 'partial'] as const;
const FILTERS = ['topups', 'gpu', 'models'] as const;

const STATUS: Record<string, MessageKey> = {
  active: 'partnerUsage.status.active',
  suspended: 'partnerUsage.status.suspended',
  terminating: 'partnerUsage.status.terminating',
  terminated: 'partnerUsage.status.terminated',
};
const CEILING: Record<string, MessageKey> = {
  unknown: 'partnerUsage.ceiling.unknown',
  ok: 'partnerUsage.ceiling.ok',
  low: 'partnerUsage.ceiling.low',
  exhausted: 'partnerUsage.ceiling.exhausted',
  stale: 'partnerUsage.ceiling.stale',
};
const CAPABILITY: Record<string, MessageKey> = {
  gpu: 'partnerUsage.capability.gpu',
  ai: 'partnerUsage.capability.ai',
};
const MACHINE_STATE: Record<string, MessageKey> = {
  requested: 'gpu.state.requested',
  provisioning: 'gpu.state.provisioning',
  booting: 'gpu.state.booting',
  running: 'gpu.state.running',
  rebooting: 'gpu.state.rebooting',
  hibernating: 'gpu.state.hibernating',
  hibernated: 'gpu.state.hibernated',
  restoring: 'gpu.state.restoring',
  deleting: 'gpu.state.deleting',
  deleted: 'gpu.state.deleted',
  failed: 'gpu.state.failed',
  degraded: 'gpu.state.degraded',
  lost: 'gpu.state.lost',
  provider_suspended: 'gpu.state.providerSuspended',
};
const KEY_STATUS: Record<string, MessageKey> = {
  active: 'partnerUsage.keyStatus.active',
  capped: 'partnerUsage.keyStatus.capped',
  expired: 'partnerUsage.keyStatus.expired',
  blocked: 'partnerUsage.keyStatus.blocked',
};
const SETTLEMENT_STATUS: Record<string, MessageKey> = {
  pending: 'partnerUsage.settlement.pending',
  applied: 'partnerUsage.settlement.applied',
  partial: 'partnerUsage.settlement.partial',
};
const WALLET_STATE: Record<string, MessageKey> = {
  none: 'partnerUsage.wallet.none',
  ok: 'partnerUsage.wallet.ok',
  low_first: 'partnerUsage.wallet.lowFirst',
  low_second: 'partnerUsage.wallet.lowSecond',
  depleted: 'partnerUsage.wallet.depleted',
  frozen: 'partnerUsage.wallet.frozen',
};
const ENTRY_TYPES: Record<string, MessageKey> = {
  top_up: 'balance.type.topUp',
  usage: 'balance.type.usage',
  refund: 'balance.type.refund',
  chargeback: 'balance.type.chargeback',
  adjustment: 'balance.type.adjustment',
};

function accountTone(status: unknown): Tone {
  if (status === 'active') return 'ok';
  if (status === 'terminated') return 'faint';
  if (status === 'terminating') return 'err';
  return 'warn';
}

function ceilingTone(state: unknown): Tone {
  if (state === 'ok') return 'ok';
  if (state === 'exhausted') return 'err';
  return 'warn';
}

function machineTone(state: unknown): Tone {
  if (state === 'running') return 'ok';
  if (state === 'hibernated') return 'violet';
  if (state === 'deleted' || state === 'deleting') return 'faint';
  if (state === 'failed' || state === 'lost' || state === 'provider_suspended') return 'err';
  return 'warn';
}

// ------------------------------------------------------------- arguments

function oneOf<T extends string>(
  values: OptionValues,
  name: 'capability' | 'reason' | 'status' | 'by' | 'filter',
  allowed: readonly T[],
  key: MessageKey,
): T | undefined {
  const raw = optString(values, name);
  if (raw === undefined) return undefined;
  const value = raw.trim().toLowerCase().replace(/-/g, '_');
  if ((allowed as readonly string[]).includes(value)) return value as T;
  throw usageError(key, { value: raw, allowed: allowed.join(', ') });
}

function capabilityOption(values: OptionValues): 'gpu' | 'ai' | undefined {
  return oneOf(values, 'capability', CAPABILITIES, 'partnerUsage.error.capability');
}

/** The partner's own service ID: opaque, kept exactly as given. */
function externalIdArg(value: string): string {
  if (value.trim() === '' || value.length > 191 || CONTROL.test(value)) {
    throw usageError('partnerUsage.error.externalId');
  }
  return value;
}

function dateOption(values: OptionValues, name: 'from' | 'to'): string | undefined {
  const raw = optString(values, name)?.trim();
  if (raw === undefined) return undefined;
  if (!DATE.test(raw) || Number.isNaN(Date.parse(`${raw}T00:00:00Z`))) {
    throw usageError('partnerUsage.error.date', { option: `--${name}`, value: raw });
  }
  return raw;
}

/** A usage account ID: the whole UUID, or its first characters (at least 4). */
async function accountId(api: BladecpApi, value: string): Promise<string> {
  const trimmed = value.trim();
  if (UUID.test(trimmed)) return trimmed.toLowerCase();
  if (!isIdPrefix(trimmed)) throw usageError('partnerUsage.error.accountId', { value });
  return resolveId(trimmed, async () => {
    const all: Json[] = [];
    // Accounts are listed 100 at a time; five pages are enough to find a prefix.
    for (let page = 1; page <= 5; page += 1) {
      const body = await partnerOnly(api, () =>
        api.request<Json>('getUsageAccounts', { query: { page, limit: 100 } }),
      );
      all.push(...dataList(body).map(checkAccount));
      if (page >= (num(record(body.meta).totalPages) ?? 1)) break;
    }
    return all as { uuid: string }[];
  });
}

// ------------------------------------------------------------- answers

function checkAccount(value: unknown): Json {
  if (!isRecord(value) || typeof value.uuid !== 'string' || typeof value.status !== 'string') {
    throw invalidResponse();
  }
  return value;
}

async function readAccount(api: BladecpApi, uuid: string): Promise<Json> {
  return checkAccount(
    dataObject(
      await partnerOnly(api, () =>
        api.request('getUsageAccountsByUsageAccountUuid', { params: { usageAccountUuid: uuid } }),
      ),
    ),
  );
}

/** Whole cents of the WHMCS credit, in the currency of the account. */
function cents(ctx: Ctx, value: unknown, currency: unknown): string {
  const n = num(value);
  return n === undefined ? '-' : money(ctx, n * MICROS_PER_CENT, currency);
}

function capabilityText(ctx: Ctx, account: Json, name: 'gpu' | 'ai'): string {
  const t = ctx.out.t;
  const capability = record(record(account.capabilities)[name]);
  const status = text(capability.status);
  if (!status) return t('partnerUsage.capabilityOff');
  const service = text(capability.externalServiceId);
  const state = word(STATUS, ctx, status);
  const line = service ? t('partnerUsage.capabilityService', { status: state, service }) : state;
  const deleteAfter = text(capability.deleteAfter);
  return deleteAfter
    ? `${line} · ${t('partnerUsage.deleteAfter', { date: formatDate(deleteAfter, ctx.lang) })}`
    : line;
}

function capabilitiesShort(ctx: Ctx, account: Json): string {
  const caps = record(account.capabilities);
  const live = CAPABILITIES.filter((name) => text(record(caps[name]).status));
  return live.length === 0 ? '-' : live.map((name) => word(CAPABILITY, ctx, name)).join(' + ');
}

function capOrNone(ctx: Ctx, value: unknown, currency: unknown): string {
  return num(value) === undefined ? ctx.out.t('partnerUsage.none') : money(ctx, value, currency);
}

function listOrAll(ctx: Ctx, value: unknown): string {
  return Array.isArray(value)
    ? value.map((v) => safeText(String(v))).join(', ') || ctx.out.t('partnerUsage.noneAllowed')
    : ctx.out.t('partnerUsage.all');
}

function showAccount(ctx: Ctx, account: Json, extra: { notes?: string[] } = {}): void {
  const t = ctx.out.t;
  const id = account.uuid as string;
  const code = account.currency;
  const ceiling = record(account.ceiling);
  const limits = record(account.effectiveLimits);
  const mine = record(account.limits);
  const spend = record(account.spend);
  const machines = record(account.machines);
  const keys = record(account.keys);
  const status = account.status as string;
  const rows: DetailRow[] = [
    [t('label.id'), id],
    [t('partnerUsage.label.currency'), text(code) ?? '-'],
    [t('partnerUsage.capability.gpu'), capabilityText(ctx, account, 'gpu')],
    [t('partnerUsage.capability.ai'), capabilityText(ctx, account, 'ai')],
    [t('partnerUsage.label.spentToday'), money(ctx, spend.todayMicros, code)],
    [t('partnerUsage.label.spentMonth'), money(ctx, spend.monthMicros, code)],
    [
      t('partnerUsage.label.machines'),
      t('partnerUsage.machinesCount', {
        running: count(ctx, machines.running ?? 0),
        hibernated: count(ctx, machines.hibernated ?? 0),
      }),
    ],
    [t('partnerUsage.label.keys'), count(ctx, keys.active ?? 0)],
    [t('label.created'), formatDate(text(account.createdAt), ctx.lang)],
  ];
  const creditRows: DetailRow[] = [
    [t('partnerUsage.label.creditState'), word(CEILING, ctx, ceiling.state)],
    [t('partnerUsage.label.credit'), cents(ctx, ceiling.creditCents, code)],
    // May be negative: shown as it is, not floored like a balance.
    [t('partnerUsage.label.available'), money(ctx, ceiling.availableMicros, code)],
    [t('partnerUsage.label.unsettled'), money(ctx, ceiling.unsettledMicros, code)],
    [t('partnerUsage.label.reserve'), money(ctx, ceiling.reserveMicros, code)],
    [t('partnerUsage.label.readAt'), formatDate(text(ceiling.readAt), ctx.lang)],
  ];
  if (num(ceiling.inFlightMicros)) {
    creditRows.splice(5, 0, [
      t('partnerUsage.label.inFlight'),
      money(ctx, ceiling.inFlightMicros, code),
    ]);
  }
  const limitRows: DetailRow[] = [
    [t('partnerUsage.label.daily'), capOrNone(ctx, limits.dailySpendCapMicros, code)],
    [t('partnerUsage.label.monthly'), capOrNone(ctx, limits.monthlySpendCapMicros, code)],
    [
      t('partnerUsage.label.maxMachines'),
      num(limits.maxConcurrentMachines) === undefined
        ? t('partnerUsage.none')
        : count(ctx, limits.maxConcurrentMachines),
    ],
    [t('partnerUsage.label.cards'), listOrAll(ctx, mine.allowedFlavorUuids)],
    [t('partnerUsage.label.models'), listOrAll(ctx, mine.allowedModels)],
  ];
  const notes = [...(extra.notes ?? [])];
  if (account.suspendedBy === 'bladecp') notes.push(t('partnerUsage.note.suspendedByBladecp'));
  const next: Next[] = [];
  if (status === 'active') {
    next.push({ text: t('partnerUsage.next.spend'), command: `bladecp partner usage spend ${id}` });
    next.push({ text: t('partnerUsage.next.open'), command: `bladecp partner usage open ${id}` });
  } else if (status === 'suspended' || status === 'terminating') {
    next.push({
      text: t('partnerUsage.next.reactivate'),
      command: `bladecp partner usage reactivate ${id}`,
    });
  }
  showDetail(ctx.out, {
    title: t('partnerUsage.title'),
    status: {
      label: t('label.status'),
      text: word(STATUS, ctx, status),
      tone: accountTone(status),
    },
    rows,
    sections: [
      { title: t('partnerUsage.section.credit'), rows: creditRows },
      { title: t('partnerUsage.section.limits'), rows: limitRows },
    ],
    notes,
    next,
  });
}

// ------------------------------------------------------------- accounts

const list: Handler = async (ctx, { values }) => {
  const status = oneOf(values, 'status', ACCOUNT_STATUSES, 'partnerUsage.error.status');
  const capability = capabilityOption(values);
  const page = rangeOption(values, 'page', 1, 100_000);
  const limit = rangeOption(values, 'limit', 1, 100);
  const api = await signedInApi(ctx);
  const body = await partnerOnly(api, () =>
    api.request<Json>('getUsageAccounts', { query: { status, capability, page, limit } }),
  );
  const accounts = dataList(body).map(checkAccount);
  const meta = record(body.meta);
  if (ctx.json) return emitData(ctx, { accounts, meta });
  const t = ctx.out.t;
  const ids = shortIds(accounts.map((a) => a.uuid as string));
  const columns: Column<Json>[] = [
    {
      header: t('column.id'),
      value: (a) => ids.get(a.uuid as string) ?? (a.uuid as string),
      plain: (a) => a.uuid as string,
      paint: (k, value) => k.violet(value),
      priority: 5,
    },
    {
      header: t('partnerUsage.column.products'),
      value: (a) => capabilitiesShort(ctx, a),
      priority: 3,
      flex: true,
      min: 6,
    },
    statusColumn<Json>(
      t('column.status'),
      (a) => word(STATUS, ctx, a.status),
      (a) => accountTone(a.status),
      4,
    ),
    statusColumn<Json>(
      t('partnerUsage.column.credit'),
      (a) => word(CEILING, ctx, record(a.ceiling).state),
      (a) => ceilingTone(record(a.ceiling).state),
      2,
    ),
    {
      header: t('partnerUsage.column.available'),
      value: (a) => money(ctx, record(a.ceiling).availableMicros, a.currency),
      priority: 2.5,
      align: 'right',
    },
    {
      header: t('partnerUsage.column.month'),
      value: (a) => money(ctx, record(a.spend).monthMicros, a.currency),
      priority: 3.5,
      align: 'right',
    },
  ];
  const total = num(meta.total) ?? accounts.length;
  const current = num(meta.page) ?? 1;
  const pages = num(meta.totalPages) ?? 1;
  const counted =
    total === 1
      ? t('partnerUsage.list.countOne')
      : t('partnerUsage.list.countMany', { count: total });
  const next: Next[] = [];
  if (current < pages) {
    next.push({
      text: t('partnerUsage.next.page'),
      command: [
        'bladecp partner usage list',
        ...(status ? [`--status ${status}`] : []),
        ...(capability ? [`--capability ${capability}`] : []),
        ...(limit !== undefined ? [`--limit ${limit}`] : []),
        `--page ${current + 1}`,
      ].join(' '),
    });
  } else if (accounts.length > 0) {
    next.push({
      text: t('partnerUsage.next.show'),
      command: `bladecp partner usage show ${ids.get(accounts[0]!.uuid as string)}`,
    });
  }
  showList(ctx.out, {
    items: accounts,
    columns,
    empty: t('partnerUsage.list.empty'),
    summary:
      pages > 1 ? `${counted} · ${t('partnerUsage.list.page', { page: current, pages })}` : counted,
    ...(accounts.length === 0 ? { notes: [t('partnerUsage.list.emptyNote')] } : {}),
    next,
  });
  return ExitCode.OK;
};

const show: Handler = async (ctx, { args }) => {
  const api = await signedInApi(ctx);
  const account = await readAccount(api, await accountId(api, args[0]!));
  if (ctx.json) return emitData(ctx, account);
  showAccount(ctx, account);
  return ExitCode.OK;
};

const find: Handler = async (ctx, { args }) => {
  const service = externalIdArg(args[0]!);
  const api = await signedInApi(ctx);
  const data = dataObject(
    await partnerOnly(api, () =>
      api.request('getUsageAccountsBy-external-serviceByExternalServiceId', {
        params: { externalServiceId: service },
      }),
    ),
  );
  if (data.found === false && data.account === null) {
    if (ctx.json) return emitData(ctx, data);
    showList(ctx.out, {
      items: [],
      columns: [],
      empty: ctx.out.t('partnerUsage.find.none', { service }),
      notes: [ctx.out.t('partnerUsage.find.noneNote')],
    });
    return ExitCode.OK;
  }
  if (data.found !== true) throw invalidResponse();
  const account = checkAccount(data.account);
  if (ctx.json) return emitData(ctx, data);
  showAccount(ctx, account);
  return ExitCode.OK;
};

/** `--max-machines 2` or `none`. */
function maxMachinesOption(values: OptionValues): number | null | undefined {
  const raw = optString(values, 'max-machines')?.trim();
  if (raw === undefined) return undefined;
  if (raw.toLowerCase() === 'none') return null;
  if (!/^\d{1,3}$/.test(raw)) {
    throw usageError('usageCommon.error.range', {
      option: '--max-machines',
      value: raw,
      min: 0,
      max: 999,
    });
  }
  return Number(raw);
}

function listOption(values: OptionValues, name: 'card' | 'model'): string[] {
  const items: string[] = [];
  for (const raw of optList(values, name)) {
    for (const part of raw.split(',')) {
      const item = part.trim();
      if (item && !items.includes(item)) items.push(item);
    }
  }
  return items;
}

const limits: Handler = async (ctx, { args, values }) => {
  const t = ctx.out.t;
  const change: Json = {};
  const daily = amountOption(values, 'daily', true);
  if (daily !== undefined) change.dailySpendCapMicros = daily;
  const monthly = amountOption(values, 'monthly', true);
  if (monthly !== undefined) change.monthlySpendCapMicros = monthly;
  const machines = maxMachinesOption(values);
  if (machines !== undefined) change.maxConcurrentMachines = machines;
  const cards = listOption(values, 'card');
  if (cards.length > 0 && optFlag(values, 'all-cards')) {
    throw usageError('partnerUsage.error.conflict', { a: '--card', b: '--all-cards' });
  }
  if (cards.length > 0) change.allowedFlavorUuids = cards;
  else if (optFlag(values, 'all-cards')) change.allowedFlavorUuids = null;
  const models = listOption(values, 'model');
  if (models.length > 0 && optFlag(values, 'all-models')) {
    throw usageError('partnerUsage.error.conflict', { a: '--model', b: '--all-models' });
  }
  if (models.length > 0) change.allowedModels = models;
  else if (optFlag(values, 'all-models')) change.allowedModels = null;
  if (Object.keys(change).length === 0) throw usageError('partnerUsage.error.nothingToChange');
  const api = await signedInApi(ctx);
  const uuid = await accountId(api, args[0]!);
  const before = await readAccount(api, uuid);
  const code = before.currency;
  const detail: string[] = [];
  if ('dailySpendCapMicros' in change) {
    detail.push(
      t('partnerUsage.change.daily', { amount: capOrNone(ctx, change.dailySpendCapMicros, code) }),
    );
  }
  if ('monthlySpendCapMicros' in change) {
    detail.push(
      t('partnerUsage.change.monthly', {
        amount: capOrNone(ctx, change.monthlySpendCapMicros, code),
      }),
    );
  }
  if ('maxConcurrentMachines' in change) {
    detail.push(
      t('partnerUsage.change.maxMachines', {
        count: machines === null ? t('partnerUsage.none') : String(machines),
      }),
    );
  }
  if ('allowedFlavorUuids' in change) {
    detail.push(
      t('partnerUsage.change.cards', { list: listOrAll(ctx, change.allowedFlavorUuids) }),
    );
  }
  if ('allowedModels' in change) {
    detail.push(t('partnerUsage.change.models', { list: listOrAll(ctx, change.allowedModels) }));
  }
  const { go, asked } = await confirmAction(ctx, {
    question: t('partnerUsage.confirm.limits', { account: uuid }),
    detail,
    yes: optFlag(values, 'yes'),
    defaultYes: true,
  });
  if (!go) {
    showDone(ctx.out, { text: t('partnerUsage.declined'), tone: 'faint', afterQuestion: asked });
    return ExitCode.OK;
  }
  const account = checkAccount(
    dataObject(
      await partnerOnly(api, () =>
        api.request('patchUsageAccountsByUsageAccountUuid', {
          params: { usageAccountUuid: uuid },
          body: {
            limits: change,
            ...(num(before.resourceVersion) !== undefined
              ? { expectedResourceVersion: before.resourceVersion }
              : {}),
          },
          idempotencyKey: randomUUID(),
        }),
      ),
    ),
  );
  if (ctx.json) return emitData(ctx, account);
  const effective = record(account.effectiveLimits);
  showDone(ctx.out, {
    text: t('partnerUsage.done.limits'),
    afterQuestion: asked,
    next: [
      {
        text: t('partnerUsage.effective', {
          daily: capOrNone(ctx, effective.dailySpendCapMicros, account.currency),
          monthly: capOrNone(ctx, effective.monthlySpendCapMicros, account.currency),
        }),
      },
      { text: t('partnerUsage.next.show'), command: `bladecp partner usage show ${uuid}` },
    ],
  });
  return ExitCode.OK;
};

interface LifecycleAction {
  operation: OperationId;
  question: MessageKey;
  detail: MessageKey;
  defaultYes: boolean;
  done: MessageKey;
  /** Suspend takes a reason. */
  reason?: boolean;
  next?: (t: Ctx['out']['t'], uuid: string) => Next[];
}

function lifecycle(action: LifecycleAction): Handler {
  return async (ctx, { args, values }) => {
    const t = ctx.out.t;
    const capability = capabilityOption(values);
    const reason = action.reason
      ? oneOf(values, 'reason', REASONS, 'partnerUsage.error.reason')
      : undefined;
    const api = await signedInApi(ctx);
    const uuid = await accountId(api, args[0]!);
    const { go, asked } = await confirmAction(ctx, {
      question: t(action.question, {
        account: uuid,
        what: capability ? word(CAPABILITY, ctx, capability) : t('partnerUsage.wholeAccount'),
      }),
      detail: [t(action.detail)],
      yes: optFlag(values, 'yes'),
      defaultYes: action.defaultYes,
    });
    if (!go) {
      showDone(ctx.out, { text: t('partnerUsage.declined'), tone: 'faint', afterQuestion: asked });
      return ExitCode.OK;
    }
    const body = { ...(capability ? { capability } : {}), ...(reason ? { reason } : {}) };
    const account = checkAccount(
      dataObject(
        await partnerOnly(api, () =>
          api.request(action.operation, {
            params: { usageAccountUuid: uuid },
            body,
            idempotencyKey: randomUUID(),
          }),
        ),
      ),
    );
    if (ctx.json) return emitData(ctx, account);
    showDone(ctx.out, {
      text: t(action.done, { status: word(STATUS, ctx, account.status) }),
      afterQuestion: asked,
      next: action.next
        ? action.next(t, uuid)
        : [{ text: t('partnerUsage.next.show'), command: `bladecp partner usage show ${uuid}` }],
    });
    return ExitCode.OK;
  };
}

/** A sign-in link the browser may open: http(s) only, never another scheme. */
function isWebUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

const open: Handler = async (ctx, { args, values }) => {
  const t = ctx.out.t;
  let destination = capabilityOption(values);
  const api = await signedInApi(ctx);
  const uuid = await accountId(api, args[0]!);
  if (!destination) {
    // The Panel opens where the account has a capability.
    const caps = record((await readAccount(api, uuid)).capabilities);
    destination = CAPABILITIES.find((name) => {
      const status = text(record(caps[name]).status);
      return status !== undefined && status !== 'terminated';
    });
    if (!destination) throw usageError('partnerUsage.error.noCapability');
  }
  const data = dataObject(
    await partnerOnly(api, () =>
      // A one-time link: never replayed, so no idempotency key.
      api.request('postUsageAccountsByUsageAccountUuidSso-link', {
        params: { usageAccountUuid: uuid },
        body: { destination, ttlSeconds: 300 },
      }),
    ),
  );
  const url = text(data.url);
  if (!url || !isWebUrl(url)) throw invalidResponse();
  if (ctx.json) return emitData(ctx, data);
  const note = t('partnerUsage.open.note');
  if (ctx.interactive && !optFlag(values, 'no-browser')) {
    if (await ctx.openUrl(url)) {
      showDone(ctx.out, { text: t('partnerUsage.open.opened') });
      return ExitCode.OK;
    }
  }
  showOnce(ctx.out, { label: t('partnerUsage.open.label'), value: url, note });
  return ExitCode.OK;
};

// ------------------------------------------------------------- spend

const spend: Handler = async (ctx, { args, values }) => {
  const from = dateOption(values, 'from');
  const to = dateOption(values, 'to');
  const by = oneOf(values, 'by', ['hour', 'day'] as const, 'partnerUsage.error.by');
  const api = await signedInApi(ctx);
  const uuid = await accountId(api, args[0]!);
  const data = dataObject(
    await partnerOnly(api, () =>
      api.request('getUsageAccountsByUuidUsage', {
        params: { uuid },
        query: { from, to, group: by },
      }),
    ),
  );
  if (ctx.json) return emitData(ctx, data);
  const t = ctx.out.t;
  const code = data.currency;
  const wholesale = data.wholesaleCurrency ?? code;
  const hourly = data.group === 'hour';
  const rows = records(data.rows);
  const totals = record(data.totals);
  const columns: Column<Json>[] = [
    {
      header: t('partnerUsage.column.period'),
      value: (r) => (hourly ? formatDate(text(r.period), ctx.lang) : dayText(ctx, r.period)),
      paint: (k, value) => k.muted(value),
      priority: 5,
    },
    {
      header: t('partnerUsage.column.gpu'),
      value: (r) => money(ctx, r.gpuMicros, code),
      priority: 3,
      align: 'right',
    },
    {
      header: t('partnerUsage.column.ai'),
      value: (r) => money(ctx, r.aiMicros, code),
      priority: 3,
      align: 'right',
    },
    {
      header: t('partnerUsage.column.sale'),
      value: (r) => money(ctx, r.totalMicros, code),
      priority: 4,
      align: 'right',
    },
    {
      header: t('partnerUsage.column.wholesale'),
      value: (r) => money(ctx, r.wholesaleMicros, wholesale),
      paint: (k, value) => k.muted(value),
      priority: 2,
      align: 'right',
    },
  ];
  showList(ctx.out, {
    items: rows,
    columns,
    empty: t('partnerUsage.spend.empty'),
    summary: t('partnerUsage.spend.totals', {
      sale: money(ctx, totals.totalMicros, code),
      wholesale: money(ctx, totals.wholesaleMicros, wholesale),
    }),
    notes: [
      t('partnerUsage.spend.debited', {
        debited: cents(ctx, data.debitedCents, code),
        pending: cents(ctx, data.pendingCents, code),
      }),
    ],
    next: [
      {
        text: t('partnerUsage.next.settlements'),
        command: `bladecp partner usage settlements --account ${uuid}`,
      },
    ],
  });
  return ExitCode.OK;
};

// ------------------------------------------------------------- machines and keys

const machines: Handler = async (ctx, { args }) => {
  const api = await signedInApi(ctx);
  const uuid = await accountId(api, args[0]!);
  const [list, account] = await Promise.all([
    partnerOnly(api, () =>
      api.request('getUsageAccountsByUsageAccountUuidGpuInstances', {
        params: { usageAccountUuid: uuid },
      }),
    ),
    ctx.json ? Promise.resolve(null) : readAccount(api, uuid),
  ]);
  const items = dataList(list);
  if (ctx.json) return emitData(ctx, items);
  const t = ctx.out.t;
  const code = account?.currency;
  const ids = shortIds(items.map((m) => String(m.uuid)));
  showList(ctx.out, {
    items,
    columns: [
      {
        header: t('column.id'),
        value: (m) => ids.get(String(m.uuid)) ?? String(m.uuid),
        plain: (m) => String(m.uuid),
        paint: (k, value) => k.violet(value),
        priority: 3,
      },
      {
        header: t('partnerUsage.column.name'),
        value: (m) => text(m.name) ?? '-',
        priority: 5,
        flex: true,
        min: 8,
      },
      {
        header: t('partnerUsage.column.card'),
        value: (m) =>
          num(m.gpuCount) && (m.gpuCount as number) > 1
            ? `${m.gpuCount}× ${text(m.gpuLabel) ?? '-'}`
            : (text(m.gpuLabel) ?? '-'),
        paint: (k, value) => k.muted(value),
        priority: 2,
      },
      statusColumn<Json>(
        t('column.status'),
        (m) => word(MACHINE_STATE, ctx, m.state),
        (m) => machineTone(m.state),
        4.5,
      ),
      {
        header: t('partnerUsage.column.salePrice'),
        value: (m) => {
          const sale = record(m.sale);
          const asleep = m.state === 'hibernated' || m.state === 'hibernating';
          return t('gpu.perHour', {
            price: money(ctx, asleep ? sale.hibernatedHourMicros : sale.hourMicros, code, 'rate'),
          });
        },
        priority: 3,
        align: 'right',
      },
      {
        header: t('partnerUsage.column.month'),
        value: (m) => money(ctx, m.monthSaleMicros, code),
        priority: 2.5,
        align: 'right',
      },
    ],
    empty: t('partnerUsage.machines.empty'),
    summary:
      items.length === 1
        ? t('partnerUsage.machines.countOne')
        : t('partnerUsage.machines.countMany', { count: items.length }),
    notes: [t('partnerUsage.machines.note')],
    next: items.some((m) => m.state === 'running')
      ? [
          {
            text: t('partnerUsage.next.hibernateAll'),
            command: `bladecp partner usage hibernate-all ${uuid}`,
          },
        ]
      : [],
  });
  return ExitCode.OK;
};

const hibernateAll: Handler = async (ctx, { args, values }) => {
  const t = ctx.out.t;
  const api = await signedInApi(ctx);
  const uuid = await accountId(api, args[0]!);
  const { go, asked } = await confirmAction(ctx, {
    question: t('partnerUsage.confirm.hibernateAll', { account: uuid }),
    detail: [t('partnerUsage.confirm.hibernateAllDetail')],
    yes: optFlag(values, 'yes'),
    defaultYes: false,
  });
  if (!go) {
    showDone(ctx.out, { text: t('partnerUsage.declined'), tone: 'faint', afterQuestion: asked });
    return ExitCode.OK;
  }
  const data = dataObject(
    await partnerOnly(api, () =>
      api.request('postUsageAccountsByUsageAccountUuidGpuHibernate-all', {
        params: { usageAccountUuid: uuid },
        idempotencyKey: randomUUID(),
      }),
    ),
  );
  if (ctx.json) return emitData(ctx, data);
  const n = num(data.hibernating) ?? 0;
  showDone(ctx.out, {
    text:
      n === 0
        ? t('partnerUsage.done.hibernateNone')
        : n === 1
          ? t('partnerUsage.done.hibernateOne')
          : t('partnerUsage.done.hibernateMany', { count: n }),
    afterQuestion: asked,
    next: [
      { text: t('partnerUsage.next.machines'), command: `bladecp partner usage machines ${uuid}` },
    ],
  });
  return ExitCode.OK;
};

const keys: Handler = async (ctx, { args }) => {
  const api = await signedInApi(ctx);
  const uuid = await accountId(api, args[0]!);
  const items = dataList(
    await partnerOnly(api, () =>
      api.request('getUsageAccountsByUsageAccountUuidAiKeys', {
        params: { usageAccountUuid: uuid },
      }),
    ),
  );
  if (ctx.json) return emitData(ctx, items);
  const t = ctx.out.t;
  const ids = shortIds(items.map((k) => String(k.uuid)));
  showList(ctx.out, {
    items,
    columns: [
      {
        header: t('column.id'),
        value: (k) => ids.get(String(k.uuid)) ?? String(k.uuid),
        plain: (k) => String(k.uuid),
        paint: (kit, value) => kit.violet(value),
        priority: 3,
      },
      {
        header: t('partnerUsage.column.name'),
        value: (k) => text(k.name) ?? '-',
        priority: 5,
        flex: true,
        min: 8,
      },
      {
        header: t('partnerUsage.column.month'),
        value: (k) =>
          num(k.spendCapMicros) === undefined
            ? money(ctx, k.spentThisMonthMicros, k.currency)
            : t('ai.spentOf', {
                spent: money(ctx, k.spentThisMonthMicros, k.currency),
                cap: money(ctx, k.spendCapMicros, k.currency),
              }),
        priority: 4,
        align: 'right',
      },
      statusColumn<Json>(
        t('column.status'),
        (k) => word(KEY_STATUS, ctx, k.status),
        (k) => (k.status === 'active' ? 'ok' : k.status === 'capped' ? 'violet' : 'err'),
        4.5,
      ),
      {
        header: t('partnerUsage.column.lastUsed'),
        value: (k) => (text(k.lastUsedAt) ? dayText(ctx, k.lastUsedAt) : t('ai.never')),
        paint: (kit, value) => kit.muted(value),
        priority: 1,
      },
    ],
    empty: t('partnerUsage.keys.empty'),
    summary:
      items.length === 1
        ? t('partnerUsage.keys.countOne')
        : t('partnerUsage.keys.countMany', { count: items.length }),
    notes: [t('partnerUsage.keys.note')],
  });
  return ExitCode.OK;
};

// ------------------------------------------------------------- settlements

const settlements: Handler = async (ctx, { values }) => {
  const status = oneOf(
    values,
    'status',
    SETTLEMENT_STATUSES,
    'partnerUsage.error.settlementStatus',
  );
  const limit = rangeOption(values, 'limit', 1, 500);
  const accountArg = optString(values, 'account');
  const api = await signedInApi(ctx);
  const account = accountArg === undefined ? undefined : await accountId(api, accountArg);
  const items = dataList(
    await partnerOnly(api, () =>
      api.request('getUsageSettlements', { query: { status, limit, usageAccountUuid: account } }),
    ),
  );
  if (ctx.json) return emitData(ctx, items);
  const t = ctx.out.t;
  const accounts = shortIds([...new Set(items.map((s) => String(s.usageAccountUuid)))]);
  showList(ctx.out, {
    items,
    columns: [
      {
        header: t('partnerUsage.column.reference'),
        value: (s) => text(s.reference) ?? String(s.uuid).slice(0, 8),
        plain: (s) => String(s.uuid),
        paint: (k, value) => k.violet(value),
        priority: 4,
      },
      {
        header: t('partnerUsage.column.account'),
        value: (s) => accounts.get(String(s.usageAccountUuid)) ?? String(s.usageAccountUuid),
        plain: (s) => String(s.usageAccountUuid),
        paint: (k, value) => k.muted(value),
        priority: 2,
      },
      {
        header: t('partnerUsage.column.hour'),
        value: (s) => formatDate(text(s.hourStart), ctx.lang),
        priority: 3,
      },
      {
        header: t('partnerUsage.column.sale'),
        value: (s) => money(ctx, s.saleMicros, s.currency),
        paint: (k, value) => k.muted(value),
        priority: 1,
        align: 'right',
      },
      {
        header: t('partnerUsage.column.debit'),
        value: (s) => cents(ctx, s.amountCents, s.currency),
        priority: 5,
        align: 'right',
      },
      statusColumn<Json>(
        t('column.status'),
        (s) => word(SETTLEMENT_STATUS, ctx, s.status),
        (s) => (s.status === 'applied' ? 'ok' : s.status === 'partial' ? 'err' : 'warn'),
        4.5,
      ),
    ],
    empty: t('partnerUsage.settlements.empty'),
    summary:
      items.length === 1
        ? t('partnerUsage.settlements.countOne')
        : t('partnerUsage.settlements.countMany', { count: items.length }),
    notes: [t('partnerUsage.settlements.note')],
  });
  return ExitCode.OK;
};

// ------------------------------------------------------------- catalog

function marginText(ctx: Ctx, bps: unknown): string {
  const n = num(bps);
  if (n === undefined) return '-';
  return new Intl.NumberFormat(ctx.lang, { style: 'percent', maximumFractionDigits: 1 }).format(
    n / 10_000,
  );
}

const MARGIN_MODE: Record<string, MessageKey> = {
  follow_direct: 'partnerUsage.margin.followDirect',
  percent: 'partnerUsage.margin.percent',
};

/** The currency of the partner balance, or undefined when there is no balance yet. */
async function walletCurrency(api: BladecpApi): Promise<string | undefined> {
  const data = dataObject(await partnerOnly(api, () => api.request('getUsageWallet')));
  return text(record(data.wallet).currency);
}

const catalog: Handler = async (ctx, { values }) => {
  let currency = optString(values, 'currency')?.trim().toUpperCase();
  const api = await signedInApi(ctx);
  // The API needs the currency; by default, the one of the partner balance.
  currency ??= await walletCurrency(api);
  if (!currency) throw usageError('partnerUsage.error.currencyRequired');
  const data = dataObject(
    await partnerOnly(api, () => api.request('getUsageCatalog', { query: { currency } })),
  );
  if (ctx.json) return emitData(ctx, data);
  const t = ctx.out.t;
  const code = data.currency;
  const gpu = record(data.gpu);
  const ai = record(data.ai);
  const margin = record(data.margin);
  const marginLine = (name: 'gpu' | 'ai'): string => {
    const m = record(margin[name]);
    const mode = word(MARGIN_MODE, ctx, m.mode);
    return t('partnerUsage.catalog.margin', {
      product: word(CAPABILITY, ctx, name),
      mode: m.mode === 'percent' ? `${mode} ${marginText(ctx, m.marginBps)}` : mode,
    });
  };
  const flavors = records(gpu.flavors);
  showList(ctx.out, {
    items: flavors,
    columns: [
      {
        header: t('partnerUsage.column.card'),
        value: (f) =>
          `${num(f.gpuCount) && (f.gpuCount as number) > 1 ? `${f.gpuCount}× ` : ''}${text(f.gpuLabel) ?? '-'}`,
        priority: 5,
      },
      {
        header: t('gpu.column.vram'),
        value: (f) => `${count(ctx, f.vramGb)} GB`,
        paint: (k, value) => k.muted(value),
        priority: 1,
        align: 'right',
      },
      {
        header: t('partnerUsage.column.wholesale'),
        value: (f) =>
          t('gpu.perHour', { price: money(ctx, record(f.wholesale).hourMicros, code, 'rate') }),
        paint: (k, value) => k.muted(value),
        priority: 3,
        align: 'right',
      },
      {
        header: t('partnerUsage.column.direct'),
        value: (f) =>
          t('gpu.perHour', { price: money(ctx, record(f.direct).hourMicros, code, 'rate') }),
        paint: (k, value) => k.muted(value),
        priority: 2,
        align: 'right',
      },
      {
        header: t('partnerUsage.column.salePrice'),
        value: (f) =>
          t('gpu.perHour', { price: money(ctx, record(f.sale).hourMicros, code, 'rate') }),
        priority: 4,
        align: 'right',
      },
      {
        header: t('partnerUsage.column.margin'),
        value: (f) => marginText(ctx, f.marginBps),
        priority: 2.5,
        align: 'right',
      },
      statusColumn<Json>(
        t('gpu.column.stock'),
        (f) => (f.inStock === false ? t('gpu.stock.out') : t('gpu.stock.in')),
        (f) => (f.inStock === false ? 'faint' : 'ok'),
        1.5,
      ),
    ],
    empty: t('partnerUsage.catalog.noCards'),
    summary:
      flavors.length === 1
        ? t('partnerUsage.catalog.cardsOne', { currency: text(code) ?? '-' })
        : t('partnerUsage.catalog.cards', { count: flavors.length, currency: text(code) ?? '-' }),
    notes: [marginLine('gpu')],
  });
  const models = records(ai.models);
  const pending = records(data.pendingChanges);
  showList(ctx.out, {
    items: models,
    columns: [
      {
        header: t('partnerUsage.column.model'),
        value: (m) => text(m.id) ?? '-',
        priority: 5,
        flex: true,
        min: 10,
      },
      {
        header: t('partnerUsage.column.wholesaleIo'),
        value: (m) => {
          const w = record(m.wholesale);
          return `${money(ctx, w.inputMicrosPerM, code, 'rate')} / ${money(ctx, w.outputMicrosPerM, code, 'rate')}`;
        },
        paint: (k, value) => k.muted(value),
        priority: 2,
        align: 'right',
      },
      {
        header: t('partnerUsage.column.saleIo'),
        value: (m) => {
          const s = record(m.sale);
          return `${money(ctx, s.inputMicrosPerM, code, 'rate')} / ${money(ctx, s.outputMicrosPerM, code, 'rate')}`;
        },
        priority: 4,
        align: 'right',
      },
      {
        header: t('partnerUsage.column.margin'),
        value: (m) => marginText(ctx, m.marginBps),
        priority: 3,
        align: 'right',
      },
    ],
    empty: t('partnerUsage.catalog.noModels'),
    summary:
      models.length === 1
        ? t('partnerUsage.catalog.modelsOne')
        : t('partnerUsage.catalog.models', { count: models.length }),
    notes: [
      marginLine('ai'),
      t('partnerUsage.catalog.priceNote'),
      ...(pending.length === 1
        ? [t('partnerUsage.catalog.pendingOne')]
        : pending.length > 1
          ? [t('partnerUsage.catalog.pending', { count: pending.length })]
          : []),
    ],
  });
  return ExitCode.OK;
};

// ------------------------------------------------------------- balance

const balance: Handler = async (ctx) => {
  const api = await signedInApi(ctx);
  const data = dataObject(await partnerOnly(api, () => api.request('getUsageWallet')));
  if (ctx.json) return emitData(ctx, data);
  const t = ctx.out.t;
  const state = text(data.state) ?? (isRecord(data.wallet) ? 'ok' : 'none');
  const next: Next[] = [];
  if (text(data.topUpUrl))
    next.push({ text: t('partnerUsage.next.topUp'), command: data.topUpUrl as string });
  if (!isRecord(data.wallet)) {
    showDetail(ctx.out, {
      title: t('partnerUsage.wallet.title'),
      status: { label: t('label.status'), text: word(WALLET_STATE, ctx, 'none'), tone: 'faint' },
      rows: [],
      notes: [t('partnerUsage.wallet.noneNote')],
      next,
    });
    return ExitCode.OK;
  }
  const wallet = data.wallet;
  const code = wallet.currency;
  const notices = record(data.notices);
  const rows: DetailRow[] = [
    [t('balance.available'), money(ctx, wallet.availableMicros, code, 'balance')],
    [t('balance.reserved'), money(ctx, wallet.heldMicros ?? 0, code)],
    [t('balance.spentToday'), money(ctx, data.spentTodayMicros ?? 0, code)],
    [t('balance.spentMonth'), money(ctx, data.spentThisMonthMicros ?? 0, code)],
  ];
  if (num(data.burnMicrosPerHour)) {
    rows.push([
      t('balance.burn'),
      t('balance.perHour', { amount: money(ctx, data.burnMicrosPerHour, code, 'rate') }),
    ]);
  }
  if (num(data.hoursLeft) !== undefined) {
    rows.push([t('balance.lasts'), minutesText(ctx, (data.hoursLeft as number) * 60)]);
  }
  if (num(notices.firstMicros) !== undefined) {
    rows.push([
      t('partnerUsage.wallet.notices'),
      t('partnerUsage.wallet.noticesValue', {
        first: money(ctx, notices.firstMicros, code),
        second: money(ctx, notices.secondMicros, code),
      }),
    ]);
  }
  next.push({ text: t('balance.next.entries'), command: 'bladecp partner usage balance entries' });
  showDetail(ctx.out, {
    title: t('partnerUsage.wallet.title'),
    status: {
      label: t('label.status'),
      text: word(WALLET_STATE, ctx, state),
      tone: state === 'ok' ? 'ok' : state === 'depleted' || state === 'frozen' ? 'err' : 'warn',
    },
    rows,
    notes: [
      t('partnerUsage.wallet.note'),
      ...(state === 'depleted' ? [t('partnerUsage.wallet.depletedNote')] : []),
    ],
    next,
  });
  return ExitCode.OK;
};

const entries: Handler = async (ctx, { values }) => {
  const filter = oneOf(values, 'filter', FILTERS, 'balance.error.filter');
  const page = rangeOption(values, 'page', 1, 100_000);
  const limit = rangeOption(values, 'limit', 1, 100);
  const api = await signedInApi(ctx);
  const body = await partnerOnly(api, () =>
    api.request<Json>('getUsageWalletEntries', { query: { page, limit, filter } }),
  );
  if (!isRecord(body) || !Array.isArray(body.data)) throw invalidResponse();
  const items = records(body.data);
  const meta = record(body.meta);
  if (ctx.json) return emitData(ctx, { entries: items, meta });
  const t = ctx.out.t;
  // The lines carry no currency: they are all in the currency of the partner balance.
  const code = items.length > 0 ? await walletCurrency(api) : undefined;
  const accounts = shortIds(
    items.map((e) => text(record(e.details).usageAccountUuid)).filter((v): v is string => !!v),
  );
  const total = num(meta.total) ?? items.length;
  const current = num(meta.page) ?? 1;
  const pages = num(meta.totalPages) ?? 1;
  const counted =
    total === 1 ? t('balance.entries.countOne') : t('balance.entries.countMany', { count: total });
  showList(ctx.out, {
    items,
    columns: [
      {
        header: t('balance.column.date'),
        value: (e) => formatDate(text(e.createdAt), ctx.lang),
        paint: (k, value) => k.muted(value),
        priority: 3,
      },
      {
        header: t('balance.column.type'),
        value: (e) => word(ENTRY_TYPES, ctx, e.type),
        priority: 2,
      },
      {
        header: t('balance.column.detail'),
        value: (e) => {
          const details = record(e.details);
          const account = text(details.usageAccountUuid);
          const product = text(details.product);
          const parts = [
            ...(product ? [word(CAPABILITY, ctx, product === 'models' ? 'ai' : product)] : []),
            ...(account
              ? [t('partnerUsage.entries.account', { id: accounts.get(account) ?? account })]
              : []),
          ];
          return parts.join(' · ') || text(details.method) || '-';
        },
        paint: (k, value) => k.muted(value),
        priority: 1,
        flex: true,
        min: 10,
      },
      {
        header: t('balance.column.amount'),
        value: (e) => {
          const v = num(e.amountMicros);
          return v === undefined ? '-' : `${v < 0 ? '-' : '+'} ${money(ctx, Math.abs(v), code)}`;
        },
        paint: (k, value, e) => ((num(e.amountMicros) ?? 0) < 0 ? value : k.ok(value)),
        priority: 5,
        align: 'right',
      },
      {
        header: t('balance.column.after'),
        value: (e) => money(ctx, e.balanceAfterMicros, code, 'balance'),
        paint: (k, value) => k.muted(value),
        priority: 2.5,
        align: 'right',
      },
    ],
    empty: filter ? t('balance.entries.emptyFilter') : t('balance.entries.empty'),
    summary:
      pages > 1 ? `${counted} · ${t('balance.entries.page', { page: current, pages })}` : counted,
    next:
      current < pages
        ? [
            {
              text: t('balance.next.page'),
              command: [
                'bladecp partner usage balance entries',
                ...(filter ? [`--filter ${filter}`] : []),
                ...(limit !== undefined ? [`--limit ${limit}`] : []),
                `--page ${current + 1}`,
              ].join(' '),
            },
          ]
        : [],
  });
  return ExitCode.OK;
};

export const handlers: Handlers = {
  'partner.usage.list': list,
  'partner.usage.show': show,
  'partner.usage.find': find,
  'partner.usage.limits': limits,
  'partner.usage.suspend': lifecycle({
    operation: 'postUsageAccountsByUsageAccountUuidSuspend',
    question: 'partnerUsage.confirm.suspend',
    detail: 'partnerUsage.confirm.suspendDetail',
    defaultYes: false,
    done: 'partnerUsage.done.suspend',
    reason: true,
    next: (t, uuid) => [
      {
        text: t('partnerUsage.next.reactivate'),
        command: `bladecp partner usage reactivate ${uuid}`,
      },
    ],
  }),
  'partner.usage.reactivate': lifecycle({
    operation: 'postUsageAccountsByUsageAccountUuidReactivate',
    question: 'partnerUsage.confirm.reactivate',
    detail: 'partnerUsage.confirm.reactivateDetail',
    defaultYes: true,
    done: 'partnerUsage.done.reactivate',
  }),
  'partner.usage.open': open,
  'partner.usage.spend': spend,
  'partner.usage.machines': machines,
  'partner.usage.hibernate-all': hibernateAll,
  'partner.usage.keys': keys,
  'partner.usage.settlements': settlements,
  'partner.usage.catalog': catalog,
  'partner.usage.balance': balance,
  'partner.usage.balance.entries': entries,
};
