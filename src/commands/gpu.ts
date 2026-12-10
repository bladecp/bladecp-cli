// `bladecp gpu`: GPU machines on demand, paid from the balance. Reading
// (catalog, machines, sessions, spend, SSH keys) needs the gpu:read scope;
// creating and changing machines needs gpu:write, which a key only has when
// the person turned on actions that spend money in the Hub.

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';

import { type BladecpApi, dataList, dataObject, invalidResponse, type Json } from '../api.js';
import type { OptionValues } from '../args.js';
import type { Ctx } from '../context.js';
import { gpuPageUrl } from '../endpoints.js';
import { ApiError, CliError, ExitCode } from '../errors.js';
import { formatDate, shortIds, type Tone } from '../format.js';
import type { MessageKey } from '../i18n/index.js';
import { safeText } from '../sanitize.js';
import { select } from '../ui/interact.js';
import { kit } from '../ui/kit.js';
import {
  type Column,
  type DetailRow,
  type Next,
  showDetail,
  showDone,
  showList,
  statusColumn,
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
  count,
  dayText,
  findByIdOrName,
  minutesText,
  money,
  num,
  record,
  records,
  text,
  word,
} from './usage-common.js';

// ------------------------------------------------------------------ reading

interface Machine extends Json {
  uuid: string;
  name: string;
  state: string;
}

function checkMachine(entry: Json): Machine {
  if (typeof entry.uuid !== 'string' || entry.uuid === '') throw invalidResponse();
  return {
    ...entry,
    uuid: entry.uuid,
    name: text(entry.name) ?? entry.uuid,
    state: text(entry.state) ?? 'requested',
  };
}

interface Flavor extends Json {
  uuid: string;
  name: string;
}

function checkFlavor(entry: Json): Flavor {
  if (typeof entry.uuid !== 'string' || entry.uuid === '') throw invalidResponse();
  return { ...entry, uuid: entry.uuid, name: text(entry.gpuLabel) ?? entry.uuid };
}

interface SshKey extends Json {
  uuid: string;
  name: string;
}

function checkSshKey(entry: Json): SshKey {
  if (typeof entry.uuid !== 'string' || entry.uuid === '') throw invalidResponse();
  return { ...entry, uuid: entry.uuid, name: text(entry.name) ?? entry.uuid };
}

async function listMachines(api: BladecpApi, all = false): Promise<Machine[]> {
  return dataList(
    await api.request('getMeGpuInstances', { query: all ? { includeDeleted: true } : {} }),
  ).map(checkMachine);
}

async function listSshKeys(api: BladecpApi): Promise<SshKey[]> {
  return dataList(await api.request('getMeGpuSsh-keys')).map(checkSshKey);
}

async function readCatalog(api: BladecpApi, currency?: string): Promise<Json> {
  const data = dataObject(await api.request('getMeGpuCatalog', { query: { currency } }));
  if (!Array.isArray(data.flavors)) throw invalidResponse();
  return data;
}

/** The machine the person named (ID, start of the ID or name). */
async function findMachine(api: BladecpApi, value: string): Promise<Machine> {
  return findByIdOrName(value, await listMachines(api));
}

// ------------------------------------------------------------------- words

