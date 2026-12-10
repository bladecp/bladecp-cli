import type { GroupSpec, OptionDef } from '../../args.js';

/** Options only this group uses (reuse the shared ones when the meaning is the same). */
export const options = {
  filter: { type: 'string', syntax: '--filter <topups|gpu|models>', key: 'balance.option.filter' },
} as const satisfies Record<string, OptionDef>;

export const group: GroupSpec = {
  commands: [
    {
      id: 'balance',
      path: ['balance'],
      args: [],
      options: [],
      usage: 'bladecp balance',
      summary: 'balance.help.show',
      group: 'usage',
    },
    {
      id: 'balance.entries',
      path: ['balance', 'entries'],
      args: [],
      options: ['filter', 'page', 'limit'],
      usage: 'bladecp balance entries [--filter <topups|gpu|models>] [--page <n>] [--limit <n>]',
      summary: 'balance.help.entries',
      group: 'usage',
      optionHelp: { limit: 'balance.option.limit' },
    },
  ],
  extras: {
    balance: {
      desc: 'balance.help.showDesc',
      examples: [
        ['bladecp balance', 'balance.ex.show'],
        ['bladecp balance --json', 'balance.ex.showJson'],
      ],
      notes: ['balance.help.topUpNote'],
      seeAlso: ['bladecp balance entries'],
    },
    'balance.entries': {
      desc: 'balance.help.entriesDesc',
      examples: [
        ['bladecp balance entries', 'balance.ex.entries'],
        ['bladecp balance entries --filter gpu --page 2', 'balance.ex.entriesGpu'],
      ],
      seeAlso: ['bladecp balance'],
    },
  },
};
