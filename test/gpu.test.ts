// `bladecp gpu`: the requests each command sends, the JSON envelope, the
// human output, money in the currency of the balance, the questions before
// spending, --yes without a terminal, and the refusals of the API
// (scope, actions that spend money turned off, balance too low).

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  FLAVOR_A100,
  FLAVOR_H100,
  gpuState,
  HIBERNATED,
  MACHINE,
  OTHER_SSH_KEY,
  SSH_KEY,
  seedSshKeys,
} from './helpers/mock/gpu.js';
import { grantUsageScopes, TOP_UP_URL, usageAccess, walletState } from './helpers/mock/wallet.js';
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

const gpuRequests = () => api.requests.filter((r) => r.path.startsWith('/api/v1/customer/me/gpu/'));
const writes = () => gpuRequests().filter((r) => r.method !== 'GET');
const error = (stdout: string) => parseJson(stdout).error as Record<string, unknown>;

describe('bladecp gpu catalog', () => {
  it('lists the cards with prices in the currency of the balance', async () => {
    const result = await cli(['gpu', 'catalog'], { tty: true });
    expect(result.code).toBe(0);
    expect(gpuRequests().at(-1)).toMatchObject({
      method: 'GET',
      path: '/api/v1/customer/me/gpu/catalog',
    });
    for (const text of [
      'A100',
      'R$9.87/h',
      'R$0.061/h',
      'R$20.12',
      'out of stock',
      '3 cards · prices in BRL',
    ]) {
      expect(result.stdout).toContain(text);
    }
    expect(result.stdout).toContain('Available balance: R$412.50.');
    expect(result.stdout).toContain('bladecp gpu create --flavor 0193a0c2');
  });

  it('--currency goes to the API; --json is the API data in micros', async () => {
    const result = await cli(['gpu', 'catalog', '--currency', 'USD', '--json']);
    expect(gpuRequests().at(-1)?.search).toBe('?currency=USD');
    const data = parseJson(result.stdout).data as Record<string, unknown>;
    const flavors = data.flavors as Record<string, unknown>[];
    expect(flavors[0]).toMatchObject({
      uuid: FLAVOR_A100,
      hourMicros: 9_870_000,
      requiredMicros: 20_118_000,
    });
  });

  it('before the first top-up, says where to top up', async () => {
    walletState(api).wallet = null;
    const result = await cli(['gpu', 'catalog'], { tty: true });
    expect(result.stdout).toContain('The account has no balance yet');
  });
});

describe('bladecp gpu list and show', () => {
  it('the group alone lists the machines', async () => {
    const list = await cli(['gpu', 'list'], { tty: true });
    expect(list.code).toBe(0);
    for (const text of ['gpu-01', 'lab-l40s', 'on', 'hibernated', '2 machines']) {
      expect(list.stdout).toContain(text);
    }
    const alone = await cli(['gpu'], { tty: true });
    expect(alone.stdout).toBe(list.stdout);
  });

  it('--all asks for the deleted machines too', async () => {
    await cli(['gpu', 'list', '--all', '--json']);
    expect(gpuRequests().at(-1)?.search).toBe('?includeDeleted=true');
  });

  it('show reads the machine, the sessions and 7 days of spend', async () => {
    const result = await cli(['gpu', 'show', 'gpu-01'], { tty: true });
    expect(result.code).toBe(0);
    expect(gpuRequests().map((r) => `${r.method} ${r.path}${r.search}`)).toEqual([
      'GET /api/v1/customer/me/gpu/instances',
      `GET /api/v1/customer/me/gpu/instances/${MACHINE}`,
      `GET /api/v1/customer/me/gpu/instances/${MACHINE}/sessions`,
      `GET /api/v1/customer/me/gpu/instances/${MACHINE}/spend?days=7`,
    ]);
    for (const text of [
      'ssh ubuntu@198.51.100.24',
      'ssh -L 8888:localhost:8888 ubuntu@198.51.100.24',
      'R$9.87/h on · R$0.061/h hibernated',
      '2 h 15 min so far · R$22.21',
      'Last 7 days',
      'R$182.34',
      'bladecp gpu hibernate gpu-01',
    ]) {
      expect(result.stdout).toContain(text);
    }
  });

  it('show --json carries the machine, the sessions and the spend as the API sent them', async () => {
    const result = await cli(['gpu', 'show', '0198e0f0', '--json']);
    const data = parseJson(result.stdout).data as Record<string, Record<string, unknown>>;
    expect(data.instance).toMatchObject({ uuid: HIBERNATED, state: 'hibernated' });
    expect(data.sessions).toEqual([]);
    expect(data.spend).toMatchObject({ currency: 'BRL', monthMicros: 182_340_000 });
  });

  it('a hibernated machine shows how to turn it on', async () => {
    const result = await cli(['gpu', 'show', 'lab-l40s'], { tty: true });
    expect(result.stdout).toContain('bladecp gpu restore lab-l40s');
    expect(result.stdout).toContain('The SSH command shows up when the machine is on.');
  });

  it('an unknown machine is not found', async () => {
    const result = await cli(['gpu', 'show', 'nope', '--json']);
    expect(result.code).toBe(5);
  });
});