const STATE_KEYS: Record<string, MessageKey> = {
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

/** On: green. Changing: amber. Hibernated: violet (it comes back). Gone: faint. Broken: red. */
export function stateTone(state: string): Tone {
  if (state === 'running') return 'ok';
  if (state === 'hibernated') return 'violet';
  if (state === 'deleted' || state === 'deleting') return 'faint';
  if (/^(failed|degraded|lost|provider_suspended)$/.test(state)) return 'err';
  return 'warn';
}

const RECIPE_KEYS: Record<string, MessageKey> = {
  none: 'gpu.recipe.none',
  jupyter: 'gpu.recipe.jupyter',
};

/** "A100" or "2x H100", with the memory when there is room for it. */
function cardText(flavor: Json, withMemory = false): string {
  const label = text(flavor.gpuLabel) ?? '-';
  const cards = num(flavor.gpuCount) ?? 1;
  const base = cards > 1 ? `${cards}x ${label}` : label;
  const vram = num(flavor.vramGb);
  return withMemory && vram !== undefined ? `${base} · ${vram} GB` : base;
}

function perHour(ctx: Ctx, micros: unknown, currency: unknown): string {
  if (num(micros) === undefined) return '-';
  return ctx.out.t('gpu.perHour', { price: money(ctx, micros, currency, 'rate') });
}

const short = (ids: string[]) => shortIds(ids);

// ---------------------------------------------------------------- commands

async function catalogCommand(ctx: Ctx, values: OptionValues): Promise<number> {
  const currency = currencyOption(optString(values, 'currency'));
  const api = await signedInApi(ctx);
  const data = await readCatalog(api, currency);
  const flavors = records(data.flavors).map(checkFlavor);
  if (ctx.json) return emitData(ctx, data);
  const t = ctx.out.t;
  const code = data.currency;
  const ids = short(flavors.map((f) => f.uuid));
  const columns: Column<Flavor>[] = [
    {
      header: t('column.id'),
      value: (f) => ids.get(f.uuid) ?? f.uuid,
      plain: (f) => f.uuid,
      paint: (k, value) => k.violet(value),
      priority: 4,
    },
    {
      header: t('gpu.column.card'),
      value: (f) => cardText(f),
      priority: 5,
      flex: true,
      min: 6,
    },
    {
      header: t('gpu.column.vram'),
      value: (f) => `${count(ctx, f.vramGb)} GB`,
      paint: (k, value) => k.muted(value),
      priority: 2,
      align: 'right',
    },
    {
      header: t('gpu.column.machine'),
      value: (f) => t('gpu.machineSpec', { vcpu: count(ctx, f.vcpu), ram: count(ctx, f.ramGb) }),
      paint: (k, value) => k.muted(value),
      priority: 1,
    },
    {
      header: t('gpu.column.region'),
      value: (f) => text(f.region) ?? '-',
      paint: (k, value) => k.muted(value),
      priority: 1.5,
    },
    {
      header: t('gpu.column.price'),
      value: (f) => perHour(ctx, f.hourMicros, code),
      priority: 4.5,
      align: 'right',
    },
    {
      header: t('gpu.column.hibernated'),
      value: (f) => perHour(ctx, f.hibernatedHourMicros, code),
      paint: (k, value) => k.muted(value),
      priority: 2.5,
      align: 'right',
    },
    {
      header: t('gpu.column.toStart'),
      value: (f) => money(ctx, f.requiredMicros, code),
      paint: (k, value) => k.muted(value),
      priority: 2,
      align: 'right',
    },
    statusColumn(
      t('gpu.column.stock'),
      (f) => (f.inStock === false ? t('gpu.stock.out') : t('gpu.stock.in')),
      (f) => (f.inStock === false ? 'faint' : 'ok'),
      3,
    ),
  ];
  const notes: string[] = [];
  const wallet = data.wallet === null ? null : record(data.wallet);
  if (wallet === null) notes.push(t('gpu.catalog.noWallet'));
  else
    notes.push(
      t('gpu.catalog.balance', {
        amount: money(ctx, wallet.availableMicros, wallet.currency, 'balance'),
      }),
    );
  const limits = record(data.limits);
  if (num(limits.maxConcurrentMachines) !== undefined) {
    notes.push(
      t('gpu.catalog.live', {
        live: count(ctx, limits.liveMachines ?? 0),
        max: count(ctx, limits.maxConcurrentMachines),
      }),
    );
  }
  notes.push(t('gpu.catalog.reserveNote'));
  if (record(data.gate).open === false) notes.push(t('gpu.catalog.gateClosed'));
  const first = flavors.find((f) => f.inStock !== false);
  showList(ctx.out, {
    items: flavors,
    columns,
    empty: t('gpu.catalog.empty'),
    summary:
      flavors.length === 1
        ? t('gpu.catalog.countOne', { currency: text(code) ?? '-' })
        : t('gpu.catalog.countMany', { count: flavors.length, currency: text(code) ?? '-' }),
    notes,
    next: first
      ? [
          {
            text: t('gpu.next.create'),
            command: `bladecp gpu create --flavor ${ids.get(first.uuid) ?? first.uuid}`,
          },
        ]
      : [],
  });
  return ExitCode.OK;
}

async function listCommand(ctx: Ctx, values: OptionValues): Promise<number> {
  const all = optFlag(values, 'all');
  const api = await signedInApi(ctx);
  const body = await api.request('getMeGpuInstances', {
    query: all ? { includeDeleted: true } : {},
  });
  const machines = dataList(body).map(checkMachine);
  if (ctx.json) return emitData(ctx, dataList(body));
  const t = ctx.out.t;
  const ids = short(machines.map((m) => m.uuid));
  const columns: Column<Machine>[] = [
    {
      header: t('column.id'),
      value: (m) => ids.get(m.uuid) ?? m.uuid,
      plain: (m) => m.uuid,
      paint: (k, value) => k.violet(value),
      priority: 4,
    },
    { header: t('gpu.column.name'), value: (m) => m.name, priority: 5, flex: true, min: 8 },
    {
      header: t('gpu.column.card'),
      value: (m) => cardText(record(m.flavor)),
      paint: (k, value) => k.muted(value),
      priority: 2,
      flex: true,
      min: 6,
    },
    statusColumn(
      t('column.status'),
      (m) => word(STATE_KEYS, ctx, m.state),
      (m) => stateTone(m.state),
      4.5,
    ),
    {
      header: t('gpu.column.price'),
      value: (m) => {
        const price = record(m.price);
        const hibernated = m.state === 'hibernated' || m.state === 'hibernating';
        return perHour(ctx, hibernated ? price.hibernatedHourMicros : price.hourMicros, m.currency);
      },
      priority: 3,
      align: 'right',
    },
  ];
  showList(ctx.out, {
    items: machines,
    columns,
    empty: t('gpu.list.empty'),
    summary:
      machines.length === 1
        ? t('gpu.list.countOne')
        : t('gpu.list.countMany', { count: machines.length }),
    next:
      machines.length === 0
        ? [{ text: t('gpu.next.catalog'), command: 'bladecp gpu catalog' }]
        : [
            {
              text: t('gpu.next.show'),
              command: `bladecp gpu show ${shellArg(machines[0]!.name)}`,
            },
          ],
  });
  return ExitCode.OK;
}

/** A part of `gpu show` that may be missing: the machine still shows without it. */
async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 429)) throw error;
    if (error instanceof ApiError || error instanceof CliError) return null;
    throw error;
  }
}

