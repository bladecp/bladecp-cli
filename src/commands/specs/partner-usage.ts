import type { CommandSpec, GroupSpec, OptionDef } from '../../args.js';
import type { MessageKey } from '../../i18n/index.js';

/** Options only this group uses (reuse the shared ones when the meaning is the same). */
export const options = {
  capability: {
    type: 'string',
    syntax: '--capability <gpu|ai>',
    key: 'partnerUsage.option.capability',
  },
  card: {
    type: 'string',
    multiple: true,
    syntax: '--card <id>',
    key: 'partnerUsage.option.card',
  },
  'all-cards': { type: 'boolean', syntax: '--all-cards', key: 'partnerUsage.option.allCards' },
  'max-machines': {
    type: 'string',
    syntax: '--max-machines <n|none>',
    key: 'partnerUsage.option.maxMachines',
  },
  from: { type: 'string', syntax: '--from <YYYY-MM-DD>', key: 'partnerUsage.option.from' },
  to: { type: 'string', syntax: '--to <YYYY-MM-DD>', key: 'partnerUsage.option.to' },
  by: { type: 'string', syntax: '--by <hour|day>', key: 'partnerUsage.option.by' },
  account: { type: 'string', syntax: '--account <id>', key: 'partnerUsage.option.account' },
} as const satisfies Record<string, OptionDef>;

const ACCOUNT_ARG: [string, MessageKey] = ['<account>', 'partnerUsage.help.accountArg'];
const EXAMPLE = '0193b1c2';

/** A command on one usage account: `bladecp partner usage <word> <account> ...`. */
function onAccount(
  word: string,
  summary: MessageKey,
  opts: CommandSpec['options'] = [],
  usageTail = '',
  optionHelp: CommandSpec['optionHelp'] = {},
): CommandSpec {
  return {
    id: `partner.usage.${word}`,
    path: ['partner', 'usage', word],
    args: ['account'],
    options: opts,
    usage: `bladecp partner usage ${word} <account>${usageTail}`,
    summary,
    group: 'partner',
    partner: true,
    optionHelp,
  };
}