describe('bladecp gpu create', () => {
  it('without a terminal, needs --yes and says the whole command', async () => {
    const result = await cli(['gpu', 'create', '--flavor', 'A100', '--json']);
    expect(result.code).toBe(2);
    const failure = error(result.stdout);
    expect(failure.code).toBe('confirmation_required');
    expect(failure.message).toContain(
      `bladecp gpu create --flavor ${FLAVOR_A100} --name gpu-02 --ssh-key ${SSH_KEY} --yes`,
    );
    expect(writes()).toEqual([]);
  });

  it('with --yes, sends the body with an idempotency key', async () => {
    const result = await cli([
      'gpu',
      'create',
      '--flavor',
      'a100',
      '--name',
      'train-1',
      '--recipe',
      'jupyter',
      '--yes',
      '--json',
    ]);
    expect(result.code).toBe(0);
    const post = writes()[0]!;
    expect(post).toMatchObject({ method: 'POST', path: '/api/v1/customer/me/gpu/instances' });
    expect(post.body).toEqual({
      name: 'train-1',
      flavorUuid: FLAVOR_A100,
      recipe: 'jupyter',
      sshKeyUuids: [SSH_KEY],
    });
    expect(post.headers['idempotency-key']).toMatch(/^[0-9a-f-]{36}$/);
    const data = parseJson(result.stdout).data as Record<string, unknown>;
    expect(data.replayed).toBe(false);
    expect(data.instance).toMatchObject({ name: 'train-1', state: 'requested' });
  });

  it('on a terminal, asks the card and confirms the price and the reservation', async () => {
    seedSshKeys(api, 2);
    const result = await cli(['gpu', 'create'], { tty: true, answers: ['2', '1', 'y'] });
    expect(result.code).toBe(0);
    expect(result.stderr).toContain('Which card?');
    expect(result.stderr).toContain('Which SSH key opens the machine?');
    expect(result.stderr).toContain('R$5.43/h on · R$0.061/h hibernated');
    expect(result.stderr).toContain('Reserves R$15.68 from the balance now');
    expect(result.stderr).toContain('Available balance: R$412.50');
    expect(writes()[0]?.body).toMatchObject({ flavorUuid: '0193b1d4-0000-7000-8000-000000000c01' });
    expect(result.stdout).toContain('Machine gpu-02 created.');
  });

  it('declining sends nothing', async () => {
    const result = await cli(['gpu', 'create', '--flavor', 'A100'], { tty: true, answers: ['n'] });
    expect(result.code).toBe(0);
    expect(result.stdout + result.stderr).toContain('Nothing was changed.');
    expect(writes()).toEqual([]);
  });

  it('a card out of stock is refused by the API; no stock at all, by the CLI', async () => {
    const out = await cli(['gpu', 'create', '--flavor', FLAVOR_H100, '--yes', '--json']);
    expect(out.code).toBe(6);
    expect(error(out.stdout).code).toBe('out_of_stock');
    for (const f of gpuState(api).catalog.flavors as Record<string, unknown>[]) f.inStock = false;
    const none = await cli(['gpu', 'create'], { tty: true });
    expect(none.code).toBe(6);
    expect(none.stderr).toContain('exit 6 · no_stock');
  });

  it('the balance too low: exit 6 with how much is missing and the top-up page', async () => {
    walletState(api).wallet!.availableMicros = 12_500_000;
    const json = await cli(['gpu', 'create', '--flavor', 'A100', '--yes', '--json']);
    expect(json.code).toBe(6);
    expect(error(json.stdout)).toMatchObject({
      code: 'insufficient_balance',
      status: 402,
      message: 'The balance does not cover this: R$7.62 is missing.',
      missingMicros: 7_618_000,
      currency: 'BRL',
      topUpUrl: TOP_UP_URL,
    });
    const human = await cli(['gpu', 'create', '--flavor', 'A100', '--yes'], { tty: true });
    expect(human.stderr).toContain('R$7.62 is missing');
    expect(human.stderr).toContain(TOP_UP_URL);
  });

  it('no balance yet: exit 6 wallet_required with the top-up page', async () => {
    walletState(api).wallet = null;
    const result = await cli(['gpu', 'create', '--flavor', 'A100', '--yes', '--json']);
    expect(result.code).toBe(6);
    expect(error(result.stdout)).toMatchObject({ code: 'wallet_required', topUpUrl: TOP_UP_URL });
  });

  it('a machine needs an SSH key; a key that does not exist is a usage error', async () => {
    seedSshKeys(api, 0);
    const none = await cli(['gpu', 'create', '--flavor', 'A100', '--yes', '--json']);
    expect(none.code).toBe(2);
    expect(error(none.stdout).hint).toContain('bladecp gpu ssh-keys add');
    seedSshKeys(api, 2);
    const unknown = await cli([
      'gpu',
      'create',
      '--flavor',
      'A100',
      '--ssh-key',
      'nope',
      '--yes',
      '--json',
    ]);
    expect(unknown.code).toBe(2);
    const both = await cli([
      'gpu',
      'create',
      '--flavor',
      'A100',
      '--ssh-key',
      'notebook',
      '--ssh-key',
      OTHER_SSH_KEY,
      '--yes',
      '--json',
    ]);
    expect(both.code).toBe(0);
    expect(writes().at(-1)?.body).toMatchObject({ sshKeyUuids: [SSH_KEY, OTHER_SSH_KEY] });
  });

  it('an unknown card or recipe is a usage error, before any write', async () => {
    expect((await cli(['gpu', 'create', '--flavor', 'Z9', '--yes', '--json'])).code).toBe(2);
    expect((await cli(['gpu', 'create', '--recipe', 'comfy', '--yes', '--json'])).code).toBe(2);
    expect(writes()).toEqual([]);
  });
});