function machineRows(ctx: Ctx, m: Machine): DetailRow[] {
  const t = ctx.out.t;
  const flavor = m.flavor === null ? null : record(m.flavor);
  const price = m.price === null ? null : record(m.price);
  const next = m.nextPrice === null ? null : record(m.nextPrice);
  const image = m.image === null ? null : record(m.image);
  const session = m.session === null ? null : record(m.session);
  const holds = record(m.holds);
  const rows: DetailRow[] = [[t('label.id'), m.uuid]];
  if (flavor) {
    rows.push([t('gpu.label.card'), `${cardText(flavor, true)} · ${text(flavor.region) ?? '-'}`]);
    rows.push([
      t('gpu.label.machine'),
      t('gpu.machineSpecDisk', {
        vcpu: count(ctx, flavor.vcpu),
        ram: count(ctx, flavor.ramGb),
        disk: count(ctx, flavor.diskGb),
      }),
    ]);
  }
  if (image)
    rows.push([
      t('gpu.label.image'),
      `${text(image.os) ?? ''} ${text(image.version) ?? ''}`.trim() || '-',
    ]);
  rows.push([t('gpu.label.recipe'), word(RECIPE_KEYS, ctx, m.recipe)]);
  const keys = Array.isArray(m.sshKeyNames)
    ? m.sshKeyNames.filter((n) => typeof n === 'string')
    : [];
  if (keys.length > 0) rows.push([t('gpu.label.sshKeys'), keys.join(', ')]);
  if (price) {
    rows.push([
      t('gpu.label.price'),
      t('gpu.priceBoth', {
        on: perHour(ctx, price.hourMicros, m.currency),
        hibernated: perHour(ctx, price.hibernatedHourMicros, m.currency),
      }),
    ]);
  }
  if (next) {
    rows.push([
      t('gpu.label.nextPrice'),
      t('gpu.nextPrice', {
        price: perHour(ctx, next.hourMicros, m.currency),
        date: dayText(ctx, next.effectiveFrom),
      }),
    ]);
  }
  if (session) {
    rows.push([
      t('gpu.label.session'),
      t('gpu.sessionNow', {
        time: minutesText(ctx, session.minutes),
        cost: money(ctx, session.costMicros, m.currency),
      }),
    ]);
  }
  const held = (num(holds.runtimeMicros) ?? 0) + (num(holds.diskMicros) ?? 0);
  if (held > 0) rows.push([t('gpu.label.reserved'), money(ctx, held, m.currency)]);
  if (num(m.autonomyMinutes) !== undefined) {
    rows.push([t('gpu.label.autonomy'), minutesText(ctx, m.autonomyMinutes)]);
  }
  if (num(m.hibernatesInMinutes) !== undefined) {
    rows.push([t('gpu.label.hibernatesIn'), minutesText(ctx, m.hibernatesInMinutes)]);
  }
  if (text(m.hibernatedAt) && m.state === 'hibernated') {
    rows.push([t('gpu.label.hibernatedAt'), formatDate(text(m.hibernatedAt), ctx.lang)]);
  }
  if (text(m.deleteAfter)) {
    rows.push([t('gpu.label.deleteAfter'), formatDate(text(m.deleteAfter), ctx.lang)]);
  }
  rows.push([t('label.created'), formatDate(text(m.createdAt), ctx.lang)]);
  return rows;
}

