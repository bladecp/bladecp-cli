// `bladecp ai`: the BladeCP AI models API. Models with live prices, the model
// keys (their text shows once, at creation), usage and the budget. Reading
// needs the ai:read scope; changing keys and the budget needs ai:write, which
// a key only has when actions that spend money are on in the Hub.

import { type BladecpApi, dataObject, invalidResponse, type Json } from '../api.js';
import type { OptionValues } from '../args.js';
import type { Ctx } from '../context.js';
import { aiKeysPageUrl } from '../endpoints.js';
import { CliError, ExitCode, NetworkError } from '../errors.js';
import { shortIds } from '../format.js';
import type { MessageKey } from '../i18n/index.js';
import {
  type Column,
  type DetailRow,
  showDetail,
  showDone,
  showList,
  showOnce,
  statusColumn,
  type Tone,
} from '../ui/views.js';
import {
  confirmAction,
  emitData,
  type Handlers,
  optFlag,
  optList,
  optString,
  signedInApi,
  usageError,
} from './common.js';
import { shellArg } from './domains.js';
import { currencyOption } from './partner.js';
import {
  amountOption,
  count,
  dayText,
  findByIdOrName,
  money,
  num,
  rangeOption,
  record,
  records,
  text,
  word,
} from './usage-common.js';

interface ModelKey extends Json {
  uuid: string;
  name: string;
}

function checkKey(entry: Json): ModelKey {
  if (typeof entry.uuid !== 'string' || entry.uuid === '') throw invalidResponse();
  return { ...entry, uuid: entry.uuid, name: text(entry.name) ?? entry.uuid };
}

async function readKeys(api: BladecpApi): Promise<{ data: Json; keys: ModelKey[] }> {
  const data = dataObject(await api.request('getMeAiKeys'));
  if (!Array.isArray(data.keys)) throw invalidResponse();
  return { data, keys: records(data.keys).map(checkKey) };
}

const KEY_STATUS: Record<string, MessageKey> = {
  active: 'ai.keyStatus.active',
  expired: 'ai.keyStatus.expired',
  capped: 'ai.keyStatus.capped',
};

function keyTone(status: unknown): Tone {
  return status === 'active' ? 'ok' : status === 'capped' ? 'warn' : 'err';
}

/** "bcp_ai…a1F9": enough to recognize the key, never the key. */
function keyHint(key: Json): string {
  return `${text(key.prefix) ?? 'bcp_ai'}…${text(key.hint) ?? ''}`;
}

/** "128K" tokens of context. */
function contextText(ctx: Ctx, tokens: unknown): string {
  const n = num(tokens);
  if (n === undefined) return '-';
  if (n >= 1_000_000)
    return `${new Intl.NumberFormat(ctx.lang).format(Math.round(n / 100_000) / 10)}M`;
  if (n >= 1_000) return `${Math.round(n / 1024)}K`;
  return String(n);
}

// ------------------------------------------------------------------ models

async function modelsCommand(ctx: Ctx, values: OptionValues): Promise<number> {
  const currency = currencyOption(optString(values, 'currency'));
  const api = await signedInApi(ctx);
  const data = dataObject(await api.request('getMeAiModels', { query: { currency } }));
  if (!Array.isArray(data.models)) throw invalidResponse();
  if (ctx.json) return emitData(ctx, data);
  const t = ctx.out.t;
  const code = data.currency;
  const models = records(data.models);
  const columns: Column<Json>[] = [
    {
      header: t('ai.column.model'),
      value: (m) => text(m.id) ?? '-',
      paint: (k, value, m) => (m.available === false ? k.faint(value) : k.violet(value)),
      priority: 5,
      flex: true,
      min: 12,
    },
    {
      header: t('ai.column.name'),
      value: (m) => text(m.name) ?? '-',
      priority: 2,
      flex: true,
      min: 10,
    },
    {
      header: t('ai.column.author'),
      value: (m) => text(m.author) ?? '-',
      paint: (k, value) => k.muted(value),
      priority: 1,
    },
    {
      header: t('ai.column.context'),
      value: (m) => contextText(ctx, m.contextTokens),
      paint: (k, value) => k.muted(value),
      priority: 1.5,
      align: 'right',
    },
    {
      header: t('ai.column.input'),
      value: (m) => money(ctx, m.inputMicrosPerM, code, 'rate'),
      priority: 4,
      align: 'right',
    },
    {
      header: t('ai.column.output'),
      value: (m) => money(ctx, m.outputMicrosPerM, code, 'rate'),
      priority: 3,
      align: 'right',
    },
  ];
  const baseUrl = text(data.baseUrl);
  showList(ctx.out, {
    items: models,
    columns,
    empty: t('ai.models.empty'),
    summary:
      models.length === 1
        ? t('ai.models.countOne', { currency: text(code) ?? '-' })
        : t('ai.models.countMany', { count: models.length, currency: text(code) ?? '-' }),
    notes: [
      t('ai.models.priceNote'),
      ...(baseUrl ? [t('ai.models.baseUrl', { url: baseUrl })] : []),
    ],
    next: [{ text: t('ai.next.createKey'), command: 'bladecp ai keys create --name <name>' }],
  });
  return ExitCode.OK;
}

