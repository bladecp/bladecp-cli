// `bladecp ai`: models, model keys (the text shown once, never written to a
// file or a log, listed before a retry after a network failure), usage,
// limits and the budget, with the refusals of the API.

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { aiState, CAPPED_KEY, MODEL_KEY, PLAINTEXT } from './helpers/mock/ai.js';
import { grantUsageScopes, usageAccess } from './helpers/mock/wallet.js';
import { LIVE_KEY, type MockApi, startMockApi } from './helpers/mock-api.js';
import { parseJson, type RunOptions, runCli, tempDir } from './helpers/run.js';

let api: MockApi;
let dir: ReturnType<typeof tempDir>;

beforeEach(async () => {
  api = await startMockApi();
  dir = tempDir();
  grantUsageScopes(api);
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

const aiRequests = () => api.requests.filter((r) => r.path.startsWith('/api/v1/customer/me/ai/'));
const writes = () => aiRequests().filter((r) => r.method !== 'GET');
const error = (stdout: string) => parseJson(stdout).error as Record<string, unknown>;

/** Every file under a folder, as text. */
function filesUnder(path: string): string[] {
  return readdirSync(path).flatMap((name) => {
    const full = join(path, name);
    return statSync(full).isDirectory() ? filesUnder(full) : [readFileSync(full, 'utf8')];
  });
}

describe('bladecp ai models', () => {
  it('lists the models with prices per million tokens and the address', async () => {
    const result = await cli(['ai', 'models'], { tty: true });
    expect(result.code).toBe(0);
    for (const text of ['deepseek-v3.2', 'DeepSeek V3.2', '128K', 'R$1.55', 'R$6.20', 'R$0.0031']) {
      expect(result.stdout).toContain(text);
    }
    expect(result.stdout).toContain('https://api.bladecp.com/api/v1/inference/v1');
  });

  it('--currency goes to the API; --json keeps micros', async () => {
    const result = await cli(['ai', 'models', '--currency', 'EUR', '--json']);
    expect(aiRequests().at(-1)?.search).toBe('?currency=EUR');
    const data = parseJson(result.stdout).data as Record<string, unknown>;
    expect((data.models as Record<string, unknown>[])[0]).toMatchObject({
      inputMicrosPerM: 1_550_000,
    });
  });
});

describe('bladecp ai keys', () => {
  it('lists the keys with the hint, never the text', async () => {
    const list = await cli(['ai', 'keys', 'list'], { tty: true });
    expect(list.code).toBe(0);
    for (const text of [
      'prod',
      'bcp_ai…a1F9',
      'R$1.23 of R$50.00',
      'cap reached',
      '2 of 20 keys',
    ]) {
      expect(list.stdout).toContain(text);
    }
    const alone = await cli(['ai', 'keys'], { tty: true });
    expect(alone.stdout).toBe(list.stdout);
  });

  it('create sends the body without an idempotency key and shows the text once', async () => {
    const result = await cli(
      [
        'ai',
        'keys',
        'create',
        '--name',
        'ci',
        '--spend-cap',
        '20',
        '--model',
        'deepseek-v3.2',
        '--expires-in',
        '30',
      ],
      { tty: true },
    );
    expect(result.code).toBe(0);
    const post = writes()[0]!;
    expect(post).toMatchObject({ method: 'POST', path: '/api/v1/customer/me/ai/keys' });
    expect(post.body).toEqual({
      name: 'ci',
      spendCapMicros: 20_000_000,
      allowedModels: ['deepseek-v3.2'],
      expiresInDays: 30,
    });
    expect(post.headers['idempotency-key']).toBeUndefined();
    expect(result.stdout.split(PLAINTEXT)).toHaveLength(2);
    expect(result.stderr).not.toContain(PLAINTEXT);
    expect(result.stdout).toContain('This is the only time the key shows.');
    expect(filesUnder(dir.path).some((text) => text.includes(PLAINTEXT))).toBe(false);
  });

  it('without a terminal, stdout is the key alone; --debug never logs it', async () => {
    const result = await cli(['ai', 'keys', 'create', '--name', 'ci', '--debug']);
    expect(result.code).toBe(0);
    expect(result.stdout.trim()).toBe(PLAINTEXT);
    expect(result.stderr).not.toContain(PLAINTEXT);
    expect(filesUnder(dir.path).some((text) => text.includes(PLAINTEXT))).toBe(false);
  });

  it('a model key the API echoes in an error is redacted', async () => {
    api.fail({
      path: /\/me\/ai\/usage$/,
      status: 400,
      body: { error: true, code: 'invalid_days', message: `bad key ${PLAINTEXT}` },
      times: 2,
    });
    const human = await cli(['ai', 'usage'], { tty: true });
    const json = await cli(['ai', 'usage', '--json']);
    for (const result of [human, json]) {
      expect(result.stdout + result.stderr).not.toContain(PLAINTEXT);
    }
    expect(json.stdout).toContain('bcp_ai_[redacted]');
  });

  it('--json carries the text for scripts and agents', async () => {
    const result = await cli(['ai', 'keys', 'create', '--name', 'ci', '--json']);
    expect(parseJson(result.stdout).data).toMatchObject({
      plaintext: PLAINTEXT,
      key: { name: 'ci' },
    });
  });

  it('a name in use is refused with exit 6', async () => {
    const result = await cli(['ai', 'keys', 'create', '--name', 'prod', '--json']);
    expect(result.code).toBe(6);
    expect(error(result.stdout).code).toBe('model_key_name_in_use');
  });

  it('the connection drops after the key was made: lists, does not resend, says to revoke', async () => {
    aiState(api).dropNextCreate = 'after';
    const result = await cli(['ai', 'keys', 'create', '--name', 'ci', '--json']);
    expect(result.code).toBe(8);
    expect(error(result.stdout)).toMatchObject({ code: 'model_key_lost' });
    expect(error(result.stdout).hint).toContain('bladecp ai keys revoke ci');
    expect(aiRequests().map((r) => r.method)).toEqual(['POST', 'GET']);
    expect(result.stdout).not.toContain(PLAINTEXT);
  });

  it('the connection drops before the key was made: lists, then sends once more', async () => {
    aiState(api).dropNextCreate = 'before';
    const result = await cli(['ai', 'keys', 'create', '--name', 'ci', '--json']);
    expect(result.code).toBe(0);
    expect(aiRequests().map((r) => r.method)).toEqual(['POST', 'GET', 'POST']);
    expect(parseJson(result.stdout).data).toMatchObject({ plaintext: PLAINTEXT });
  });

  it('--name is required and the cap must be an amount', async () => {
    expect((await cli(['ai', 'keys', 'create', '--json'])).code).toBe(2);
    expect(
      (await cli(['ai', 'keys', 'create', '--name', 'x', '--spend-cap', 'lots', '--json'])).code,
    ).toBe(2);
    expect(writes()).toEqual([]);
  });

  it('update sends only what changes; "none" removes the cap', async () => {
    const result = await cli([
      'ai',
      'keys',
      'update',
      'staging',
      '--spend-cap',
      'none',
      '--all-models',
      '--json',
    ]);
    expect(result.code).toBe(0);
    expect(writes().at(-1)).toMatchObject({
      method: 'PATCH',
      path: `/api/v1/customer/me/ai/keys/${CAPPED_KEY}`,
      body: { spendCapMicros: null, allowedModels: null },
    });
  });

  it('update with nothing to change, or both model options, is a usage error', async () => {
    expect((await cli(['ai', 'keys', 'update', 'prod', '--json'])).code).toBe(2);
    expect(
      (await cli(['ai', 'keys', 'update', 'prod', '--model', 'x', '--all-models', '--json'])).code,
    ).toBe(2);
    expect(writes()).toEqual([]);
  });

  it('revoke asks on a terminal and sends DELETE', async () => {
    const result = await cli(['ai', 'keys', 'revoke', 'prod'], { tty: true, answers: ['y'] });
    expect(result.code).toBe(0);
    expect(writes().at(-1)).toMatchObject({
      method: 'DELETE',
      path: `/api/v1/customer/me/ai/keys/${MODEL_KEY}`,
    });
    expect(result.stdout).toContain('Model key prod revoked.');
  });

  it('a key without ai:write is told which scope and how to get it', async () => {
    grantUsageScopes(api, false);
    const result = await cli(['ai', 'keys', 'create', '--name', 'ci', '--json']);
    expect(result.code).toBe(4);
    expect(error(result.stdout)).toMatchObject({
      code: 'insufficient_scope',
      requiredScopes: ['ai:write'],
    });
  });

  it('actions that spend money turned off: exit 4', async () => {
    usageAccess(api).spendEnabled = false;
    const result = await cli(['ai', 'keys', 'revoke', 'prod', '--yes', '--json']);
    expect(result.code).toBe(4);
    expect(error(result.stdout).code).toBe('spend_actions_disabled');
  });
});

describe('bladecp ai usage and limits', () => {
  it('usage sums the days asked, by model and by key', async () => {
    const result = await cli(['ai', 'usage', '--days', '30'], { tty: true });
    expect(result.code).toBe(0);
    expect(aiRequests().at(-1)?.search).toBe('?days=30');
    for (const text of [
      '412 requests · R$3.21',
      'DeepSeek V3.2',
      'old (revoked)',
      '1,478,400 in',
    ]) {
      expect(result.stdout).toContain(text);
    }
  });

  it('usage --days out of range is a usage error', async () => {
    expect((await cli(['ai', 'usage', '--days', '91', '--json'])).code).toBe(2);
    expect(aiRequests()).toEqual([]);
  });

  it('limits shows the spend in force, the budget and the ceiling', async () => {
    const result = await cli(['ai', 'limits'], { tty: true });
    expect(result.code).toBe(0);
    for (const text of [
      'Requests per minute',
      '200,000',
      'Your budget',
      'Ceiling of the account',
    ]) {
      expect(result.stdout).toContain(text);
    }
  });

  it('limits set keeps the budget not given and sends PUT', async () => {
    const result = await cli(['ai', 'limits', 'set', '--monthly', '100', '--json']);
    expect(result.code).toBe(0);
    expect(writes().at(-1)).toMatchObject({
      method: 'PUT',
      path: '/api/v1/customer/me/ai/limits',
      body: { dailySpendCapMicros: 50_000_000, monthlySpendCapMicros: 100_000_000 },
    });
  });

  it('limits set without --daily or --monthly is a usage error', async () => {
    expect((await cli(['ai', 'limits', 'set', '--json'])).code).toBe(2);
  });

  it('a blocked account is told so (exit 4), not "not found"', async () => {
    usageAccess(api).blocked = true;
    const result = await cli(['ai', 'models', '--json']);
    expect(result.code).toBe(4);
    expect(error(result.stdout).code).toBe('usage_access_blocked');
  });
});