function connectRows(ctx: Ctx, m: Machine): DetailRow[] {
  const t = ctx.out.t;
  const connect = record(m.connect);
  const rows: DetailRow[] = [];
  const ssh = text(connect.sshCommand);
  if (ssh && connect.networkReady !== false) rows.push([t('gpu.label.ssh'), ssh]);
  const tunnel = text(connect.jupyterTunnelCommand);
  if (tunnel && connect.networkReady !== false) rows.push([t('gpu.label.tunnel'), tunnel]);
  const jupyter = text(connect.jupyterUrl);
  if (jupyter && connect.networkReady !== false) rows.push([t('gpu.label.jupyter'), jupyter]);
  return rows;
}

/** What to do next with a machine, by its state. */
function machineNext(ctx: Ctx, m: Machine): Next[] {
  const t = ctx.out.t;
  const name = shellArg(m.name);
  if (m.state === 'running') {
    return [{ text: t('gpu.next.hibernate'), command: `bladecp gpu hibernate ${name}` }];
  }
  if (m.state === 'hibernated') {
    return [{ text: t('gpu.next.restore'), command: `bladecp gpu restore ${name}` }];
  }
  if (stateTone(m.state) === 'warn') {
    return [{ text: t('gpu.next.wait'), command: `bladecp gpu show ${name}` }];
  }
  return [];
}

async function showCommand(ctx: Ctx, arg: string): Promise<number> {
  const api = await signedInApi(ctx);
  const found = await findMachine(api, arg);
  const params = { uuid: found.uuid };
  const raw = dataObject(await api.request('getMeGpuInstancesByUuid', { params }));
  const machine = checkMachine(raw);
  const sessions = await optional(async () =>
    dataList(await api.request('getMeGpuInstancesByUuidSessions', { params })),
  );
  const spend = await optional(async () =>
    dataObject(await api.request('getMeGpuInstancesByUuidSpend', { params, query: { days: 7 } })),
  );
  if (ctx.json) return emitData(ctx, { instance: raw, sessions, spend });
  const t = ctx.out.t;
  const connect = connectRows(ctx, machine);
  const sections: { title: string; rows: DetailRow[] }[] = [
    { title: t('gpu.section.connect'), rows: connect },
  ];
  if (spend) {
    const days = records(spend.days);
    const week = days.reduce((sum, day) => sum + (num(day.totalMicros) ?? 0), 0);
    sections.push({
      title: t('gpu.section.spend'),
      rows: [
        [t('gpu.label.lastDays', { days: 7 }), money(ctx, week, spend.currency)],
        [t('gpu.label.thisMonth'), money(ctx, spend.monthMicros, spend.currency)],
      ],
    });
  }
  if (sessions && sessions.length > 0) {
    sections.push({
      title: t('gpu.section.sessions'),
      rows: sessions.slice(0, 5).map(
        (s): DetailRow => [
          formatDate(text(s.startedAt), ctx.lang),
          t(text(s.endedAt) ? 'gpu.sessionDone' : 'gpu.sessionOpen', {
            time: minutesText(ctx, s.minutes),
            cost: money(ctx, s.costMicros, s.currency ?? machine.currency),
          }),
        ],
      ),
    });
  }
  const notes: string[] = [];
  if (connect.length === 0 && stateTone(machine.state) !== 'faint') {
    notes.push(t('gpu.show.noAddress'));
  }
  showDetail(ctx.out, {
    title: machine.name,
    status: {
      label: t('label.status'),
      text: word(STATE_KEYS, ctx, machine.state),
      tone: stateTone(machine.state),
    },
    rows: machineRows(ctx, machine),
    sections,
    notes,
    next: machineNext(ctx, machine),
  });
  return ExitCode.OK;
}