describe('bladecp gpu hibernate, restore, reboot and delete', () => {
  it('hibernate and restore run without a question', async () => {
    const hibernate = await cli(['gpu', 'hibernate', 'gpu-01']);
    expect(hibernate.code).toBe(0);
    expect(writes().at(-1)).toMatchObject({
      method: 'POST',
      path: `/api/v1/customer/me/gpu/instances/${MACHINE}/hibernate`,
    });
    expect(hibernate.stdout).toContain('only the disk is charged');
    const restore = await cli(['gpu', 'restore', 'lab-l40s', '--json']);
    expect(writes().at(-1)?.path).toBe(`/api/v1/customer/me/gpu/instances/${HIBERNATED}/restore`);
    expect(parseJson(restore.stdout).data).toMatchObject({ uuid: HIBERNATED, state: 'restoring' });
  });

  it('a machine in the wrong state is refused with exit 6', async () => {
    const result = await cli(['gpu', 'restore', 'gpu-01', '--json']);
    expect(result.code).toBe(6);
    expect(error(result.stdout).code).toBe('invalid_state');
  });

  it('reboot asks on a terminal; declining sends nothing', async () => {
    const declined = await cli(['gpu', 'reboot', 'gpu-01'], { tty: true, answers: ['n'] });
    expect(declined.code).toBe(0);
    expect(writes()).toEqual([]);
    const done = await cli(['gpu', 'reboot', 'gpu-01'], { tty: true, answers: ['y'] });
    expect(done.code).toBe(0);
    expect(writes().at(-1)?.path).toBe(`/api/v1/customer/me/gpu/instances/${MACHINE}/reboot`);
  });

  it('delete needs --yes without a terminal', async () => {
    const refused = await cli(['gpu', 'delete', 'gpu-01', '--json']);
    expect(refused.code).toBe(2);
    expect(error(refused.stdout)).toMatchObject({ code: 'confirmation_required' });
    expect(writes()).toEqual([]);
    const done = await cli(['gpu', 'delete', 'gpu-01', '--yes', '--json']);
    expect(done.code).toBe(0);
    expect(writes().at(-1)).toMatchObject({
      method: 'DELETE',
      path: `/api/v1/customer/me/gpu/instances/${MACHINE}`,
    });
    expect(parseJson(done.stdout).data).toMatchObject({ state: 'deleting' });
  });

  it('actions that spend money turned off: exit 4 and where to turn them on', async () => {
    usageAccess(api).spendEnabled = false;
    const json = await cli(['gpu', 'hibernate', 'gpu-01', '--json']);
    expect(json.code).toBe(4);
    const failure = error(json.stdout);
    expect(failure.code).toBe('spend_actions_disabled');
    expect(failure.hint).toContain('/account/api-keys');
    const human = await cli(['gpu', 'hibernate', 'gpu-01'], { tty: true });
    expect(human.stderr).toContain('Actions that spend money are turned off');
  });

  it('a key without gpu:write: exit 4, the scope named and how to get it', async () => {
    grantUsageScopes(api, false);
    const result = await cli(['gpu', 'hibernate', 'gpu-01', '--json']);
    expect(result.code).toBe(4);
    expect(error(result.stdout)).toMatchObject({
      code: 'insufficient_scope',
      message: 'Your API key does not have the permission gpu:write.',
      requiredScopes: ['gpu:write'],
    });
    expect(error(result.stdout).hint).toContain('actions that spend money');
  });

  it('a key without gpu:read is told so on a read too', async () => {
    api.me = { ...api.me, scopes: ['customer:read'] };
    const result = await cli(['gpu', 'list', '--json']);
    expect(result.code).toBe(4);
    expect(error(result.stdout).message).toContain('gpu:read');
  });
});

