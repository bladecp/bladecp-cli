import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  seedUsage,
  USAGE_ACCOUNT,
  USAGE_BLADECP,
  USAGE_FLAVOR,
  USAGE_SUSPENDED,
  USAGE_TERMINATED,
  usageState,
} from './helpers/mock/partner-usage.js';
import { LIVE_KEY, type MockApi, startMockApi } from './helpers/mock-api.js';
import { parseJson, type RunOptions, runCli, tempDir } from './helpers/run.js';

let api: MockApi;
let dir: ReturnType<typeof tempDir>;

beforeEach(async () => {
  api = await startMockApi();
  api.setPartner();
  seedUsage(api);
  dir = tempDir();
});

afterEach(async () => {
  await api.stop();
  dir.cleanup();
});

const cli = (argv: string[], extra: Partial<RunOptions> = {}) =>
  runCli(argv, {
    configDir: dir.path,
    apiUrl: api.baseUrl,
    env: { BLADECP_API_KEY: LIVE_KEY },
    ...extra,
  });

const BASE = '/api/v1/customer/usage';
const usageRequests = () => api.requests.filter((r) => r.path.startsWith(BASE));
const writes = () => usageRequests().filter((r) => r.method !== 'GET');

describe('bladecp partner usage list', () => {
  it('lists the accounts with products, status, credit and spend', async () => {
    const result = await cli(['partner', 'usage'], { tty: true, columns: 120 });
    expect(result.code).toBe(0);
    expect(api.requests.at(-1)).toMatchObject({ method: 'GET', path: `${BASE}/accounts` });
    expect(result.stdout).toContain(USAGE_ACCOUNT.slice(0, 8));
    expect(result.stdout).toContain('GPU + AI models');
    expect(result.stdout).toContain('suspended');
    expect(result.stdout).toContain('used up');
    expect(result.stdout + result.stderr).toContain('4 usage accounts');
  });

  it('sends the filters and --json keeps accounts and meta', async () => {
    const result = await cli([
      'partner',
      'usage',
      'list',
      '--status',
      'suspended',
      '--capability',
      'gpu',
      '--json',
    ]);
    expect(result.code).toBe(0);
    expect(api.requests.at(-1)?.search).toContain('status=suspended');
    expect(api.requests.at(-1)?.search).toContain('capability=gpu');
    const data = parseJson(result.stdout).data as { accounts: { uuid: string }[]; meta: unknown };
    expect(data.accounts.map((a) => a.uuid)).toEqual([USAGE_SUSPENDED]);
    expect(data.meta).toMatchObject({ page: 1, total: 1 });
  });

  it('refuses a status or product the API does not know, without calling it', async () => {
    const status = await cli(['partner', 'usage', 'list', '--status', 'paused']);
    expect(status.code).toBe(2);
    expect(status.stderr).toContain('Invalid status "paused"');
    const capability = await cli(['partner', 'usage', 'list', '--capability', 'cpu']);
    expect(capability.code).toBe(2);
    expect(usageRequests()).toHaveLength(0);
  });

  it('a key that is not a partner key says the command is for partners', async () => {
    api.setPartner(false);
    const result = await cli(['partner', 'usage', 'list', '--json']);
    expect(result.code).toBe(4);
    expect(parseJson(result.stdout)).toMatchObject({
      ok: false,
      error: { code: 'partner_only' },
    });
  });
});

describe('bladecp partner usage show and find', () => {
  it('shows an account by the first characters of its ID', async () => {
    const result = await cli(['partner', 'usage', 'show', USAGE_ACCOUNT.slice(0, 8)]);
    expect(result.code).toBe(0);
    expect(api.requests.at(-1)).toMatchObject({ path: `${BASE}/accounts/${USAGE_ACCOUNT}` });
    expect(result.stdout).toContain('service 52055');
    expect(result.stdout).toContain('service 52056');
    expect(result.stdout).toContain('Credit of the customer');
    expect(result.stdout).toContain('Limits in force');
    expect(result.stdout).toContain('R$250.00');
  });

  it('--json is the account as the API sends it', async () => {
    const result = await cli(['partner', 'usage', 'show', USAGE_ACCOUNT, '--json']);
    const data = parseJson(result.stdout).data as Record<string, unknown>;
    expect(data).toMatchObject({ uuid: USAGE_ACCOUNT, status: 'active', resourceVersion: 4 });
    expect(data.effectiveLimits).toMatchObject({ dailySpendCapMicros: 200_000_000 });
  });

  it('a negative amount the customer can still spend shows as negative', async () => {
    const result = await cli(['partner', 'usage', 'show', USAGE_SUSPENDED]);
    expect(result.stdout).toContain('-R$4.56');
  });

  it('says when BladeCP suspended the account', async () => {
    const result = await cli(['partner', 'usage', 'show', USAGE_BLADECP]);
    expect(result.stdout + result.stderr).toContain('BladeCP suspended this account');
  });

  it('refuses an account that is not an ID', async () => {
    const result = await cli(['partner', 'usage', 'show', 'store-01']);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Invalid account "store-01"');
    expect(usageRequests()).toHaveLength(0);
  });

  it('finds the account of a service, and no account is exit 0', async () => {
    const found = await cli(['partner', 'usage', 'find', '52056']);
    expect(found.code).toBe(0);
    expect(api.requests.at(-1)).toMatchObject({
      path: `${BASE}/accounts/by-external-service/52056`,
    });
    expect(found.stdout).toContain(USAGE_ACCOUNT);
    const none = await cli(['partner', 'usage', 'find', '9999', '--json']);
    expect(none.code).toBe(0);
    expect(parseJson(none.stdout)).toEqual({ ok: true, data: { found: false, account: null } });
  });
});

