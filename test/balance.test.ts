// `bladecp balance`: the balance, reservations and spend, the automatic
// top-up (read only), the address of the top-up page, and the statement with
// its filter and pages. The CLI never tops up.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { grantUsageScopes, TOP_UP_URL, walletState } from './helpers/mock/wallet.js';
import { LIVE_KEY, type MockApi, startMockApi } from './helpers/mock-api.js';
import { parseJson, type RunOptions, runCli, tempDir } from './helpers/run.js';

let api: MockApi;
let dir: ReturnType<typeof tempDir>;

beforeEach(async () => {
  api = await startMockApi();
  dir = tempDir();
  grantUsageScopes(api, false);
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

const walletRequests = () =>
  api.requests.filter((r) => r.path.startsWith('/api/v1/customer/me/wallet'));

describe('bladecp balance', () => {
  it('shows the balance, the spend, the reservations and where to top up', async () => {
    const result = await cli(['balance'], { tty: true });
    expect(result.code).toBe(0);
    for (const text of [
      'R$412.50',
      'R$9.87 per hour',
      'Lasts about',
      'on: adds R$200.00 when below R$50.00',
      'gpu-01, A100',
      'R$5.77',
      TOP_UP_URL,
      'bladecp balance entries',
    ]) {
      expect(result.stdout).toContain(text);
    }
    expect(walletRequests().every((r) => r.method === 'GET')).toBe(true);
  });

  it('--json is the API data in micros', async () => {
    const result = await cli(['balance', '--json']);
    const data = parseJson(result.stdout).data as Record<string, Record<string, unknown>>;
    expect(data.wallet).toMatchObject({ currency: 'BRL', availableMicros: 412_500_000 });
    expect(data.autoTopUp).toEqual({
      enabled: true,
      thresholdMicros: 50_000_000,
      amountMicros: 200_000_000,
    });
    expect(data.topUpUrl).toBe(TOP_UP_URL);
  });

  it('before the first top-up, says how the balance starts', async () => {
    walletState(api).wallet = null;
    const result = await cli(['balance'], { tty: true });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('The account has no balance yet.');
    expect(result.stdout).toContain(TOP_UP_URL);
    const json = await cli(['balance', '--json']);
    expect(parseJson(json.stdout).data).toEqual({ wallet: null, topUpUrl: TOP_UP_URL });
  });

  it('a key without wallet:read is told which scope it needs', async () => {
    api.me = { ...api.me, scopes: ['customer:read'] };
    const result = await cli(['balance', '--json']);
    expect(result.code).toBe(4);
    expect(parseJson(result.stdout).error).toMatchObject({
      code: 'insufficient_scope',
      requiredScopes: ['wallet:read'],
    });
  });
});

describe('bladecp balance entries', () => {
  it('lists the statement with signed amounts and the next page', async () => {
    const result = await cli(['balance', 'entries'], { tty: true });
    expect(result.code).toBe(0);
    expect(walletRequests().map((r) => r.path + r.search)).toContain(
      '/api/v1/customer/me/wallet/entries',
    );
    expect(result.stdout).toContain('- R$9.87');
    expect(result.stdout).toContain('+ R$200.00');
    expect(result.stdout).toContain('24 entries · page 1 of 2');
    expect(result.stdout).toContain('bladecp balance entries --page 2');
  });

  it('--filter, --page and --limit go to the API; --json keeps the meta', async () => {
    const result = await cli([
      'balance',
      'entries',
      '--filter',
      'gpu',
      '--page',
      '2',
      '--limit',
      '5',
      '--json',
    ]);
    expect(walletRequests().at(-1)?.search).toBe('?page=2&limit=5&filter=gpu');
    const data = parseJson(result.stdout).data as {
      entries: Record<string, unknown>[];
      meta: unknown;
    };
    expect(data.entries).toHaveLength(5);
    expect(
      data.entries.every((e) => (e.details as Record<string, unknown>).product === 'gpu'),
    ).toBe(true);
    expect(data.meta).toMatchObject({ page: 2, limit: 5 });
  });

  it('an unknown filter or a page out of range is a usage error', async () => {
    expect((await cli(['balance', 'entries', '--filter', 'cards', '--json'])).code).toBe(2);
    expect((await cli(['balance', 'entries', '--page', '0', '--json'])).code).toBe(2);
    expect((await cli(['balance', 'entries', '--limit', '500', '--json'])).code).toBe(2);
    expect(walletRequests()).toEqual([]);
  });
});
