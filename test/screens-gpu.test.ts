// Photos of the `bladecp gpu` screens (see test/helpers/screens.ts).
//
//   pnpm vitest run test/screens-gpu.test.ts -u

process.env.TZ = 'UTC';

import { gpuState, seedSshKeys } from './helpers/mock/gpu.js';
import { grantUsageScopes, usageAccess, walletState } from './helpers/mock/wallet.js';
import { type Env, type Scenario, screenSuite } from './helpers/screens.js';

const usage = ({ api }: Env) => grantUsageScopes(api);

const enter = () => ({ answers: [''] });

const SCENARIOS: Scenario[] = [
  { name: 'help gpu', argv: () => ['gpu', '--help'], signedOut: true },
  { name: 'help gpu create', argv: () => ['gpu', 'create', '--help'], signedOut: true },
  { name: 'gpu catalog', argv: () => ['gpu', 'catalog'], setup: usage },
  {
    name: 'gpu catalog without a balance',
    argv: () => ['gpu', 'catalog'],
    setup: (env) => {
      usage(env);
      walletState(env.api).wallet = null;
    },
  },
  { name: 'gpu list', argv: () => ['gpu'], setup: usage },
  {
    name: 'gpu list empty',
    argv: () => ['gpu', 'list'],
    setup: (env) => {
      usage(env);
      gpuState(env.api).instances = [];
    },
  },
  { name: 'gpu show', argv: () => ['gpu', 'show', 'gpu-01'], setup: usage },
  { name: 'gpu show hibernated', argv: () => ['gpu', 'show', 'lab-l40s'], setup: usage },
  {
    name: 'gpu create',
    argv: () => ['gpu', 'create', '--flavor', 'A100', '--name', 'train-1'],
    setup: usage,
    options: enter,
  },
  {
    name: 'gpu create choose',
    argv: () => ['gpu', 'create'],
    setup: (env) => {
      usage(env);
      seedSshKeys(env.api, 2);
    },
    options: () => ({ answers: ['1', '1', ''] }),
  },
  {
    name: 'gpu create balance too low',
    argv: () => ['gpu', 'create', '--flavor', 'A100', '--yes'],
    setup: (env) => {
      usage(env);
      walletState(env.api).wallet!.availableMicros = 12_500_000;
    },
  },
  {
    name: 'gpu hibernate spend off',
    argv: () => ['gpu', 'hibernate', 'gpu-01'],
    setup: (env) => {
      usage(env);
      usageAccess(env.api).spendEnabled = false;
    },
  },
  {
    name: 'gpu hibernate read-only key',
    argv: () => ['gpu', 'hibernate', 'gpu-01'],
    setup: ({ api }) => grantUsageScopes(api, false),
  },
  { name: 'gpu hibernate', argv: () => ['gpu', 'hibernate', 'gpu-01'], setup: usage },
  { name: 'gpu restore', argv: () => ['gpu', 'restore', 'lab-l40s'], setup: usage },
  { name: 'gpu delete', argv: () => ['gpu', 'delete', 'gpu-01'], setup: usage, options: enter },
  { name: 'gpu delete yes', argv: () => ['gpu', 'delete', 'gpu-01', '--yes'], setup: usage },
  { name: 'gpu ssh-keys', argv: () => ['gpu', 'ssh-keys'], setup: usage },
  {
    name: 'gpu ssh-keys add',
    argv: () => [
      'gpu',
      'ssh-keys',
      'add',
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJm7d3u0FAKEKEYFORTESTSONLY0000000000000 me@laptop',
    ],
    setup: usage,
  },
  {
    name: 'gpu ssh-keys remove',
    argv: () => ['gpu', 'ssh-keys', 'remove', 'notebook'],
    setup: usage,
    options: enter,
  },
];

screenSuite(SCENARIOS);
