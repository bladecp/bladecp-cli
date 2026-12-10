// Photos of the `bladecp balance` screens (see test/helpers/screens.ts).
//
//   pnpm vitest run test/screens-balance.test.ts -u

process.env.TZ = 'UTC';

import { grantUsageScopes, walletState } from './helpers/mock/wallet.js';
import { type Env, type Scenario, screenSuite } from './helpers/screens.js';

const usage = ({ api }: Env) => grantUsageScopes(api, false);

const SCENARIOS: Scenario[] = [
  { name: 'help balance', argv: () => ['balance', '--help'], signedOut: true },
  { name: 'balance', argv: () => ['balance'], setup: usage },
  {
    name: 'balance none yet',
    argv: () => ['balance'],
    setup: (env) => {
      usage(env);
      walletState(env.api).wallet = null;
    },
  },
  { name: 'balance entries', argv: () => ['balance', 'entries', '--limit', '8'], setup: usage },
  {
    name: 'balance entries top-ups',
    argv: () => ['balance', 'entries', '--filter', 'topups'],
    setup: usage,
  },
  {
    name: 'balance entries bad filter',
    argv: () => ['balance', 'entries', '--filter', 'cards'],
    setup: usage,
  },
  {
    name: 'balance without the scope',
    argv: () => ['balance'],
    setup: ({ api }) => {
      api.me = { ...api.me, scopes: ['customer:read'] };
    },
  },
];

screenSuite(SCENARIOS);
