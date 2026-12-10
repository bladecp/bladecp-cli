import type { Json } from '../../../src/api.js';
import { type MockApi, type MockRequest, notFound } from '../mock-api.js';
import { TOP_UP_URL, usageGate, walletState } from './wallet.js';

// GPU machines (/customer/me/gpu/*) as the API answers them: the
// catalog, the machines (InstanceView), their sessions and spend, the SSH
// keys and the writes of B6, with the 402 of a balance that is too low.

export const FLAVOR_A100 = '0193a0c2-0000-7000-8000-000000000a01';
export const FLAVOR_L40S = '0193b1d4-0000-7000-8000-000000000c01';
export const FLAVOR_H100 = '0193c3e6-0000-7000-8000-000000000b01';
export const MACHINE = '0198e100-0000-7000-8000-000000000101';
export const HIBERNATED = '0198e0f0-0000-7000-8000-000000000102';
export const SSH_KEY = '0198a111-0000-7000-8000-000000000501';
export const OTHER_SSH_KEY = '0198a112-0000-7000-8000-000000000502';

const flavor = (
  uuid: string,
  gpuLabel: string,
  vramGb: number,
  hourMicros: number,
  extra: Json = {},
): Json => ({
  uuid,
  gpuLabel,
  gpuModel: `${gpuLabel}-PCIe`,
  gpuCount: 1,
  vramGb,
  vcpu: 28,
  ramGb: 120,
  diskGb: 100,
  ephemeralGb: 750,
  region: 'CANADA-1',
  flavorClass: 'direct',
  hibernates: true,
  inStock: true,
  stockCheckedAt: '2026-12-09T17:55:00.000Z',
  hourMicros,
  hibernatedHourMicros: 61_000,
  runtimeHoldMicros: hourMicros,
  diskHoldMicros: 10_248_000,
  requiredMicros: hourMicros + 10_248_000,
  nextPrice: null,
  deal: { belowMarketBps: 1200, cheaperThan: 7, sellers: 9 },
  guaranteeDays: 30,
  noticeDays: 7,
  ...extra,
});

export const FLAVORS: Json[] = [
  flavor(FLAVOR_A100, 'A100', 80, 9_870_000),
  flavor(FLAVOR_L40S, 'L40S', 48, 5_430_000),
  flavor(FLAVOR_H100, 'H100', 80, 14_250_000, { inStock: false }),
];

function instance(partial: Json): Json {
  const f = (partial.flavorData as Json | undefined) ?? FLAVORS[0]!;
  const { flavorData: _drop, ...rest } = partial;
  return {
    uuid: MACHINE,
    name: 'gpu-01',
    state: 'running',
    desiredState: 'running',
    flavor: {
      uuid: f.uuid,
      gpuLabel: f.gpuLabel,
      gpuCount: 1,
      vramGb: f.vramGb,
      vcpu: f.vcpu,
      ramGb: f.ramGb,
      diskGb: f.diskGb,
      region: f.region,
      hibernates: true,
      freeCards: 3,
    },
    recipe: 'jupyter',
    hasUserScript: false,
    image: { os: 'Ubuntu', version: '24.04' },
    sshKeyNames: ['notebook'],
    connect: {
      user: 'ubuntu',
      host: '198.51.100.24',
      port: 22,
      networkReady: true,
      sshCommand: 'ssh ubuntu@198.51.100.24',
      jupyterTunnelCommand: 'ssh -L 8888:localhost:8888 ubuntu@198.51.100.24',
      jupyterUrl: 'http://localhost:8888',
    },
    currency: 'BRL',
    price: { hourMicros: f.hourMicros, hibernatedHourMicros: f.hibernatedHourMicros },
    nextPrice: null,
    priceGuarantee: null,
    guaranteeDays: 30,
    noticeDays: 7,
    activeSince: '2026-12-09T16:00:00.000Z',
    billedThrough: '2026-12-09T18:00:00.000Z',
    readyAt: '2026-12-09T16:04:00.000Z',
    hibernatedAt: null,
    deleteAfter: null,
    restoreWaitingSince: null,
    createdAt: '2026-12-09T15:58:00.000Z',
    deletedAt: null,
    hibernateReason: null,
    session: { startedAt: '2026-12-09T16:00:00.000Z', minutes: 135, costMicros: 22_207_500 },
    holds: { runtimeMicros: 4_100_000, diskMicros: 10_248_000 },
    autonomyMinutes: 2_480,
    hibernatesInMinutes: null,
    metrics: { utilPct: 87, memUsedMb: 61_000, memTotalMb: 81_920, at: '2026-12-09T18:14:00.000Z' },
    ...rest,
  };
}

export interface GpuData {
  catalog: Json;
  instances: Json[];
  sshKeys: Json[];
  sessions: Json[];
  /** Idempotency-Key of a create, and the machine it made. */
  created: Map<string, Json>;
  issued: number;
}