// ------------------------------------------------------------------ create

const RECIPES = ['none', 'jupyter'] as const;

/** The card asked for: its ID, the start of it, or its name ("A100") when only one has it. */
function pickFlavor(flavors: Flavor[], value: string): Flavor {
  const wanted = value.trim().toLowerCase();
  const byUuid = flavors.filter(
    (f) => f.uuid.toLowerCase().startsWith(wanted) && wanted.length >= 4,
  );
  if (byUuid.length === 1) return byUuid[0]!;
  const byName = flavors.filter(
    (f) => cardText(f).toLowerCase() === wanted || f.name.toLowerCase() === wanted,
  );
  const inStock = byName.filter((f) => f.inStock !== false);
  if (inStock.length === 1) return inStock[0]!;
  if (byName.length === 1) return byName[0]!;
  throw new CliError(
    'gpu.error.flavor',
    { value },
    {
      exitCode: ExitCode.USAGE,
      code: 'usage',
      hint: { key: 'gpu.hint.catalog' },
      ...(byUuid.length + byName.length > 1
        ? { details: { matches: [...byUuid, ...byName].slice(0, 10).map((f) => f.uuid) } }
        : {}),
    },
  );
}

async function chooseFlavor(ctx: Ctx, data: Json, flavors: Flavor[]): Promise<Flavor> {
  const t = ctx.out.t;
  const offered = flavors.filter((f) => f.inStock !== false);
  if (offered.length === 0) {
    throw new CliError(
      'error.gpuNoStock',
      {},
      { exitCode: ExitCode.REJECTED, code: 'no_stock', hint: { key: 'gpu.hint.catalog' } },
    );
  }
  if (!ctx.interactive) throw usageError('error.missingOption', { option: '--flavor' });
  const k = kit(ctx.out, 'err');
  ctx.out.info('');
  const index = await select(ctx, k, {
    title: t('gpu.ask.flavor'),
    items: offered.map(
      (f) =>
        `${safeText(cardText(f, true))}   ${k.accent(perHour(ctx, f.hourMicros, data.currency))}   ${k.muted(safeText(text(f.region) ?? ''))}`,
    ),
  });
  return offered[index]!;
}

async function chooseSshKeys(ctx: Ctx, keys: SshKey[], given: string[]): Promise<SshKey[]> {
  if (given.length > 0) {
    const chosen: SshKey[] = [];
    for (const value of given) {
      const key = await findByIdOrName(value, keys).catch((error: unknown) => {
        if (error instanceof ApiError && error.status === 404) {
          throw usageError('gpu.error.sshKey', { value });
        }
        throw error;
      });
      if (!chosen.includes(key)) chosen.push(key);
    }
    if (chosen.length > 5) throw usageError('gpu.error.tooManyKeys', { count: chosen.length });
    return chosen;
  }
  if (keys.length === 0) {
    throw new CliError(
      'gpu.error.noSshKeys',
      {},
      { exitCode: ExitCode.USAGE, code: 'usage', hint: { key: 'gpu.hint.sshAdd' } },
    );
  }
  if (keys.length === 1) return [keys[0]!];
  if (!ctx.interactive) throw usageError('error.missingOption', { option: '--ssh-key' });
  const k = kit(ctx.out, 'err');
  const index = await select(ctx, k, {
    title: ctx.out.t('gpu.ask.sshKey'),
    items: keys.map(
      (key) => `${safeText(key.name)}   ${k.muted(safeText(text(key.fingerprint) ?? ''))}`,
    ),
  });
  return [keys[index]!];
}

