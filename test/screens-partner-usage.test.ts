// Photos of the `bladecp partner usage` screens (see test/helpers/screens.ts).
//
//   pnpm vitest run test/screens-partner-usage.test.ts -u

process.env.TZ = 'UTC';

import { seedUsage, usageState } from './helpers/mock/partner-usage.js';
import { type Env, type Scenario, screenSuite } from './helpers/screens.js';

const partner = ({ api }: Env) => {
  api.setPartner();
  seedUsage(api);
};

const enter = () => ({ answers: [''] });
const ACCOUNT = '0193b1c2';

const SCENARIOS: Scenario[] = [
  { name: 'help partner usage', argv: () => ['partner', 'usage', '--help'], signedOut: true },
  {
    name: 'help partner usage limits',
    argv: () => ['partner', 'usage', 'limits', '--help'],
    signedOut: true,
  },
  { name: 'usage list', argv: () => ['partner', 'usage'], setup: partner },
  {
    name: 'usage list empty',
    argv: () => ['partner', 'usage', 'list'],
    setup: ({ api }) => api.setPartner(),
  },
  { name: 'usage show', argv: () => ['partner', 'usage', 'show', ACCOUNT], setup: partner },
  {
    name: 'usage show suspended by bladecp',
    argv: () => ['partner', 'usage', 'show', '0193b3c4'],
    setup: partner,
  },
  { name: 'usage find none', argv: () => ['partner', 'usage', 'find', '9999'], setup: partner },
  {
    name: 'usage limits',
    argv: () => [
      'partner',
      'usage',
      'limits',
      ACCOUNT,
      '--daily',
      '50',
      '--model',
      'deepseek-v3.2',
    ],
    setup: partner,
    options: enter,
  },
  {
    name: 'usage limits stale',
    argv: () => ['partner', 'usage', 'limits', ACCOUNT, '--daily', '50', '--yes'],
    setup: (env) => {
      partner(env);
      usageState(env.api).staleOnce = true;
    },
  },
  {
    name: 'usage suspend declined',
    argv: () => ['partner', 'usage', 'suspend', ACCOUNT, '--capability', 'gpu'],
    setup: partner,
    options: enter,
  },
  {
    name: 'usage reactivate',
    argv: () => ['partner', 'usage', 'reactivate', '0193b2c3'],
    setup: partner,
    options: enter,
  },
  {
    name: 'usage reactivate by bladecp',
    argv: () => ['partner', 'usage', 'reactivate', '0193b3c4', '--yes'],
    setup: partner,
  },
  {
    name: 'usage open',
    argv: () => ['partner', 'usage', 'open', ACCOUNT, '--no-browser'],
    setup: partner,
  },
  {
    name: 'usage spend',
    argv: () => ['partner', 'usage', 'spend', ACCOUNT],
    setup: partner,
  },
  { name: 'usage machines', argv: () => ['partner', 'usage', 'machines', ACCOUNT], setup: partner },
  {
    name: 'usage hibernate-all',
    argv: () => ['partner', 'usage', 'hibernate-all', ACCOUNT, '--yes'],
    setup: partner,
  },
  { name: 'usage keys', argv: () => ['partner', 'usage', 'keys', ACCOUNT], setup: partner },
  { name: 'usage settlements', argv: () => ['partner', 'usage', 'settlements'], setup: partner },
  { name: 'usage catalog', argv: () => ['partner', 'usage', 'catalog'], setup: partner },
  { name: 'usage balance', argv: () => ['partner', 'usage', 'balance'], setup: partner },
  {
    name: 'usage balance entries',
    argv: () => ['partner', 'usage', 'balance', 'entries'],
    setup: partner,
  },
  { name: 'usage for a customer key', argv: () => ['partner', 'usage', 'list'] },
];

screenSuite(SCENARIOS);