describe('bladecp partner usage limits', () => {
  it('sends only what changes, with the version it read and an idempotency key', async () => {
    const result = await cli([
      'partner',
      'usage',
      'limits',
      USAGE_ACCOUNT,
      '--daily',
      '50',
      '--monthly',
      'none',
      '--model',
      'deepseek-v3.2',
      '--card',
      USAGE_FLAVOR,
    ]);
    expect(result.code).toBe(0);
    const patch = writes().at(-1)!;
    expect(patch.method).toBe('PATCH');
    expect(patch.headers['idempotency-key']).toBeTruthy();
    expect(patch.body).toEqual({
      expectedResourceVersion: 4,
      limits: {
        dailySpendCapMicros: 50_000_000,
        monthlySpendCapMicros: null,
        allowedFlavorUuids: [USAGE_FLAVOR],
        allowedModels: ['deepseek-v3.2'],
      },
    });
    expect(result.stdout).toContain('Limits changed.');
    expect(result.stdout).toContain('R$50.00 per day');
  });

  it('--all-models clears the list; nothing to change is a usage error', async () => {
    await cli(['partner', 'usage', 'limits', USAGE_ACCOUNT, '--all-models', '--max-machines', '2']);
    expect(writes().at(-1)?.body).toMatchObject({
      limits: { allowedModels: null, maxConcurrentMachines: 2 },
    });
    const nothing = await cli(['partner', 'usage', 'limits', USAGE_ACCOUNT]);
    expect(nothing.code).toBe(2);
    expect(nothing.stderr).toContain('Say what to change');
    const both = await cli([
      'partner',
      'usage',
      'limits',
      USAGE_ACCOUNT,
      '--model',
      'x',
      '--all-models',
    ]);
    expect(both.code).toBe(2);
  });

  it('a stale version and an unknown card are clear errors', async () => {
    usageState(api).staleOnce = true;
    const stale = await cli([
      'partner',
      'usage',
      'limits',
      USAGE_ACCOUNT,
      '--daily',
      '5',
      '--json',
    ]);
    expect(stale.code).toBe(6);
    expect(parseJson(stale.stdout)).toMatchObject({
      ok: false,
      error: { code: 'stale_resource_version' },
    });
    const card = await cli([
      'partner',
      'usage',
      'limits',
      USAGE_ACCOUNT,
      '--card',
      '0193a0c2-0000-7000-8000-0000000000ff',
    ]);
    expect(card.code).toBe(6);
    expect(card.stderr).toContain('not in your catalog');
  });

  it('asks on a terminal, and declining changes nothing', async () => {
    const result = await cli(['partner', 'usage', 'limits', USAGE_ACCOUNT, '--daily', '10'], {
      tty: true,
      answers: ['n'],
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('Nothing changed.');
    expect(writes()).toHaveLength(0);
  });
});

describe('bladecp partner usage suspend and reactivate', () => {
  it('suspends one product with a reason', async () => {
    const result = await cli([
      'partner',
      'usage',
      'suspend',
      USAGE_ACCOUNT,
      '--capability',
      'gpu',
      '--reason',
      'non_payment',
      '--json',
    ]);
    expect(result.code).toBe(0);
    expect(writes().at(-1)).toMatchObject({
      method: 'POST',
      path: `${BASE}/accounts/${USAGE_ACCOUNT}/suspend`,
      body: { capability: 'gpu', reason: 'non_payment' },
    });
    expect(writes().at(-1)?.headers['idempotency-key']).toBeTruthy();
    expect(parseJson(result.stdout).data).toMatchObject({
      status: 'active',
      capabilities: { gpu: { status: 'suspended' }, ai: { status: 'active' } },
    });
  });

  it('suspend asks with no as the default; reactivate with yes', async () => {
    const suspend = await cli(['partner', 'usage', 'suspend', USAGE_ACCOUNT], {
      tty: true,
      answers: [''],
    });
    expect(suspend.stdout).toContain('Nothing changed.');
    expect(writes()).toHaveLength(0);
    const reactivate = await cli(['partner', 'usage', 'reactivate', USAGE_SUSPENDED], {
      tty: true,
      answers: [''],
    });
    expect(reactivate.code).toBe(0);
    expect(reactivate.stdout).toContain('The account is active.');
  });

  it('an account suspended by BladeCP is not reactivated by the partner', async () => {
    const result = await cli(['partner', 'usage', 'reactivate', USAGE_BLADECP, '--json']);
    expect(result.code).toBe(6);
    expect(parseJson(result.stdout)).toMatchObject({
      ok: false,
      error: { code: 'suspended_by_bladecp' },
    });
  });

  it('an ended account cannot change', async () => {
    const result = await cli(['partner', 'usage', 'suspend', USAGE_TERMINATED, '--yes']);
    expect(result.code).toBe(6);
    expect(result.stderr).toContain('has ended');
  });

  it('refuses a reason the API does not take', async () => {
    const result = await cli(['partner', 'usage', 'suspend', USAGE_ACCOUNT, '--reason', 'late']);
    expect(result.code).toBe(2);
    expect(writes()).toHaveLength(0);
  });

  it('there is no command to end an account: that follows the WHMCS service', async () => {
    const result = await cli(['partner', 'usage', 'terminate', USAGE_ACCOUNT, '--yes']);
    expect(result.code).toBe(2);
    expect(writes()).toHaveLength(0);
    const help = await cli(['partner', 'usage', 'suspend', '--help']);
    expect(help.stdout).toContain('terminate the service in WHMCS');
  });
});

describe('bladecp partner usage open', () => {
  it('opens the product the account has, without logging the link', async () => {
    const result = await cli(['partner', 'usage', 'open', USAGE_ACCOUNT], {
      tty: true,
      openUrl: async () => true,
    });
    expect(result.code).toBe(0);
    const post = writes().at(-1)!;
    expect(post.body).toEqual({ destination: 'gpu', ttlSeconds: 300 });
    expect(post.headers['idempotency-key']).toBeUndefined();
    expect(result.opened).toEqual([
      expect.stringMatching(/^https:\/\/secure\.bladecp\.com\/provision-link\//),
    ]);
    expect(result.stdout + result.stderr).not.toContain(result.opened[0]);
  });

  it('prints the link once without a browser, and --json returns it', async () => {
    const plain = await cli(['partner', 'usage', 'open', USAGE_ACCOUNT, '--capability', 'ai']);
    expect(writes().at(-1)?.body).toMatchObject({ destination: 'ai' });
    expect(plain.stdout).toMatch(/https:\/\/secure\.bladecp\.com\/provision-link\/pl\d/);
    const json = await cli(['partner', 'usage', 'open', USAGE_ACCOUNT, '--json']);
    expect(parseJson(json.stdout).data).toEqual({
      url: expect.stringMatching(/^https:\/\/secure\.bladecp\.com\//),
    });
  });

  it('an ended account is not eligible', async () => {
    const result = await cli(['partner', 'usage', 'open', USAGE_TERMINATED, '--capability', 'gpu']);
    expect(result.code).toBe(6);
    expect(result.stderr).toContain('The Panel cannot be opened');
    const none = await cli(['partner', 'usage', 'open', USAGE_TERMINATED]);
    expect(none.code).toBe(2);
    expect(none.stderr).toContain('no active product');
  });
});

describe('bladecp partner usage spend, machines, hibernate-all and keys', () => {
  it('spend sends the period and the grouping', async () => {
    const result = await cli([
      'partner',
      'usage',
      'spend',
      USAGE_ACCOUNT,
      '--from',
      '2026-12-09',
      '--to',
      '2026-12-09',
      '--by',
      'hour',
    ]);
    expect(result.code).toBe(0);
    const search = api.requests.at(-1)?.search ?? '';
    expect(search).toContain('from=2026-12-09');
    expect(search).toContain('group=hour');
    expect(result.stdout + result.stderr).toContain('Debited from the credit: R$138.20');
    const bad = await cli(['partner', 'usage', 'spend', USAGE_ACCOUNT, '--from', '09/12/2026']);
    expect(bad.code).toBe(2);
  });

  it('machines never show an address or an SSH command', async () => {
    const result = await cli(['partner', 'usage', 'machines', USAGE_ACCOUNT]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('train-01');
    expect(result.stdout).toContain('2× H100');
    expect(result.stdout).not.toMatch(/ssh |\d+\.\d+\.\d+\.\d+/);
    expect(result.stdout).toContain(`bladecp partner usage hibernate-all ${USAGE_ACCOUNT}`);
  });

  it('hibernate-all asks first and reports how many', async () => {
    const result = await cli(['partner', 'usage', 'hibernate-all', USAGE_ACCOUNT, '--yes']);
    expect(result.code).toBe(0);
    expect(writes().at(-1)).toMatchObject({
      method: 'POST',
      path: `${BASE}/accounts/${USAGE_ACCOUNT}/gpu/hibernate-all`,
    });
    expect(result.stdout).toContain('1 machine is hibernating.');
  });

  it('keys show names and spend, never any part of the key', async () => {
    const result = await cli(['partner', 'usage', 'keys', USAGE_ACCOUNT]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('chatbot');
    expect(result.stdout).toContain('limit reached');
    expect(result.stdout).not.toContain('bcp_ai_');
  });
});

describe('bladecp partner usage settlements, catalog and balance', () => {
  it('settlements filter by status and account', async () => {
    const result = await cli([
      'partner',
      'usage',
      'settlements',
      '--status',
      'partial',
      '--account',
      USAGE_SUSPENDED,
      '--json',
    ]);
    expect(result.code).toBe(0);
    const search = api.requests.at(-1)?.search ?? '';
    expect(search).toContain('status=partial');
    expect(search).toContain(`usageAccountUuid=${USAGE_SUSPENDED}`);
    expect(parseJson(result.stdout).data).toEqual([
      expect.objectContaining({ reference: 'stl_0193_0003', amountCents: 310 }),
    ]);
    const human = await cli(['partner', 'usage', 'settlements'], { tty: true, columns: 120 });
    expect(human.stdout).toContain('R$10.10');
    expect(human.stdout + human.stderr).toContain('2 settlements');
    expect(api.requests.at(-1)?.search ?? '').not.toContain('status=');
  });

  it('catalog shows wholesale, sale and margin, and refuses an unknown currency', async () => {
    const result = await cli(['partner', 'usage', 'catalog']);
    expect(result.code).toBe(0);
    // Without --currency: the currency of the partner balance.
    expect(api.requests.at(-1)?.search).toContain('currency=BRL');
    expect(result.stdout).toContain('A100');
    expect(result.stdout).toContain('deepseek-v3.2');
    expect(result.stdout + result.stderr).toContain('same price as BladeCP direct');
    const json = await cli(['partner', 'usage', 'catalog', '--currency', 'usd', '--json']);
    expect(api.requests.at(-1)?.search).toContain('currency=USD');
    expect(parseJson(json.stdout).data).toMatchObject({ currency: 'USD' });
    const bad = await cli(['partner', 'usage', 'catalog', '--currency', 'JPY', '--json']);
    expect(parseJson(bad.stdout)).toMatchObject({
      ok: false,
      error: { code: 'currency_not_allowed' },
    });
  });

  it('balance shows the partner wallet and its statement', async () => {
    const result = await cli(['partner', 'usage', 'balance']);
    expect(result.code).toBe(0);
    expect(api.requests.at(-1)).toMatchObject({ path: `${BASE}/wallet` });
    expect(result.stdout + result.stderr).toContain('pays the wholesale');
    expect(result.stdout).toContain('R$2,500.00');
    expect(result.stdout).toContain('bladecp partner usage balance entries');
    const entries = await cli(['partner', 'usage', 'balance', 'entries', '--filter', 'gpu']);
    expect(entries.code).toBe(0);
    expect(api.requests.find((r) => r.path === `${BASE}/wallet/entries`)?.search).toContain(
      'filter=gpu',
    );
    expect(entries.stdout).toContain('R$8.41');
    expect(entries.stdout).toContain(`account ${USAGE_ACCOUNT.slice(0, 8)}`);
  });

  it('without a balance, the catalog needs --currency', async () => {
    usageState(api).wallet = { wallet: null, state: 'none' };
    const result = await cli(['partner', 'usage', 'catalog']);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('--currency BRL, USD or EUR');
    expect(api.requests.some((r) => r.path === `${BASE}/catalog`)).toBe(false);
  });

  it('a period the API refuses is a clear error', async () => {
    const result = await cli([
      'partner',
      'usage',
      'spend',
      USAGE_ACCOUNT,
      '--from',
      '2026-12-09',
      '--to',
      '2026-12-01',
      '--json',
    ]);
    expect(result.code).toBe(6);
    expect(parseJson(result.stdout)).toMatchObject({
      ok: false,
      error: { code: 'invalid_period' },
    });
  });

  it('a wallet that is not there yet says how to start', async () => {
    usageState(api).wallet = {
      wallet: null,
      state: 'none',
      topUpUrl: 'https://hub.bladecp.com/partner/usage/balance',
    };
    const result = await cli(['partner', 'usage', 'balance']);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('no balance yet');
  });
});