export const group: GroupSpec = {
  topics: [
    {
      path: ['partner', 'usage'],
      summary: 'partnerUsage.help.topic',
      group: 'partner',
      partner: true,
    },
  ],
  commands: [
    {
      id: 'partner.usage.list',
      path: ['partner', 'usage', 'list'],
      args: [],
      options: ['status', 'capability', 'page', 'limit'],
      usage:
        'bladecp partner usage list [--status <status>] [--capability <gpu|ai>] [--page <n>] [--limit <n>]',
      summary: 'partnerUsage.help.list',
      group: 'partner',
      partner: true,
      optionHelp: {
        status: 'partnerUsage.option.status',
        capability: 'partnerUsage.option.capabilityFilter',
        limit: 'partnerUsage.option.limit',
      },
    },
    onAccount('show', 'partnerUsage.help.show'),
    {
      id: 'partner.usage.find',
      path: ['partner', 'usage', 'find'],
      args: ['external-id'],
      options: [],
      usage: 'bladecp partner usage find <external-id>',
      summary: 'partnerUsage.help.find',
      group: 'partner',
      partner: true,
    },
    onAccount(
      'limits',
      'partnerUsage.help.limits',
      ['daily', 'monthly', 'max-machines', 'card', 'all-cards', 'model', 'all-models', 'yes'],
      ' [--daily <amount|none>] [--monthly <amount|none>] [--max-machines <n|none>] [--card <id>]... [--all-cards] [--model <id>]... [--all-models] [--yes]',
      {
        daily: 'partnerUsage.option.daily',
        monthly: 'partnerUsage.option.monthly',
        model: 'partnerUsage.option.model',
        'all-models': 'partnerUsage.option.allModels',
        yes: 'option.yesConfirm',
      },
    ),
    onAccount(
      'suspend',
      'partnerUsage.help.suspend',
      ['capability', 'reason', 'yes'],
      ' [--capability <gpu|ai>] [--reason <reason>] [--yes]',
      { reason: 'partnerUsage.option.reason', yes: 'option.yesConfirm' },
    ),
    onAccount(
      'reactivate',
      'partnerUsage.help.reactivate',
      ['capability', 'yes'],
      ' [--capability <gpu|ai>] [--yes]',
      { yes: 'option.yesConfirm' },
    ),
    onAccount(
      'open',
      'partnerUsage.help.open',
      ['capability', 'no-browser'],
      ' [--capability <gpu|ai>] [--no-browser]',
      { capability: 'partnerUsage.option.destination' },
    ),
    onAccount(
      'spend',
      'partnerUsage.help.spend',
      ['from', 'to', 'by'],
      ' [--from <YYYY-MM-DD>] [--to <YYYY-MM-DD>] [--by <hour|day>]',
    ),
    onAccount('machines', 'partnerUsage.help.machines'),
    onAccount('hibernate-all', 'partnerUsage.help.hibernateAll', ['yes'], ' [--yes]', {
      yes: 'option.yesConfirm',
    }),
    onAccount('keys', 'partnerUsage.help.keys'),
    {
      id: 'partner.usage.settlements',
      path: ['partner', 'usage', 'settlements'],
      args: [],
      options: ['status', 'account', 'limit'],
      usage:
        'bladecp partner usage settlements [--status <pending|applied|partial>] [--account <id>] [--limit <n>]',
      summary: 'partnerUsage.help.settlements',
      group: 'partner',
      partner: true,
      optionHelp: {
        status: 'partnerUsage.option.settlementStatus',
        limit: 'partnerUsage.option.settlementLimit',
      },
    },
    {
      id: 'partner.usage.catalog',
      path: ['partner', 'usage', 'catalog'],
      args: [],
      options: ['currency'],
      usage: 'bladecp partner usage catalog [--currency <code>]',
      summary: 'partnerUsage.help.catalog',
      group: 'partner',
      partner: true,
      optionHelp: { currency: 'partnerUsage.option.currency' },
    },
    {
      id: 'partner.usage.balance',
      path: ['partner', 'usage', 'balance'],
      args: [],
      options: [],
      usage: 'bladecp partner usage balance',
      summary: 'partnerUsage.help.balance',
      group: 'partner',
      partner: true,
    },
    {
      id: 'partner.usage.balance.entries',
      path: ['partner', 'usage', 'balance', 'entries'],
      args: [],
      options: ['filter', 'page', 'limit'],
      usage:
        'bladecp partner usage balance entries [--filter <topups|gpu|models>] [--page <n>] [--limit <n>]',
      summary: 'partnerUsage.help.entries',
      group: 'partner',
      partner: true,
      optionHelp: { limit: 'partnerUsage.option.entriesLimit' },
    },
  ],
  extras: {
    'partner.usage.list': {
      desc: 'partnerUsage.help.listDesc',
      examples: [
        ['bladecp partner usage', 'partnerUsage.ex.list'],
        ['bladecp partner usage list --status suspended --json', 'partnerUsage.ex.listSuspended'],
      ],
      notes: [
        'partnerUsage.help.scopeNote',
        'partnerUsage.help.moneyNote',
        'partnerUsage.help.endNote',
      ],
      seeAlso: ['bladecp partner usage find <external-id>'],
    },
    'partner.usage.show': {
      desc: 'partnerUsage.help.showDesc',
      args: [ACCOUNT_ARG],
      examples: [
        [`bladecp partner usage show ${EXAMPLE}`, 'partnerUsage.ex.show'],
        [`bladecp partner usage show ${EXAMPLE} --json`, 'partnerUsage.ex.showJson'],
      ],
      notes: ['partnerUsage.help.privacyNote'],
      seeAlso: [
        'bladecp partner usage spend <account>',
        'bladecp partner usage machines <account>',
      ],
    },
    'partner.usage.find': {
      desc: 'partnerUsage.help.findDesc',
      args: [['<external-id>', 'partnerUsage.help.externalIdArg']],
      examples: [['bladecp partner usage find 52055', 'partnerUsage.ex.find']],
    },
    'partner.usage.limits': {
      desc: 'partnerUsage.help.limitsDesc',
      args: [ACCOUNT_ARG],
      examples: [
        [
          `bladecp partner usage limits ${EXAMPLE} --daily 50 --monthly 500`,
          'partnerUsage.ex.limits',
        ],
        [
          `bladecp partner usage limits ${EXAMPLE} --model deepseek-v3.2 --max-machines 1 --yes`,
          'partnerUsage.ex.limitsModels',
        ],
      ],
      notes: ['partnerUsage.help.limitsNote', 'partnerUsage.help.moneyNote'],
    },
    'partner.usage.suspend': {
      desc: 'partnerUsage.help.suspendDesc',
      args: [ACCOUNT_ARG],
      examples: [
        [
          `bladecp partner usage suspend ${EXAMPLE} --capability gpu --reason non_payment`,
          'partnerUsage.ex.suspend',
        ],
      ],
      notes: ['partnerUsage.help.reasonNote', 'partnerUsage.help.endNote'],
      seeAlso: ['bladecp partner usage reactivate <account>'],
    },
    'partner.usage.reactivate': {
      desc: 'partnerUsage.help.reactivateDesc',
      args: [ACCOUNT_ARG],
      examples: [[`bladecp partner usage reactivate ${EXAMPLE}`, 'partnerUsage.ex.reactivate']],
    },
    'partner.usage.open': {
      desc: 'partnerUsage.help.openDesc',
      args: [ACCOUNT_ARG],
      examples: [
        [`bladecp partner usage open ${EXAMPLE}`, 'partnerUsage.ex.open'],
        [
          `bladecp partner usage open ${EXAMPLE} --capability ai --no-browser`,
          'partnerUsage.ex.openAi',
        ],
      ],
    },
    'partner.usage.spend': {
      desc: 'partnerUsage.help.spendDesc',
      args: [ACCOUNT_ARG],
      examples: [
        [`bladecp partner usage spend ${EXAMPLE}`, 'partnerUsage.ex.spend'],
        [
          `bladecp partner usage spend ${EXAMPLE} --from 2026-12-09 --by hour`,
          'partnerUsage.ex.spendHour',
        ],
      ],
      notes: ['partnerUsage.help.spendNote'],
    },
    'partner.usage.machines': {
      desc: 'partnerUsage.help.machinesDesc',
      args: [ACCOUNT_ARG],
      examples: [[`bladecp partner usage machines ${EXAMPLE}`, 'partnerUsage.ex.machines']],
      notes: ['partnerUsage.help.privacyNote'],
      seeAlso: ['bladecp partner usage hibernate-all <account>'],
    },
    'partner.usage.hibernate-all': {
      desc: 'partnerUsage.help.hibernateAllDesc',
      args: [ACCOUNT_ARG],
      examples: [
        [`bladecp partner usage hibernate-all ${EXAMPLE} --yes`, 'partnerUsage.ex.hibernateAll'],
      ],
    },
    'partner.usage.keys': {
      desc: 'partnerUsage.help.keysDesc',
      args: [ACCOUNT_ARG],
      examples: [[`bladecp partner usage keys ${EXAMPLE}`, 'partnerUsage.ex.keys']],
      notes: ['partnerUsage.help.privacyNote'],
    },
    'partner.usage.settlements': {
      desc: 'partnerUsage.help.settlementsDesc',
      examples: [
        ['bladecp partner usage settlements', 'partnerUsage.ex.settlements'],
        [
          `bladecp partner usage settlements --status partial --account ${EXAMPLE} --json`,
          'partnerUsage.ex.settlementsPartial',
        ],
      ],
      notes: ['partnerUsage.help.settlementsNote'],
    },
    'partner.usage.catalog': {
      desc: 'partnerUsage.help.catalogDesc',
      examples: [
        ['bladecp partner usage catalog', 'partnerUsage.ex.catalog'],
        ['bladecp partner usage catalog --currency USD --json', 'partnerUsage.ex.catalogJson'],
      ],
      notes: ['partnerUsage.help.moneyNote'],
    },
    'partner.usage.balance': {
      desc: 'partnerUsage.help.balanceDesc',
      examples: [
        ['bladecp partner usage balance', 'partnerUsage.ex.balance'],
        ['bladecp partner usage balance --json', 'partnerUsage.ex.balanceJson'],
      ],
      notes: ['partnerUsage.help.balanceNote'],
      seeAlso: ['bladecp partner usage balance entries'],
    },
    'partner.usage.balance.entries': {
      desc: 'partnerUsage.help.entriesDesc',
      examples: [
        ['bladecp partner usage balance entries', 'partnerUsage.ex.entries'],
        [
          'bladecp partner usage balance entries --filter gpu --page 2',
          'partnerUsage.ex.entriesGpu',
        ],
      ],
    },
  },
  // i18n-exempt: the words of a command group, not text for people.
  defaults: { 'partner usage': 'partner.usage.list' },
};