// -------------------------------------------------------------------- keys

function spentText(ctx: Ctx, key: Json): string {
  const spent = money(ctx, key.spentThisMonthMicros ?? 0, key.currency);
  if (num(key.spendCapMicros) === undefined) return spent;
  return ctx.out.t('ai.spentOf', { spent, cap: money(ctx, key.spendCapMicros, key.currency) });
}

async function keysListCommand(ctx: Ctx): Promise<number> {
  const api = await signedInApi(ctx);
  const { data, keys } = await readKeys(api);
  if (ctx.json) return emitData(ctx, data);
  const t = ctx.out.t;
  const ids = shortIds(keys.map((key) => key.uuid));
  const notes: string[] = [];
  if (data.hasWallet === false) notes.push(t('ai.keys.noWallet'));
  if (text(data.baseUrl)) notes.push(t('ai.models.baseUrl', { url: text(data.baseUrl)! }));
  showList(ctx.out, {
    items: keys,
    columns: [
      {
        header: t('column.id'),
        value: (key) => ids.get(key.uuid) ?? key.uuid,
        plain: (key) => key.uuid,
        paint: (k, value) => k.violet(value),
        priority: 3,
      },
      { header: t('ai.column.name'), value: (key) => key.name, priority: 5, flex: true, min: 8 },
      {
        header: t('ai.column.key'),
        value: (key) => keyHint(key),
        paint: (k, value) => k.muted(value),
        priority: 2,
      },
      {
        header: t('ai.column.spent'),
        value: (key) => spentText(ctx, key),
        priority: 4,
        align: 'right',
      },
      statusColumn<Json>(
        t('column.status'),
        (key) => word(KEY_STATUS, ctx, key.status),
        (key) => keyTone(key.status),
        4.5,
      ),
      {
        header: t('ai.column.lastUsed'),
        value: (key) => (text(key.lastUsedAt) ? dayText(ctx, key.lastUsedAt) : t('ai.never')),
        paint: (k, value) => k.muted(value),
        priority: 1,
      },
    ],
    empty: t('ai.keys.empty'),
    summary:
      num(data.maxKeys) !== undefined
        ? t('ai.keys.countOf', { count: keys.length, max: count(ctx, data.maxKeys) })
        : keys.length === 1
          ? t('ai.keys.countOne')
          : t('ai.keys.countMany', { count: keys.length }),
    notes,
    next:
      keys.length === 0
        ? [{ text: t('ai.next.createKey'), command: 'bladecp ai keys create --name <name>' }]
        : [],
  });
  return ExitCode.OK;
}

/** `--model` given more than once: the allowed models, without repeats. */
function modelsOption(values: OptionValues): string[] {
  const models: string[] = [];
  for (const raw of optList(values, 'model')) {
    for (const part of raw.split(',')) {
      const id = part.trim();
      if (id && !models.includes(id)) models.push(id);
    }
  }
  return models;
}

function keyDetail(ctx: Ctx, body: Json, currency: unknown): string[] {
  const t = ctx.out.t;
  const lines: string[] = [];
  if (typeof body.name === 'string') lines.push(t('ai.change.name', { name: body.name }));
  if (body.spendCapMicros === null) lines.push(t('ai.change.noCap'));
  else if (typeof body.spendCapMicros === 'number') {
    lines.push(t('ai.change.cap', { cap: money(ctx, body.spendCapMicros, currency) }));
  }
  if (body.allowedModels === null) lines.push(t('ai.change.allModels'));
  else if (Array.isArray(body.allowedModels)) {
    lines.push(t('ai.change.models', { models: body.allowedModels.join(', ') }));
  }
  return lines;
}

/**
 * The key text is in this answer only (the API keeps no copy, so a repeated
 * request cannot return it). After a network failure the CLI lists the keys
 * before trying again: when the key is there, it was created and its text is
 * lost; when it is not, the request is sent once more.
 */
