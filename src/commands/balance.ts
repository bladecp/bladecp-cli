// `bladecp balance`: the balance that pays for GPU machines and AI models,
// what is reserved and spent, the automatic top-up (read only) and the
// statement. Topping up never happens here: it is done in the Hub, and the
// command shows the address of that page. Needs the wallet:read scope.

import { dataObject, invalidResponse, isRecord, type Json } from '../api.js';
import type { OptionValues } from '../args.js';
import type { Ctx } from '../context.js';
import { walletPageUrl } from '../endpoints.js';
import { ExitCode } from '../errors.js';
import { formatDate } from '../format.js';
import type { MessageKey } from '../i18n/index.js';
import { type Column, type DetailRow, type Next, showDetail, showList } from '../ui/views.js';
import { emitData, type Handlers, optString, signedInApi, usageError } from './common.js';
import {
  minutesText,
  money,
  num,
  rangeOption,
  record,
  records,
  text,
  word,
} from './usage-common.js';

const WALLET_STATUS: Record<string, MessageKey> = {
  active: 'balance.status.active',
  frozen: 'balance.status.frozen',
  closed: 'balance.status.closed',
};

/** The Hub page to top up: the one the API sent, or the balance page of the Hub. */
function topUpUrl(ctx: Ctx, data: Json): string {
  return text(data.topUpUrl) ?? walletPageUrl(ctx.hubUrl);
}

function autoTopUpText(ctx: Ctx, auto: Json | null, currency: unknown): string {
  const t = ctx.out.t;
  if (auto?.enabled !== true) return t('balance.autoOff');
  return t('balance.autoOn', {
    amount: money(ctx, auto.amountMicros, currency),
    threshold: money(ctx, auto.thresholdMicros, currency),
  });
}

async function showCommand(ctx: Ctx): Promise<number> {
  const api = await signedInApi(ctx);
  const data = dataObject(await api.request('getMeWallet'));
  if (ctx.json) return emitData(ctx, data);
  const t = ctx.out.t;
  const url = topUpUrl(ctx, data);
  const next: Next[] = [{ text: t('balance.next.topUp'), command: url }];
  if (!isRecord(data.wallet)) {
    showDetail(ctx.out, {
      title: t('balance.title'),
      status: { label: t('label.status'), text: t('balance.status.none'), tone: 'faint' },
      rows: [],
      notes: [t('balance.none')],
      next,
    });
    return ExitCode.OK;
  }
  const wallet = data.wallet;
  const code = wallet.currency;
  const status = text(wallet.status) ?? 'active';
  const burn = num(data.burnMicrosPerHour) ?? 0;
  const available = num(wallet.availableMicros) ?? 0;
  const rows: DetailRow[] = [
    [t('balance.available'), money(ctx, available, code, 'balance')],
    [t('balance.reserved'), money(ctx, wallet.heldMicros ?? 0, code)],
    [t('balance.spentToday'), money(ctx, data.spentTodayMicros ?? 0, code)],
    [t('balance.spent7'), money(ctx, data.spentLast7DaysMicros ?? 0, code)],
    [t('balance.spentMonth'), money(ctx, data.spentThisMonthMicros ?? 0, code)],
  ];
  if (burn > 0) {
    rows.push([
      t('balance.burn'),
      t('balance.perHour', { amount: money(ctx, burn, code, 'rate') }),
    ]);
    rows.push([t('balance.lasts'), minutesText(ctx, (available / burn) * 60)]);
  }
  rows.push([
    t('balance.autoTopUp'),
    autoTopUpText(ctx, isRecord(data.autoTopUp) ? data.autoTopUp : null, code),
  ]);
  if (num(wallet.lowBalanceThresholdMicros) !== undefined) {
    rows.push([t('balance.lowAlert'), money(ctx, wallet.lowBalanceThresholdMicros, code)]);
  }
  if (text(wallet.frozenAt))
    rows.push([t('balance.frozenAt'), formatDate(text(wallet.frozenAt), ctx.lang)]);
  const holds = records(data.holds);
  const open = records(data.openUsage);
  const openTotal = open.reduce((sum, entry) => sum + (num(entry.amountMicros) ?? 0), 0);
  const sections = [
    {
      title: t('balance.holds'),
      rows: holds.map(
        (hold): DetailRow => [
          text(hold.label) ?? text(hold.purpose) ?? '-',
          num(hold.rateMicrosPerHour)
            ? t('balance.holdRate', {
                amount: money(ctx, hold.remainingMicros, code),
                rate: money(ctx, hold.rateMicrosPerHour, code, 'rate'),
              })
            : money(ctx, hold.remainingMicros, code),
        ],
      ),
    },
  ];
  if (openTotal > 0) {
    sections.push({
      title: t('balance.openUsage'),
      rows: [[t('balance.openUsageLabel'), money(ctx, openTotal, code)]],
    });
  }
  showDetail(ctx.out, {
    title: t('balance.title'),
    status: {
      label: t('label.status'),
      text: word(WALLET_STATUS, ctx, status),
      tone: status === 'active' ? 'ok' : 'err',
    },
    rows,
    sections,
    notes: [t('balance.topUpNote')],
    next: [...next, { text: t('balance.next.entries'), command: 'bladecp balance entries' }],
  });
  return ExitCode.OK;
}