async function createCommand(ctx: Ctx, values: OptionValues): Promise<number> {
  const t = ctx.out.t;
  const recipe = optString(values, 'recipe')?.trim().toLowerCase() ?? 'none';
  if (!(RECIPES as readonly string[]).includes(recipe)) {
    throw usageError('gpu.error.recipe', { value: optString(values, 'recipe') ?? '' });
  }
  const yes = optFlag(values, 'yes');
  const flavorArg = optString(values, 'flavor');
  const api = await signedInApi(ctx);
  const [data, keys] = await Promise.all([readCatalog(api), listSshKeys(api)]);
  const flavors = records(data.flavors).map(checkFlavor);
  const flavor = flavorArg
    ? pickFlavor(flavors, flavorArg)
    : await chooseFlavor(ctx, data, flavors);
  const chosenKeys = await chooseSshKeys(ctx, keys, optList(values, 'ssh-key'));
  const name = optString(values, 'name')?.trim() || text(data.suggestedName) || 'gpu-01';
  const code = data.currency;
  const wallet = data.wallet === null ? null : record(data.wallet);
  const keyNames = chosenKeys.map((key) => key.name).join(', ');
  // Money leaves the balance: without a terminal, --yes says the price was seen.
  if (!ctx.interactive && !yes) {
    throw new CliError(
      'error.confirmationRequired',
      {
        command: [
          'bladecp gpu create',
          `--flavor ${flavor.uuid}`,
          `--name ${shellArg(name)}`,
          ...(recipe !== 'none' ? [`--recipe ${recipe}`] : []),
          ...chosenKeys.map((key) => `--ssh-key ${key.uuid}`),
          '--yes',
        ].join(' '),
      },
      { exitCode: ExitCode.USAGE, code: 'confirmation_required' },
    );
  }
  const { go, asked } = await confirmAction(ctx, {
    question: t('gpu.create.question', { name }),
    detail: [
      `${cardText(flavor, true)} · ${text(flavor.region) ?? '-'}`,
      t('gpu.priceBoth', {
        on: perHour(ctx, flavor.hourMicros, code),
        hibernated: perHour(ctx, flavor.hibernatedHourMicros, code),
      }),
      t('gpu.create.reserve', { amount: money(ctx, flavor.requiredMicros, code) }),
      ...(wallet
        ? [
            t('gpu.create.balance', {
              amount: money(ctx, wallet.availableMicros, wallet.currency, 'balance'),
            }),
          ]
        : []),
      t('gpu.create.keys', { keys: keyNames }),
      ...(recipe === 'jupyter' ? [t('gpu.create.jupyter')] : []),
    ],
    yes,
    defaultYes: true,
  });
  if (!go) {
    showDone(ctx.out, { text: t('gpu.declined'), tone: 'faint', afterQuestion: asked });
    return ExitCode.OK;
  }
  const answer = await api.request<Json>('postMeGpuInstances', {
    body: {
      name,
      flavorUuid: flavor.uuid,
      recipe,
      sshKeyUuids: chosenKeys.map((key) => key.uuid),
    },
    idempotencyKey: randomUUID(),
  });
  const created = dataObject(answer);
  const machine = checkMachine(created);
  if (ctx.json) {
    return emitData(ctx, { instance: created, replayed: answer.replayed === true });
  }
  showDone(ctx.out, {
    text: t('gpu.created', { name: machine.name }),
    afterQuestion: asked,
    next: [
      { text: t('gpu.createdNext'), command: `bladecp gpu show ${shellArg(machine.name)}` },
      { text: t('gpu.next.hub'), command: gpuPageUrl(ctx.hubUrl, machine.uuid) },
    ],
  });
  return ExitCode.OK;
}

// --------------------------------------------------------------- lifecycle

type Action = 'hibernate' | 'restore' | 'reboot' | 'delete';