async function createKey(api: BladecpApi, name: string, body: Json): Promise<Json> {
  const send = async () => dataObject(await api.request('postMeAiKeys', { body, retry: 'once' }));
  try {
    return await send();
  } catch (error) {
    if (!(error instanceof NetworkError)) throw error;
    let created: boolean;
    try {
      created = (await readKeys(api)).keys.some((key) => key.name === name);
    } catch {
      throw new CliError(
        'error.modelKeyUnknown',
        { name },
        {
          exitCode: ExitCode.NETWORK,
          code: 'model_key_unconfirmed',
          hint: { key: 'ai.hint.checkKeys' },
        },
      );
    }
    if (created) {
      throw new CliError(
        'error.modelKeyLost',
        { name },
        {
          exitCode: ExitCode.NETWORK,
          code: 'model_key_lost',
          hint: { key: 'ai.hint.revokeLost', vars: { name: shellArg(name) } },
        },
      );
    }
    return send();
  }
}

async function keysCreateCommand(ctx: Ctx, values: OptionValues): Promise<number> {
  const name = optString(values, 'name')?.trim();
  if (!name) throw usageError('error.missingOption', { option: '--name' });
  const cap = amountOption(values, 'spend-cap', false);
  const models = modelsOption(values);
  const expires = rangeOption(values, 'expires-in', 1, 3650);
  const body: Json = {
    name,
    ...(cap !== undefined ? { spendCapMicros: cap } : {}),
    ...(models.length > 0 ? { allowedModels: models } : {}),
    ...(expires !== undefined ? { expiresInDays: expires } : {}),
  };
  const api = await signedInApi(ctx);
  const data = await createKey(api, name, body);
  const key = record(data.key);
  const plaintext = text(data.plaintext);
  if (!plaintext) throw invalidResponse();
  // For scripts and agents the JSON carries the text: it is the only time it exists.
  if (ctx.json) {
    ctx.out.reveal(plaintext);
    return emitData(ctx, data);
  }
  const t = ctx.out.t;
  const shownName = text(key.name) ?? name;
  const note = t('ai.keys.secretNote');
  if (ctx.out.rich) {
    const details: DetailRow[] = [];
    if (num(key.spendCapMicros) !== undefined) {
      details.push([t('ai.label.cap'), money(ctx, key.spendCapMicros, key.currency)]);
    }
    showDone(ctx.out, { text: t('ai.keys.created', { name: shownName }) });
    showOnce(ctx.out, { label: t('ai.keys.secretLabel'), value: plaintext, note });
    showDetail(ctx.out, {
      title: t('ai.keys.useTitle'),
      rows: [
        ...(text(data.baseUrl) ? [[t('ai.label.baseUrl'), text(data.baseUrl)!] as DetailRow] : []),
        ...details,
      ],
    });
  } else {
    // stdout gets the key alone (`key=$(bladecp ai keys create --name ci)`).
    ctx.out.info(t('ai.keys.createdPlain', { name: shownName, id: text(key.uuid) ?? '-' }));
    showOnce(ctx.out, { label: t('ai.keys.secretLabel'), value: plaintext, note });
  }
  return ExitCode.OK;
}

async function keysUpdateCommand(ctx: Ctx, arg: string, values: OptionValues): Promise<number> {
  const body: Json = {};
  const name = optString(values, 'name');
  if (name !== undefined) {
    if (!name.trim()) throw usageError('error.missingOption', { option: '--name' });
    body.name = name.trim();
  }
  const cap = amountOption(values, 'spend-cap', true);
  if (cap !== undefined) body.spendCapMicros = cap;
  const models = modelsOption(values);
  const allModels = optFlag(values, 'all-models');
  if (allModels && models.length > 0) throw usageError('ai.error.modelsConflict');
  if (allModels) body.allowedModels = null;
  else if (models.length > 0) body.allowedModels = models;
  if (Object.keys(body).length === 0) throw usageError('ai.error.nothingToChange');
  const api = await signedInApi(ctx);
  const key = await findByIdOrName(arg, (await readKeys(api)).keys);
  const t = ctx.out.t;
  const { go, asked } = await confirmAction(ctx, {
    question: t('ai.keys.updateQuestion', { name: key.name }),
    detail: keyDetail(ctx, body, key.currency),
    yes: optFlag(values, 'yes'),
    defaultYes: true,
  });
  if (!go) {
    showDone(ctx.out, { text: t('ai.declined'), tone: 'faint', afterQuestion: asked });
    return ExitCode.OK;
  }
  const updated = dataObject(
    await api.request('patchMeAiKeysByUuid', { params: { uuid: key.uuid }, body }),
  );
  if (ctx.json) return emitData(ctx, updated);
  showDone(ctx.out, {
    text: t('ai.keys.updated', { name: text(updated.name) ?? key.name }),
    afterQuestion: asked,
    next: [{ text: t('ai.next.keys'), command: 'bladecp ai keys' }],
  });
  return ExitCode.OK;
}

