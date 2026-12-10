import type { GroupSpec, OptionDef } from '../../args.js';

/** Options only this group uses (reuse the shared ones when the meaning is the same). */
export const options = {
  days: { type: 'string', syntax: '--days <n>', key: 'ai.option.days' },
  'spend-cap': {
    type: 'string',
    syntax: '--spend-cap <amount|none>',
    key: 'ai.option.spendCap',
  },
  model: { type: 'string', multiple: true, syntax: '--model <id>', key: 'ai.option.model' },
  'all-models': { type: 'boolean', syntax: '--all-models', key: 'ai.option.allModels' },
  'expires-in': { type: 'string', syntax: '--expires-in <days>', key: 'ai.option.expiresIn' },
  daily: { type: 'string', syntax: '--daily <amount|none>', key: 'ai.option.daily' },
  monthly: { type: 'string', syntax: '--monthly <amount|none>', key: 'ai.option.monthly' },
} as const satisfies Record<string, OptionDef>;

const KEY_ARG: [string, 'ai.help.keyArg'] = ['<key>', 'ai.help.keyArg'];

export const group: GroupSpec = {
  topics: [
    { path: ['ai'], summary: 'ai.help.topic', group: 'usage' },
    { path: ['ai', 'keys'], summary: 'ai.help.keysTopic', group: 'usage' },
  ],
  commands: [
    {
      id: 'ai.models',
      path: ['ai', 'models'],
      args: [],
      options: ['currency'],
      usage: 'bladecp ai models [--currency <code>]',
      summary: 'ai.help.models',
      group: 'usage',
      optionHelp: { currency: 'ai.option.currency' },
    },
    {
      id: 'ai.keys.list',
      path: ['ai', 'keys', 'list'],
      args: [],
      options: [],
      usage: 'bladecp ai keys list',
      summary: 'ai.help.keysList',
      group: 'usage',
    },
    {
      id: 'ai.keys.create',
      path: ['ai', 'keys', 'create'],
      args: [],
      options: ['name', 'spend-cap', 'model', 'expires-in'],
      usage:
        'bladecp ai keys create --name <name> [--spend-cap <amount>] [--model <id>] [--expires-in <days>]',
      summary: 'ai.help.keysCreate',
      group: 'usage',
      optionHelp: { name: 'ai.option.name' },
    },
    {
      id: 'ai.keys.update',
      path: ['ai', 'keys', 'update'],
      args: ['key'],
      options: ['name', 'spend-cap', 'model', 'all-models', 'yes'],
      usage:
        'bladecp ai keys update <key> [--name <name>] [--spend-cap <amount|none>] [--model <id> | --all-models] [--yes]',
      summary: 'ai.help.keysUpdate',
      group: 'usage',
      optionHelp: { name: 'ai.option.newName' },
    },
    {
      id: 'ai.keys.revoke',
      path: ['ai', 'keys', 'revoke'],
      args: ['key'],
      options: ['yes'],
      usage: 'bladecp ai keys revoke <key> [--yes]',
      summary: 'ai.help.keysRevoke',
      group: 'usage',
    },
    {
      id: 'ai.usage',
      path: ['ai', 'usage'],
      args: [],
      options: ['days'],
      usage: 'bladecp ai usage [--days <n>]',
      summary: 'ai.help.usage',
      group: 'usage',
    },
    {
      id: 'ai.limits',
      path: ['ai', 'limits'],
      args: [],
      options: [],
      usage: 'bladecp ai limits',
      summary: 'ai.help.limits',
      group: 'usage',
    },
    {
      id: 'ai.limits.set',
      path: ['ai', 'limits', 'set'],
      args: [],
      options: ['daily', 'monthly', 'yes'],
      usage: 'bladecp ai limits set [--daily <amount|none>] [--monthly <amount|none>] [--yes]',
      summary: 'ai.help.limitsSet',
      group: 'usage',
    },
  ],
  extras: {
    'ai.models': {
      desc: 'ai.help.modelsDesc',
      examples: [
        ['bladecp ai models', 'ai.ex.models'],
        ['bladecp ai models --currency BRL --json', 'ai.ex.modelsJson'],
      ],
      notes: ['ai.help.moneyNote'],
      seeAlso: ['bladecp ai keys create --name <name>'],
    },
    'ai.keys.list': {
      desc: 'ai.help.keysListDesc',
      examples: [['bladecp ai keys', 'ai.ex.keysList']],
      seeAlso: ['bladecp ai keys create --name <name>'],
    },
    'ai.keys.create': {
      desc: 'ai.help.keysCreateDesc',
      examples: [
        ['bladecp ai keys create --name ci --spend-cap 20', 'ai.ex.keysCreate'],
        [
          'bladecp ai keys create --name bot --model deepseek-v3.2 --expires-in 30 --json',
          'ai.ex.keysCreateJson',
        ],
      ],
      notes: ['ai.help.keysCreateNote', 'ai.help.spendNote'],
      seeAlso: ['bladecp ai keys list'],
    },
    'ai.keys.update': {
      desc: 'ai.help.keysUpdateDesc',
      args: [KEY_ARG],
      examples: [
        ['bladecp ai keys update ci --spend-cap 50', 'ai.ex.keysUpdate'],
        ['bladecp ai keys update ci --all-models --spend-cap none', 'ai.ex.keysUpdateOpen'],
      ],
      notes: ['ai.help.spendNote'],
    },
    'ai.keys.revoke': {
      desc: 'ai.help.keysRevokeDesc',
      args: [KEY_ARG],
      examples: [['bladecp ai keys revoke ci --yes', 'ai.ex.keysRevoke']],
      notes: ['ai.help.spendNote'],
    },
    'ai.usage': {
      desc: 'ai.help.usageDesc',
      examples: [
        ['bladecp ai usage', 'ai.ex.usage'],
        ['bladecp ai usage --days 30 --json', 'ai.ex.usageJson'],
      ],
    },
    'ai.limits': {
      desc: 'ai.help.limitsDesc',
      examples: [['bladecp ai limits', 'ai.ex.limits']],
      seeAlso: ['bladecp ai limits set'],
    },
    'ai.limits.set': {
      desc: 'ai.help.limitsSetDesc',
      examples: [
        ['bladecp ai limits set --daily 5 --monthly 100', 'ai.ex.limitsSet'],
        ['bladecp ai limits set --daily none', 'ai.ex.limitsSetNone'],
      ],
      notes: ['ai.help.spendNote'],
    },
  },
  // i18n-exempt: the words of a command group, not text for people.
  defaults: { 'ai keys': 'ai.keys.list' },
};