const ACTION_OPERATIONS = {
  hibernate: 'postMeGpuInstancesByUuidHibernate',
  restore: 'postMeGpuInstancesByUuidRestore',
  reboot: 'postMeGpuInstancesByUuidReboot',
  delete: 'deleteMeGpuInstancesByUuid',
} as const;

const ACTION_DONE: Record<Action, MessageKey> = {
  hibernate: 'gpu.hibernated',
  restore: 'gpu.restored',
  reboot: 'gpu.rebooted',
  delete: 'gpu.deleted',
};

async function actionCommand(
  ctx: Ctx,
  action: Action,
  arg: string,
  values: OptionValues,
): Promise<number> {
  const t = ctx.out.t;
  const yes = optFlag(values, 'yes');
  const api = await signedInApi(ctx);
  const machine = await findMachine(api, arg);
  if (action === 'delete' && !ctx.interactive && !yes) {
    // The disk is erased: without a terminal, --yes says so on purpose.
    throw new CliError(
      'error.confirmationRequired',
      { command: `bladecp gpu delete ${machine.uuid} --yes` },
      { exitCode: ExitCode.USAGE, code: 'confirmation_required' },
    );
  }
  let asked = false;
  if (action === 'delete' || action === 'reboot') {
    const answer = await confirmAction(ctx, {
      question: t(action === 'delete' ? 'gpu.delete.question' : 'gpu.reboot.question', {
        name: machine.name,
      }),
      detail: [t(action === 'delete' ? 'gpu.delete.detail' : 'gpu.reboot.detail')],
      yes,
      defaultYes: false,
    });
    asked = answer.asked;
    if (!answer.go) {
      showDone(ctx.out, { text: t('gpu.declined'), tone: 'faint', afterQuestion: asked });
      return ExitCode.OK;
    }
  }
  const updated = dataObject(
    await api.request(ACTION_OPERATIONS[action], {
      params: { uuid: machine.uuid },
      idempotencyKey: randomUUID(),
    }),
  );
  if (ctx.json) return emitData(ctx, updated);
  const after = checkMachine(updated);
  const next: Next[] =
    action === 'delete'
      ? []
      : [{ text: t('gpu.next.follow'), command: `bladecp gpu show ${shellArg(after.name)}` }];
  showDone(ctx.out, {
    text: t(ACTION_DONE[action], { name: after.name }),
    afterQuestion: asked,
    next,
  });
  return ExitCode.OK;
}

// ---------------------------------------------------------------- SSH keys

async function sshListCommand(ctx: Ctx): Promise<number> {
  const api = await signedInApi(ctx);
  const body = await api.request('getMeGpuSsh-keys');
  const keys = dataList(body).map(checkSshKey);
  if (ctx.json) return emitData(ctx, dataList(body));
  const t = ctx.out.t;
  const ids = short(keys.map((key) => key.uuid));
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
      { header: t('gpu.column.name'), value: (key) => key.name, priority: 5, flex: true, min: 8 },
      {
        header: t('gpu.column.type'),
        value: (key) => text(key.keyType) ?? '-',
        paint: (k, value) => k.muted(value),
        priority: 2,
      },
      {
        header: t('gpu.column.fingerprint'),
        value: (key) => text(key.fingerprint) ?? '-',
        paint: (k, value) => k.muted(value),
        priority: 4,
        flex: true,
        min: 12,
      },
      {
        header: t('column.created'),
        value: (key) => dayText(ctx, key.createdAt),
        paint: (k, value) => k.muted(value),
        priority: 1,
      },
    ],
    empty: t('gpu.ssh.empty'),
    summary:
      keys.length === 1 ? t('gpu.ssh.countOne') : t('gpu.ssh.countMany', { count: keys.length }),
    next:
      keys.length === 0
        ? [
            {
              text: t('gpu.next.sshAdd'),
              command: 'bladecp gpu ssh-keys add ~/.ssh/id_ed25519.pub',
            },
          ]
        : [],
  });
  return ExitCode.OK;
}

const PUBLIC_KEY =
  /^(ssh-(ed25519|rsa|dss)|ecdsa-sha2-nistp\d+|sk-(ssh-ed25519|ecdsa-sha2-nistp256)@openssh\.com) [A-Za-z0-9+/=]+( .*)?$/;