async function keysRevokeCommand(ctx: Ctx, arg: string, values: OptionValues): Promise<number> {
  const api = await signedInApi(ctx);
  const key = await findByIdOrName(arg, (await readKeys(api)).keys);
  const t = ctx.out.t;
  const { go, asked } = await confirmAction(ctx, {
    question: t('ai.keys.revokeQuestion', { name: key.name }),
    detail: [t('ai.keys.revokeDetail')],
    yes: optFlag(values, 'yes'),
    defaultYes: false,
  });
  if (!go) {
    showDone(ctx.out, { text: t('ai.declined'), tone: 'faint', afterQuestion: asked });
    return ExitCode.OK;
  }
  const data = dataObject(
    await api.request('deleteMeAiKeysByUuid', { params: { uuid: key.uuid } }),
  );
  if (ctx.json) return emitData(ctx, { ...data, uuid: key.uuid, name: key.name });
  showDone(ctx.out, {
    text: t('ai.keys.revoked', { name: key.name }),
    afterQuestion: asked,
    next: [{ text: t('ai.next.hubKeys'), command: aiKeysPageUrl(ctx.hubUrl) }],
  });
  return ExitCode.OK;
}

// ------------------------------------------------------------------- usage

function totalsText(ctx: Ctx, totals: Json, currency: unknown): string {
  const t = ctx.out.t;
  const requests = num(totals.requests) ?? 0;
  return t(requests === 1 ? 'ai.usage.totalsOne' : 'ai.usage.totalsMany', {
    requests: count(ctx, requests),
    spend: money(ctx, totals.saleMicros ?? 0, currency),
  });
}

function tokensText(ctx: Ctx, totals: Json): string {
  return ctx.out.t('ai.usage.tokens', {
    input: count(ctx, totals.inputTokens ?? 0),
    output: count(ctx, totals.outputTokens ?? 0),
  });
}

async function usageCommand(ctx: Ctx, values: OptionValues): Promise<number> {
  const days = rangeOption(values, 'days', 1, 90) ?? 14;
  const api = await signedInApi(ctx);
  const data = dataObject(await api.request('getMeAiUsage', { query: { days } }));
  if (ctx.json) return emitData(ctx, data);
  const t = ctx.out.t;
  const code = data.currency;
  const totals = record(data.totals);
  const rows: DetailRow[] = [
    [t('ai.usage.today'), totalsText(ctx, record(data.today), code)],
    [t('ai.usage.month'), totalsText(ctx, record(data.monthToDate), code)],
    [t('ai.usage.period', { days }), totalsText(ctx, totals, code)],
    [t('ai.usage.tokensLabel'), tokensText(ctx, totals)],
  ];
  const errors = num(totals.errors) ?? 0;
  if (errors > 0) rows.push([t('ai.usage.errors'), count(ctx, errors)]);
  const byModel = records(data.byModel);
  const byKey = records(data.byKey);
  showDetail(ctx.out, {
    title: t('ai.usage.title', { days }),
    rows,
    sections: [
      {
        title: t('ai.usage.byModel'),
        rows: byModel
          .slice(0, 10)
          .map((m): DetailRow => [text(m.name) ?? text(m.model) ?? '-', totalsText(ctx, m, code)]),
      },
      {
        title: t('ai.usage.byKey'),
        rows: byKey
          .slice(0, 10)
          .map((k): DetailRow => [usageKeyName(ctx, k), totalsText(ctx, k, code)]),
      },
    ],
    notes: (num(totals.requests) ?? 0) === 0 ? [t('ai.usage.none')] : [],
  });
  return ExitCode.OK;
}

/** The name of a key in the usage, marked when it was revoked. */
function usageKeyName(ctx: Ctx, key: Json): string {
  const name = text(key.name) ?? '-';
  return key.revoked === true ? ctx.out.t('ai.usage.revoked', { name }) : name;
}

// ------------------------------------------------------------------ limits

function capText(ctx: Ctx, micros: unknown, currency: unknown): string {
  return num(micros) === undefined ? ctx.out.t('ai.limits.none') : money(ctx, micros, currency);
}