describe('bladecp gpu ssh-keys', () => {
  it('lists the keys with the fingerprint', async () => {
    const result = await cli(['gpu', 'ssh-keys'], { tty: true });
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('notebook');
    expect(result.stdout).toContain('ssh-ed25519');
  });

  it('adds a public key from a file, named after its comment', async () => {
    const file = join(dir.path, 'id_ed25519.pub');
    writeFileSync(
      file,
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJm7d3u0FAKEKEYFORTESTSONLY0000000000000 me@laptop\n',
    );
    const result = await cli(['gpu', 'ssh-keys', 'add', file, '--json']);
    expect(result.code).toBe(0);
    expect(writes().at(-1)).toMatchObject({
      method: 'POST',
      path: '/api/v1/customer/me/gpu/ssh-keys',
    });
    expect(writes().at(-1)?.body).toEqual({
      name: 'me@laptop',
      publicKey: readFileSync(file, 'utf8').trim(),
    });
  });

  it('refuses a private key without sending it', async () => {
    const file = join(dir.path, 'id_ed25519');
    writeFileSync(
      file,
      [
        ['-----BEGIN', 'OPENSSH PRIVATE KEY-----'].join(' '),
        'FAKE',
        ['-----END', 'OPENSSH PRIVATE KEY-----'].join(' '),
        '',
      ].join('\n'),
    );
    const result = await cli(['gpu', 'ssh-keys', 'add', file, '--json']);
    expect(result.code).toBe(2);
    expect(writes()).toEqual([]);
    expect(result.stdout).not.toContain('FAKE');
  });

  it('removes a key by its name after the question', async () => {
    const result = await cli(['gpu', 'ssh-keys', 'remove', 'notebook'], {
      tty: true,
      answers: ['y'],
    });
    expect(result.code).toBe(0);
    expect(writes().at(-1)).toMatchObject({
      method: 'DELETE',
      path: `/api/v1/customer/me/gpu/ssh-keys/${SSH_KEY}`,
    });
    expect(result.stdout).toContain('SSH key notebook removed.');
  });
});