/** The public key in a file (or given as text), checked before it leaves the computer. */
async function readPublicKey(
  arg: string,
): Promise<{ key: string; comment?: string; from: string }> {
  let content: string;
  let from = arg;
  if (/^(ssh-|ecdsa-|sk-)/.test(arg.trim())) {
    content = arg;
    from = '';
  } else {
    try {
      content = await readFile(arg, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw usageError('gpu.error.keyFile', { path: arg });
      }
      throw error;
    }
  }
  // A private key never leaves the computer, not even by mistake.
  if (/PRIVATE KEY/.test(content)) throw usageError('gpu.error.privateKey', { path: arg });
  const line = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l !== '' && !l.startsWith('#'));
  if (!line || !PUBLIC_KEY.test(line)) throw usageError('gpu.error.notPublicKey', { path: arg });
  const comment = line.split(/\s+/).slice(2).join(' ').trim();
  return { key: line, ...(comment ? { comment } : {}), from };
}

async function sshAddCommand(ctx: Ctx, arg: string, values: OptionValues): Promise<number> {
  const { key, comment, from } = await readPublicKey(arg);
  const fallback = from ? basename(from).replace(/\.pub$/, '') : 'ssh-key';
  const name = (optString(values, 'name')?.trim() || comment || fallback).slice(0, 64);
  const api = await signedInApi(ctx);
  const data = checkSshKey(
    dataObject(
      await api.request('postMeGpuSsh-keys', {
        body: { name, publicKey: key },
        idempotencyKey: randomUUID(),
      }),
    ),
  );
  if (ctx.json) return emitData(ctx, data);
  const t = ctx.out.t;
  showDone(ctx.out, {
    text: t('gpu.ssh.added', { name: data.name, fingerprint: text(data.fingerprint) ?? '-' }),
    next: [
      {
        text: t('gpu.next.createWithKey'),
        command: `bladecp gpu create --ssh-key ${shellArg(data.name)}`,
      },
    ],
  });
  return ExitCode.OK;
}

async function sshRemoveCommand(ctx: Ctx, arg: string, values: OptionValues): Promise<number> {
  const api = await signedInApi(ctx);
  const key = await findByIdOrName(arg, await listSshKeys(api));
  const t = ctx.out.t;
  const { go, asked } = await confirmAction(ctx, {
    question: t('gpu.ssh.removeQuestion', { name: key.name }),
    detail: [t('gpu.ssh.removeDetail')],
    yes: optFlag(values, 'yes'),
    defaultYes: false,
  });
  if (!go) {
    showDone(ctx.out, { text: t('gpu.declined'), tone: 'faint', afterQuestion: asked });
    return ExitCode.OK;
  }
  const data = dataObject(
    await api.request('deleteMeGpuSsh-keysByUuid', {
      params: { uuid: key.uuid },
      idempotencyKey: randomUUID(),
    }),
  );
  if (ctx.json) return emitData(ctx, { ...data, uuid: key.uuid, name: key.name });
  showDone(ctx.out, { text: t('gpu.ssh.removed', { name: key.name }), afterQuestion: asked });
  return ExitCode.OK;
}

export const handlers: Handlers = {
  'gpu.catalog': (ctx, { values }) => catalogCommand(ctx, values),
  'gpu.list': (ctx, { values }) => listCommand(ctx, values),
  'gpu.show': (ctx, { args }) => showCommand(ctx, args[0]!),
  'gpu.create': (ctx, { values }) => createCommand(ctx, values),
  'gpu.hibernate': (ctx, { args, values }) => actionCommand(ctx, 'hibernate', args[0]!, values),
  'gpu.restore': (ctx, { args, values }) => actionCommand(ctx, 'restore', args[0]!, values),
  'gpu.reboot': (ctx, { args, values }) => actionCommand(ctx, 'reboot', args[0]!, values),
  'gpu.delete': (ctx, { args, values }) => actionCommand(ctx, 'delete', args[0]!, values),
  'gpu.ssh-keys.list': (ctx) => sshListCommand(ctx),
  'gpu.ssh-keys.add': (ctx, { args, values }) => sshAddCommand(ctx, args[0]!, values),
  'gpu.ssh-keys.remove': (ctx, { args, values }) => sshRemoveCommand(ctx, args[0]!, values),
};