export function gpuState(api: MockApi): GpuData {
  return api.state('gpu', () => ({
    catalog: {
      currency: 'BRL',
      gate: { open: true },
      limits: {
        maxConcurrentMachines: 2,
        liveMachines: 1,
        minimumBalanceHours: 1,
        hibernatedDiskDays: 7,
        multiGpu: { allowed: false, reason: 'approval_required' },
      },
      recipes: ['none', 'jupyter'],
      suggestedName: 'gpu-02',
      flavors: structuredClone(FLAVORS),
      accessRequest: null,
      stockAlert: null,
      accessAutomaticAnswer: false,
    },
    instances: [
      instance({}),
      instance({
        uuid: HIBERNATED,
        name: 'lab-l40s',
        state: 'hibernated',
        desiredState: 'hibernated',
        flavorData: FLAVORS[1],
        recipe: 'none',
        connect: {
          user: 'ubuntu',
          host: null,
          port: 22,
          networkReady: false,
          sshCommand: null,
          jupyterTunnelCommand: null,
          jupyterUrl: null,
        },
        activeSince: null,
        hibernatedAt: '2026-12-08T22:10:00.000Z',
        deleteAfter: '2026-12-15T22:10:00.000Z',
        hibernateReason: 'user',
        session: null,
        holds: { runtimeMicros: 0, diskMicros: 10_248_000 },
        autonomyMinutes: null,
        metrics: null,
        createdAt: '2026-12-02T11:00:00.000Z',
      }),
    ],
    sshKeys: [structuredClone(NOTEBOOK_KEY)],
    sessions: [
      {
        startedAt: '2026-12-09T16:00:00.000Z',
        endedAt: null,
        endReason: null,
        minutes: 135,
        costMicros: 22_207_500,
        currency: 'BRL',
      },
      {
        startedAt: '2026-12-08T13:00:00.000Z',
        endedAt: '2026-12-08T17:30:00.000Z',
        endReason: 'user',
        minutes: 270,
        costMicros: 44_415_000,
        currency: 'BRL',
      },
    ],
    created: new Map(),
    issued: 0,
  }));
}

const NOTEBOOK_KEY: Json = {
  uuid: SSH_KEY,
  name: 'notebook',
  keyType: 'ssh-ed25519',
  fingerprint: 'SHA256:Qm1xR2c3dDRlNWY2ZzdoOGk5ajBrMWwybTNuNG81cDY',
  createdAt: '2026-12-01T12:00:00.000Z',
};

const WORKSTATION_KEY: Json = {
  uuid: OTHER_SSH_KEY,
  name: 'workstation',
  keyType: 'ssh-rsa',
  fingerprint: 'SHA256:V29ya3N0YXRpb25rZXlmaW5nZXJwcmludDEyMzQ1Njc',
  createdAt: '2026-12-03T09:00:00.000Z',
};

/** Leaves the account with no SSH key, one (notebook) or two. */
export function seedSshKeys(api: MockApi, count: 0 | 1 | 2): void {
  gpuState(api).sshKeys = structuredClone([NOTEBOOK_KEY, WORKSTATION_KEY].slice(0, count));
}