async function limitsCommand(ctx: Ctx): Promise<number> {
  const api = await signedInApi(ctx);
  const data = dataObject(await api.request('getMeAiLimits'));
  if (ctx.json) return emitData(ctx, data);
  const t = ctx.out.t;
  const code = data.currency;
  const budget = record(data.budget);
  const ceiling = record(data.ceiling);
  showDetail(ctx.out, {
    title: t('ai.limits.title'),
    status: {
      label: t('label.status'),
      text: data.status === 'blocked' ? t('ai.limits.blocked') : t('ai.limits.active'),
      tone: data.status === 'blocked' ? 'err' : 'ok',
    },
    rows: [
      [t('ai.limits.daily'), capText(ctx, data.dailySpendCapMicros, code)],
      [t('ai.limits.monthly'), capText(ctx, data.monthlySpendCapMicros, code)],
      [t('ai.limits.rpm'), count(ctx, data.requestsPerMinute)],
      [t('ai.limits.tpm'), count(ctx, data.tokensPerMinute)],
      [t('ai.limits.concurrent'), count(ctx, data.concurrentRequests)],
    ],
    sections: [
      {
        title: t('ai.limits.budget'),
        rows: [
          [t('ai.limits.daily'), capText(ctx, budget.dailyMicros, code)],
          [t('ai.limits.monthly'), capText(ctx, budget.monthlyMicros, code)],
        ],
      },
      {
        title: t('ai.limits.ceiling'),
        rows: [
          [t('ai.limits.daily'), capText(ctx, ceiling.dailyMicros, code)],
          [t('ai.limits.monthly'), capText(ctx, ceiling.monthlyMicros, code)],
        ],
      },
    ],
    notes: [t('ai.limits.note')],
    next: [
      { text: t('ai.next.limitsSet'), command: 'bladecp ai limits set --daily 5 --monthly 100' },
    ],
  });
  return ExitCode.OK;
}

async function limitsSetCommand(ctx: Ctx, values: OptionValues): Promise<number> {
  const daily = amountOption(values, 'daily', true);
  const monthly = amountOption(values, 'monthly', true);
  if (daily === undefined && monthly === undefined) {
    throw usageError('error.missingOption', { option: '--daily / --monthly' });
  }
  const api = await signedInApi(ctx);
  // The API takes both values; the one not given keeps the budget of now.
  const current = dataObject(await api.request('getMeAiLimits'));
  const budget = record(current.budget);
  const body = {
    dailySpendCapMicros: daily !== undefined ? daily : (num(budget.dailyMicros) ?? null),
    monthlySpendCapMicros: monthly !== undefined ? monthly : (num(budget.monthlyMicros) ?? null),
  };
  const t = ctx.out.t;
  const code = current.currency;
  const { go, asked } = await confirmAction(ctx, {
    question: t('ai.limits.setQuestion'),
    detail: [
      t('ai.limits.setDaily', { amount: capText(ctx, body.dailySpendCapMicros, code) }),
      t('ai.limits.setMonthly', { amount: capText(ctx, body.monthlySpendCapMicros, code) }),
    ],
    yes: optFlag(values, 'yes'),
    defaultYes: true,
  });
  if (!go) {
    showDone(ctx.out, { text: t('ai.declined'), tone: 'faint', afterQuestion: asked });
    return ExitCode.OK;
  }
  const data = dataObject(await api.request('putMeAiLimits', { body }));
  if (ctx.json) return emitData(ctx, data);
  const saved = record(data.budget);
  showDone(ctx.out, {
    text: t('ai.limits.saved', {
      daily: capText(ctx, saved.dailyMicros ?? body.dailySpendCapMicros, data.currency ?? code),
      monthly: capText(
        ctx,
        saved.monthlyMicros ?? body.monthlySpendCapMicros,
        data.currency ?? code,
      ),
    }),
    afterQuestion: asked,
    next: [{ text: t('ai.next.limits'), command: 'bladecp ai limits' }],
  });
  return ExitCode.OK;
}

export const handlers: Handlers = {
  'ai.models': (ctx, { values }) => modelsCommand(ctx, values),
  'ai.keys.list': (ctx) => keysListCommand(ctx),
  'ai.keys.create': (ctx, { values }) => keysCreateCommand(ctx, values),
  'ai.keys.update': (ctx, { args, values }) => keysUpdateCommand(ctx, args[0]!, values),
  'ai.keys.revoke': (ctx, { args, values }) => keysRevokeCommand(ctx, args[0]!, values),
  'ai.usage': (ctx, { values }) => usageCommand(ctx, values),
  'ai.limits': (ctx) => limitsCommand(ctx),
  'ai.limits.set': (ctx, { values }) => limitsSetCommand(ctx, values),
};