// ---------------------------------------------------------------- statement

const FILTERS = ['topups', 'gpu', 'models'] as const;

const ENTRY_TYPES: Record<string, MessageKey> = {
  top_up: 'balance.type.topUp',
  usage: 'balance.type.usage',
  refund: 'balance.type.refund',
  chargeback: 'balance.type.chargeback',
  adjustment: 'balance.type.adjustment',
};

const PRODUCTS: Record<string, MessageKey> = {
  gpu: 'balance.product.gpu',
  models: 'balance.product.models',
  ai: 'balance.product.models',
};

function entryDetail(ctx: Ctx, entry: Json): string {
  const details = record(entry.details);
  return (
    text(details.subject) ??
    (text(details.product) ? word(PRODUCTS, ctx, details.product) : undefined) ??
    text(details.method) ??
    '-'
  );
}

function signed(ctx: Ctx, micros: unknown, currency: unknown): string {
  const value = num(micros);
  if (value === undefined) return '-';
  return `${value < 0 ? '-' : '+'} ${money(ctx, Math.abs(value), currency)}`;
}

async function entriesCommand(ctx: Ctx, values: OptionValues): Promise<number> {
  const filter = optString(values, 'filter')?.trim().toLowerCase();
  if (filter !== undefined && !(FILTERS as readonly string[]).includes(filter)) {
    throw usageError('balance.error.filter', { value: optString(values, 'filter') ?? '' });
  }
  const page = rangeOption(values, 'page', 1, 100_000);
  const limit = rangeOption(values, 'limit', 1, 100);
  const api = await signedInApi(ctx);
  const body = await api.request<Json>('getMeWalletEntries', { query: { page, limit, filter } });
  if (!isRecord(body) || !Array.isArray(body.data)) throw invalidResponse();
  const entries = records(body.data);
  const meta = record(body.meta);
  if (ctx.json) return emitData(ctx, { entries, meta });
  const t = ctx.out.t;
  const columns: Column<Json>[] = [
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
      value: (e) => entryDetail(ctx, e),
      paint: (k, value) => k.muted(value),
      priority: 1,
      flex: true,
      min: 10,
    },
    {
      header: t('balance.column.amount'),
      value: (e) => signed(ctx, e.amountMicros, e.currency),
      paint: (k, value, e) => ((num(e.amountMicros) ?? 0) < 0 ? value : k.ok(value)),
      priority: 5,
      align: 'right',
    },
    {
      header: t('balance.column.after'),
      value: (e) => money(ctx, e.balanceAfterMicros, e.currency, 'balance'),
      paint: (k, value) => k.muted(value),
      priority: 2.5,
      align: 'right',
    },
  ];
  const total = num(meta.total) ?? entries.length;
  const current = num(meta.page) ?? 1;
  const pages = num(meta.totalPages) ?? 1;
  const counted =
    total === 1 ? t('balance.entries.countOne') : t('balance.entries.countMany', { count: total });
  const nextCommand = [
    'bladecp balance entries',
    ...(filter ? [`--filter ${filter}`] : []),
    ...(limit !== undefined ? [`--limit ${limit}`] : []),
    `--page ${current + 1}`,
  ].join(' ');
  showList(ctx.out, {
    items: entries,
    columns,
    empty: filter ? t('balance.entries.emptyFilter') : t('balance.entries.empty'),
    summary:
      pages > 1 ? `${counted} · ${t('balance.entries.page', { page: current, pages })}` : counted,
    next: current < pages ? [{ text: t('balance.next.page'), command: nextCommand }] : [],
  });
  return ExitCode.OK;
}

export const handlers: Handlers = {
  balance: (ctx) => showCommand(ctx),
  'balance.entries': (ctx, { values }) => entriesCommand(ctx, values),
};
