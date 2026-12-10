import type { GroupSpec, OptionDef } from '../../args.js';

/** Options only this group uses (reuse the shared ones when the meaning is the same). */
export const options = {
  flavor: { type: 'string', syntax: '--flavor <id>', key: 'gpu.option.flavor' },
  recipe: { type: 'string', syntax: '--recipe <none|jupyter>', key: 'gpu.option.recipe' },
  'ssh-key': {
    type: 'string',
    multiple: true,
    syntax: '--ssh-key <id|name>',
    key: 'gpu.option.sshKey',
  },
} as const satisfies Record<string, OptionDef>;

const MACHINE_ARG: [string, 'gpu.help.machineArg'] = ['<machine>', 'gpu.help.machineArg'];

export const group: GroupSpec = {
  topics: [
    { path: ['gpu'], summary: 'gpu.help.topic', group: 'usage' },
    { path: ['gpu', 'ssh-keys'], summary: 'gpu.help.sshTopic', group: 'usage' },
  ],
  commands: [
    {
      id: 'gpu.catalog',
      path: ['gpu', 'catalog'],
      args: [],
      options: ['currency'],
      usage: 'bladecp gpu catalog [--currency <code>]',
      summary: 'gpu.help.catalog',
      group: 'usage',
      optionHelp: { currency: 'gpu.option.currency' },
    },
    {
      id: 'gpu.list',
      path: ['gpu', 'list'],
      args: [],
      options: ['all'],
      usage: 'bladecp gpu list [--all]',
      summary: 'gpu.help.list',
      group: 'usage',
      optionHelp: { all: 'gpu.option.all' },
    },
    {
      id: 'gpu.show',
      path: ['gpu', 'show'],
      args: ['machine'],
      options: [],
      usage: 'bladecp gpu show <machine>',
      summary: 'gpu.help.show',
      group: 'usage',
    },
    {
      id: 'gpu.create',
      path: ['gpu', 'create'],
      args: [],
      options: ['flavor', 'name', 'recipe', 'ssh-key', 'yes'],
      usage:
        'bladecp gpu create [--flavor <id>] [--name <name>] [--recipe <none|jupyter>] [--ssh-key <id|name>] [--yes]',
      summary: 'gpu.help.create',
      group: 'usage',
      optionHelp: { name: 'gpu.option.name', yes: 'gpu.option.yesCreate' },
    },
    {
      id: 'gpu.hibernate',
      path: ['gpu', 'hibernate'],
      args: ['machine'],
      options: [],
      usage: 'bladecp gpu hibernate <machine>',
      summary: 'gpu.help.hibernate',
      group: 'usage',
    },
    {
      id: 'gpu.restore',
      path: ['gpu', 'restore'],
      args: ['machine'],
      options: [],
      usage: 'bladecp gpu restore <machine>',
      summary: 'gpu.help.restore',
      group: 'usage',
    },
    {
      id: 'gpu.reboot',
      path: ['gpu', 'reboot'],
      args: ['machine'],
      options: ['yes'],
      usage: 'bladecp gpu reboot <machine> [--yes]',
      summary: 'gpu.help.reboot',
      group: 'usage',
    },
    {
      id: 'gpu.delete',
      path: ['gpu', 'delete'],
      args: ['machine'],
      options: ['yes'],
      usage: 'bladecp gpu delete <machine> [--yes]',
      summary: 'gpu.help.delete',
      group: 'usage',
      optionHelp: { yes: 'gpu.option.yesDelete' },
    },
    {
      id: 'gpu.ssh-keys.list',
      path: ['gpu', 'ssh-keys', 'list'],
      args: [],
      options: [],
      usage: 'bladecp gpu ssh-keys list',
      summary: 'gpu.help.sshList',
      group: 'usage',
    },
    {
      id: 'gpu.ssh-keys.add',
      path: ['gpu', 'ssh-keys', 'add'],
      args: ['file'],
      options: ['name'],
      usage: 'bladecp gpu ssh-keys add <file> [--name <name>]',
      summary: 'gpu.help.sshAdd',
      group: 'usage',
      optionHelp: { name: 'gpu.option.sshName' },
    },
    {
      id: 'gpu.ssh-keys.remove',
      path: ['gpu', 'ssh-keys', 'remove'],
      args: ['key'],
      options: ['yes'],
      usage: 'bladecp gpu ssh-keys remove <key> [--yes]',
      summary: 'gpu.help.sshRemove',
      group: 'usage',
    },
  ],
  extras: {
    'gpu.catalog': {
      desc: 'gpu.help.catalogDesc',
      examples: [
        ['bladecp gpu catalog', 'gpu.ex.catalog'],
        ['bladecp gpu catalog --currency BRL --json', 'gpu.ex.catalogJson'],
      ],
      notes: ['gpu.help.moneyNote'],
      seeAlso: ['bladecp gpu create', 'bladecp balance'],
    },
    'gpu.list': {
      desc: 'gpu.help.listDesc',
      examples: [
        ['bladecp gpu', 'gpu.ex.list'],
        ['bladecp gpu list --all --json', 'gpu.ex.listAll'],
      ],
      seeAlso: ['bladecp gpu show <machine>'],
    },
    'gpu.show': {
      desc: 'gpu.help.showDesc',
      args: [MACHINE_ARG],
      examples: [
        ['bladecp gpu show gpu-01', 'gpu.ex.show'],
        ['bladecp gpu show 0193a0c2 --json', 'gpu.ex.showJson'],
      ],
      seeAlso: ['bladecp gpu hibernate <machine>', 'bladecp gpu restore <machine>'],
    },
    'gpu.create': {
      desc: 'gpu.help.createDesc',
      flow: ['gpu.help.createFlow1', 'gpu.help.createFlow2', 'gpu.help.createFlow3'],
      examples: [
        ['bladecp gpu create', 'gpu.ex.create'],
        [
          'bladecp gpu create --flavor 0193a0c2 --name train-01 --recipe jupyter --ssh-key notebook --yes',
          'gpu.ex.createFull',
        ],
      ],
      notes: ['gpu.help.spendNote', 'gpu.help.moneyNote'],
      seeAlso: ['bladecp gpu catalog', 'bladecp gpu ssh-keys add <file>', 'bladecp balance'],
    },
    'gpu.hibernate': {
      desc: 'gpu.help.hibernateDesc',
      args: [MACHINE_ARG],
      examples: [['bladecp gpu hibernate gpu-01', 'gpu.ex.hibernate']],
      notes: ['gpu.help.spendNote'],
      seeAlso: ['bladecp gpu restore <machine>'],
    },
    'gpu.restore': {
      desc: 'gpu.help.restoreDesc',
      args: [MACHINE_ARG],
      examples: [['bladecp gpu restore gpu-01', 'gpu.ex.restore']],
      notes: ['gpu.help.spendNote'],
      seeAlso: ['bladecp gpu show <machine>'],
    },
    'gpu.reboot': {
      desc: 'gpu.help.rebootDesc',
      args: [MACHINE_ARG],
      examples: [['bladecp gpu reboot gpu-01 --yes', 'gpu.ex.reboot']],
      notes: ['gpu.help.spendNote'],
    },
    'gpu.delete': {
      desc: 'gpu.help.deleteDesc',
      args: [MACHINE_ARG],
      examples: [['bladecp gpu delete gpu-01 --yes', 'gpu.ex.delete']],
      notes: ['gpu.help.spendNote'],
      seeAlso: ['bladecp gpu hibernate <machine>'],
    },
    'gpu.ssh-keys.list': {
      desc: 'gpu.help.sshListDesc',
      examples: [['bladecp gpu ssh-keys', 'gpu.ex.sshList']],
      seeAlso: ['bladecp gpu ssh-keys add <file>'],
    },
    'gpu.ssh-keys.add': {
      desc: 'gpu.help.sshAddDesc',
      args: [['<file>', 'gpu.help.fileArg']],
      examples: [
        ['bladecp gpu ssh-keys add ~/.ssh/id_ed25519.pub --name notebook', 'gpu.ex.sshAdd'],
      ],
      notes: ['gpu.help.spendNote'],
      seeAlso: ['bladecp gpu create'],
    },
    'gpu.ssh-keys.remove': {
      desc: 'gpu.help.sshRemoveDesc',
      args: [['<key>', 'gpu.help.keyArg']],
      examples: [['bladecp gpu ssh-keys remove notebook --yes', 'gpu.ex.sshRemove']],
      notes: ['gpu.help.spendNote'],
    },
  },
  // i18n-exempt: the words of a command group, not text for people.
  defaults: { gpu: 'gpu.list', 'gpu ssh-keys': 'gpu.ssh-keys.list' },
};