const header = (request: MockRequest, name: string): string | undefined => {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

const invalidState = (message: string) => ({
  status: 409,
  body: { error: true, code: 'invalid_state', message },
});

function createMachine(api: MockApi, request: MockRequest) {
  const state = gpuState(api);
  const key = header(request, 'idempotency-key');
  const replay = key ? state.created.get(key) : undefined;
  if (replay) return { status: 200, body: { data: replay, replayed: true } };
  const body = (request.body ?? {}) as Json;
  const chosen = (state.catalog.flavors as Json[]).find((f) => f.uuid === body.flavorUuid);
  if (!chosen)
    return {
      status: 422,
      body: { error: true, code: 'flavor_unavailable', message: 'flavor_unavailable' },
    };
  if (chosen.inStock === false) {
    return { status: 409, body: { error: true, code: 'out_of_stock', message: 'out_of_stock' } };
  }
  const keys = Array.isArray(body.sshKeyUuids) ? (body.sshKeyUuids as string[]) : [];
  if (keys.length === 0) {
    return {
      status: 422,
      body: { error: true, code: 'ssh_key_required', message: 'ssh_key_required' },
    };
  }
  if (state.instances.some((m) => m.name === body.name && m.state !== 'deleted')) {
    return { status: 409, body: { error: true, code: 'name_taken', message: 'name_taken' } };
  }
  const wallet = walletState(api).wallet;
  if (!wallet) {
    return {
      status: 402,
      body: {
        error: true,
        code: 'wallet_required',
        message: 'wallet_required',
        topUpUrl: TOP_UP_URL,
      },
    };
  }
  const available = wallet.availableMicros as number;
  const required = chosen.requiredMicros as number;
  if (available < required) {
    return {
      status: 402,
      body: {
        error: true,
        code: 'insufficient_balance',
        message: 'insufficient_balance',
        missingMicros: required - available,
        currency: wallet.currency,
        topUpUrl: TOP_UP_URL,
      },
    };
  }
  state.issued += 1;
  const names = state.sshKeys.filter((k) => keys.includes(k.uuid as string)).map((k) => k.name);
  const made = instance({
    uuid: `0198e2${String(state.issued).padStart(2, '0')}-0000-7000-8000-000000000199`,
    name: body.name,
    state: 'requested',
    flavorData: chosen,
    recipe: body.recipe,
    sshKeyNames: names,
    connect: {
      user: 'ubuntu',
      host: null,
      port: 22,
      networkReady: false,
      sshCommand: null,
      jupyterTunnelCommand: null,
      jupyterUrl: null,
    },
    activeSince: null,
    readyAt: null,
    createdAt: '2026-12-09T18:20:00.000Z',
    session: null,
    metrics: null,
  });
  state.instances.unshift(made);
  if (key) state.created.set(key, made);
  return { status: 202, body: { data: made, replayed: false } };
}

const ACTIONS: Record<string, { from: string[]; to: string; desired?: string }> = {
  hibernate: { from: ['running'], to: 'hibernating', desired: 'hibernated' },
  restore: { from: ['hibernated'], to: 'restoring', desired: 'running' },
  reboot: { from: ['running'], to: 'rebooting' },
};

/** Routes of the simulated API for the GPU commands. */
export function install(api: MockApi): void {
  api.routes.push((request) => {
    if (!request.path.startsWith('/customer/me/gpu/')) return undefined;
    const gate = usageGate(api, request, 'gpu:read', 'gpu:write');
    if (gate) return gate;
    const state = gpuState(api);
    const path = request.path.slice('/customer/me/gpu'.length);
    const { method } = request;
    if (method === 'GET' && path === '/catalog') {
      const wallet = walletState(api).wallet;
      return {
        status: 200,
        body: {
          data: {
            ...state.catalog,
            wallet: wallet
              ? {
                  currency: wallet.currency,
                  status: wallet.status,
                  availableMicros: wallet.availableMicros,
                }
              : null,
          },
        },
      };
    }
    if (path === '/instances') {
      if (method === 'POST') return createMachine(api, request);
      if (method !== 'GET') return notFound();
      const all = request.query.get('includeDeleted') === 'true';
      return {
        status: 200,
        body: { data: state.instances.filter((m) => all || m.state !== 'deleted') },
      };
    }
    if (path === '/ssh-keys') {
      if (method === 'GET') return { status: 200, body: { data: state.sshKeys } };
      if (method !== 'POST') return notFound();
      const body = (request.body ?? {}) as Json;
      state.issued += 1;
      const added = {
        uuid: `0198a2${String(state.issued).padStart(2, '0')}-0000-7000-8000-000000000599`,
        name: body.name,
        keyType: String(body.publicKey).split(' ')[0],
        fingerprint: 'SHA256:TmV3S2V5RmluZ2VycHJpbnRGb3JUZXN0czEyMzQ1Njc4',
        createdAt: '2026-12-09T18:30:00.000Z',
      };
      state.sshKeys.push(added);
      return { status: 201, body: { data: added } };
    }
    const sshMatch = /^\/ssh-keys\/([^/]+)$/.exec(path);
    if (sshMatch) {
      const index = state.sshKeys.findIndex((k) => k.uuid === sshMatch[1]);
      if (method !== 'DELETE' || index < 0) return notFound();
      state.sshKeys.splice(index, 1);
      return { status: 200, body: { data: { deleted: true } } };
    }
    const match = /^\/instances\/([^/]+)(?:\/([a-z-]+))?$/.exec(path);
    if (!match) return notFound();
    const machine = state.instances.find((m) => m.uuid === match[1]);
    if (!machine) return notFound('Instance not found');
    const sub = match[2];
    if (!sub) {
      if (method === 'GET') return { status: 200, body: { data: machine } };
      if (method !== 'DELETE') return notFound();
      if (machine.state === 'deleting' || machine.state === 'deleted')
        return invalidState('invalid_state');
      Object.assign(machine, { state: 'deleting', desiredState: 'deleted' });
      return { status: 202, body: { data: machine } };
    }
    if (method === 'GET' && sub === 'sessions') {
      return { status: 200, body: { data: machine.uuid === MACHINE ? state.sessions : [] } };
    }
    if (method === 'GET' && sub === 'spend') {
      return {
        status: 200,
        body: {
          data: {
            currency: 'BRL',
            days: [
              {
                day: '2026-12-08',
                onMicros: 44_415_000,
                diskMicros: 1_464_000,
                totalMicros: 45_879_000,
              },
              {
                day: '2026-12-09',
                onMicros: 22_207_500,
                diskMicros: 1_464_000,
                totalMicros: 23_671_500,
              },
            ],
            monthMicros: 182_340_000,
          },
        },
      };
    }
    const action = method === 'POST' ? ACTIONS[sub] : undefined;
    if (!action) return notFound();
    if (!action.from.includes(machine.state as string)) return invalidState('invalid_state');
    Object.assign(machine, {
      state: action.to,
      ...(action.desired ? { desiredState: action.desired } : {}),
    });
    return { status: 202, body: { data: machine } };
  });
}
