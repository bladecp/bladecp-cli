// Photos of the `bladecp ai` screens (see test/helpers/screens.ts).
//
//   pnpm vitest run test/screens-ai.test.ts -u

process.env.TZ = 'UTC';

import { aiState } from './helpers/mock/ai.js';
import { grantUsageScopes, usageAccess } from './helpers/mock/wallet.js';
import { type Env, type Scenario, screenSuite } from './helpers/screens.js';

const usage = ({ api }: Env) => grantUsageScopes(api);

const enter = () => ({ answers: [''] });

const SCENARIOS: Scenario[] = [
  { name: 'help ai', argv: () => ['ai', '--help'], signedOut: true },
  { name: 'help ai keys create', argv: () => ['ai', 'keys', 'create', '--help'], signedOut: true },
  { name: 'ai models', argv: () => ['ai', 'models'], setup: usage },
  { name: 'ai keys', argv: () => ['ai', 'keys'], setup: usage },
  {
    name: 'ai keys empty',
    argv: () => ['ai', 'keys', 'list'],
    setup: (env) => {
      usage(env);
      aiState(env.api).keys = [];
    },
  },
  {
    name: 'ai keys create',
    argv: () => ['ai', 'keys', 'create', '--name', 'ci', '--spend-cap', '20'],
    setup: usage,
  },
  {
    name: 'ai keys create lost',
    argv: () => ['ai', 'keys', 'create', '--name', 'ci'],
    setup: (env) => {
      usage(env);
      aiState(env.api).dropNextCreate = 'after';
    },
  },
  {
    name: 'ai keys update',
    argv: () => ['ai', 'keys', 'update', 'staging', '--spend-cap', '30', '--all-models'],
    setup: usage,
    options: enter,
  },
  {
    name: 'ai keys revoke',
    argv: () => ['ai', 'keys', 'revoke', 'prod'],
    setup: usage,
    options: enter,
  },
  { name: 'ai usage', argv: () => ['ai', 'usage'], setup: usage },
  { name: 'ai limits', argv: () => ['ai', 'limits'], setup: usage },
  {
    name: 'ai limits set',
    argv: () => ['ai', 'limits', 'set', '--daily', '5', '--monthly', '100'],
    setup: usage,
    options: enter,
  },
  {
    name: 'ai limits set spend off',
    argv: () => ['ai', 'limits', 'set', '--daily', '5', '--yes'],
    setup: (env) => {
      usage(env);
      usageAccess(env.api).spendEnabled = false;
    },
  },
];

screenSuite(SCENARIOS);
