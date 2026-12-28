# Changelog

All notable changes to the BladeCP CLI are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.6.0] - 2026-12-28

Clearer answers about domains. The `--json` envelope and the exit codes keep
their meaning, and one refusal changes its error code (the first item below).

### Changed

- With `--json`, a domain that is not available has the code
  `domain_unavailable` instead of `conflict`. This is every refusal of a domain
  in `bladecp partner servers create` and, in `bladecp domains add`, a domain
  that only waits for a deleted server to be erased. The exit code is still
  `6`.
- A domain that only waits for a deleted server to be erased now says from when
  it is free. `bladecp domains add`, `bladecp domains check` and
  `bladecp partner servers create` show the date, and `--json` has it in
  `availableFrom`.
- The nameservers for a migrated domain are now `roy.ns.bladecp.com` and
  `pris.ns.bladecp.com`. `bladecp migrate`, `bladecp migrations status` and
  `bladecp partner migrations show` still gave the previous names.
- `bladecp api list` follows the current API reference. It adds the backup
  routes, which need the opt-in `backups:*` scopes of the key, and no longer
  lists `POST /customer/provisions`, which the API retired. `bladecp partner
  servers create` already used the current route and does not change.

### Fixed

- `bladecp domains add` no longer says that a domain is already on a server
  when the API refused it for another reason.
- A message about a domain never says that it belongs to another account. It
  only says that the domain is not available right now.
- `bladecp partner servers unsuspend` no longer calls the server an account
  when the suspension was made by BladeCP.

## [0.5.0] - 2026-12-10

### Added

- `bladecp gpu`: GPU machines on demand, paid from the balance.
  `gpu catalog` lists the cards with the price per hour on and hibernated,
  what starting a machine reserves and the stock. `gpu list` and
  `gpu show <machine>` show the machines, the SSH command (and the Jupyter
  tunnel), the session, the spend of 7 days and of the month, and the latest
  sessions. `gpu create` shows the price and the reservation and asks before
  spending; `gpu hibernate`, `restore`, `reboot` and `delete` change a
  machine (reboot and delete ask first). `gpu ssh-keys list|add|remove`
  manages the SSH keys; a private key is refused and never sent.
- `bladecp ai`: the AI models API. `ai models` lists the models with the
  price per million tokens and the address apps call. `ai keys list|create|
  update|revoke` manages the model keys; the text of a new key shows once,
  is never written to a file or a log, and after a network failure the CLI
  checks the list before sending again. `ai usage [--days]` and `ai limits`
  show the usage and the limits; `ai limits set` sets the daily and monthly
  budget.
- `bladecp balance` shows the balance, what is reserved, the spend of today,
  7 days and the month, how long it lasts and the automatic top-up (read
  only). `bladecp balance entries [--filter] [--page] [--limit]` lists the
  statement. Topping up is done in the BladeCP Hub: the commands show the
  address.
- Amounts are shown in the currency of the balance; `--json` keeps the API
  values in micros (1 cent = 10,000 micros).
- New error codes: `insufficient_balance` and `wallet_required` (exit 6,
  with how much is missing and the top-up page), `spend_actions_disabled`
  (exit 4, says where to turn actions that spend money on in the Hub),
  `usage_access_blocked`, `oauth_not_allowed`, the GPU and model refusals
  (`out_of_stock`, `invalid_state`, `model_key_name_in_use` and others) and
  `model_key_lost` / `model_key_unconfirmed` (exit 8).
- `bladecp partner usage`: GPU and AI models sold by a partner to its
  customers (keys with the `usage:*` scopes). `partner usage list`, `show
  <account>` and `find <external-id>` read the usage accounts (products,
  service IDs, the credit the WHMCS module reported and what the customer can
  still spend, the limits in force, the spend of today and the month).
  `limits` changes the partner limits (spend per day and month, machines at
  once, allowed cards and models; `none` and `--all-*` clear them) with the
  version it read. `suspend` (with `--capability` and `--reason`) and
  `reactivate` ask first on a terminal. `open` creates the one-time link to
  the customer's Panel and opens the browser. `spend` shows the sale by day or
  hour with the wholesale and what was debited; `machines` and `keys` list the
  GPU machines and model keys without any address, SSH command or part of a
  key; `hibernate-all` hibernates every machine of an account. `settlements`
  lists the closed hours to debit from the credit of the customers (read only),
  `catalog` the cards and models with wholesale, direct and sale prices and the
  margin, and `balance` / `balance entries` the partner balance and its
  statement. There is no command to end a usage account: it ends when the
  WHMCS service is terminated.
- New error codes for partner usage accounts: `usage_not_enrolled` and
  `usage_enrollment_inactive` (exit 4), `stale_resource_version`,
  `usage_account_terminated`, `suspended_by_bladecp`,
  `usage_account_not_eligible`, `unknown_flavor` and `currency_not_allowed`
  (exit 6). `fx_rate_missing` also comes as a 503 (exit 8).

### Changed

- `bladecp gpu create` and `bladecp gpu delete` need `--yes` without a
  terminal, because they spend money or erase a disk.
- An `insufficient_scope` refusal names the permission the key lacks; for
  `gpu:write` and `ai:write` it says how to get a key that has it.
- Text shaped like a key of the AI models API (`bcp_ai_...`) is redacted
  from every output, error and `--debug` line, like API keys. The only
  exception is the text of a new model key, shown once by
  `bladecp ai keys create` (and in its `--json`).
- `bladecp whoami` names the new permissions (`gpu:read`, `gpu:write`,
  `ai:read`, `ai:write`, `wallet:read`, and for partners `usage:read`,
  `usage:write`, `usage:lifecycle`, `usage:sso`).
- A partner command run with a customer key also stops with `partner_only`
  when the API answers 404 `not_a_partner` (the usage routes).

## [0.4.3] - 2026-10-20

### Changed

- `bladecp partner servers create --help` says that a Stack Container always
  gets a web server: NGINX by default, or another one such as
  `--component apache`. The BladeCP API adds NGINX to a stack sent without
  one, so `--component php` alone no longer leaves the server without it.
- `--plan` or `--location` with a UUID says to use the number in the ID
  column of `bladecp partner plans` or `bladecp partner locations`.

## [0.4.2] - 2026-10-20

### Fixed

- `bladecp analyze` no longer counts the folders of the cPanel user's own
  mailbox (`mail/.Sent`, `mail/cur`) as an email domain.

## [0.4.1] - 2026-10-19

### Changed

- On an interactive terminal, a new version now installs itself before your
  next command, which then runs on it. It never happens in CI, in scripts or
  with `--json`, nor with a non-global install. After a failed update, that
  version waits a day before another try. `bladecp config set auto-update off`
  turns it off and leaves the notice instead.

### Fixed

- The changes listed by `bladecp update` keep the list that follows a label
  ("Sites: ...") instead of showing the label alone.

## [0.4.0] - 2026-10-19

The CLI now reaches the whole Customer API. The `--json` envelope, the exit
codes and the error codes of 0.3 keep their meaning; this release only adds
to them.

### Added

- Sites: `bladecp domains list|add|remove|check`, `bladecp apps
  list|show|install`, `bladecp wordpress status|dashboard|task` and
  `bladecp wordpress update core|plugin|theme` (with `--wait`), and
  `bladecp components list`. The key from `bladecp login` changes domains,
  apps and WordPress on your own servers; a partner adds `--external-id` to
  the WordPress commands to name the service of its billing system.
- Partner tools, for keys with the `partner:read` scope: `bladecp partner
  plans|locations|options|branding`, `bladecp partner servers
  list|create|plan|options|suspend|unsuspend|cancel|delete|open`,
  `bladecp partner vibe find|show|create|plan|suspend|reactivate|resume|
  terminate|open`, `bladecp partner marketplace summary|orders|commissions|
  statements|statement|invoices`, `bladecp partner webhooks
  list|show|create|update|pause|resume|delete|rotate-secret|deliveries|replay`
  and `bladecp partner migrations list|show|review|approve|cancel|retry|
  billing-queue|billing-link|claim-url`. A partner command run with a
  customer key stops with the new error code `partner_only` (exit code 4).
- `bladecp api <path>` sends one request to any Customer API route with the key
  in use and prints the answer; `bladecp api list` shows every route and the
  command that covers it.
- On a terminal, `bladecp` alone also shows the partner tools when the key is a
  partner key.
- New options: `--status`, `--limit`, `--page`, `--external-id`, `--name`,
  `--email`, `--url`, `--event`, `--option`, `--wait`, `-X/--method`,
  `--data`, `--input`, `--app-version`, `--component`, `--contract`, `--now`,
  `--reason-category`, `--email-verification`, `--endpoint`,
  `--installation`, `--client` and `--company`, each on the commands that use
  it.

### Changed

- `bladecp --help` lists the new groups (Sites, Partners, Automation) in one
  line each; `bladecp <group> --help` lists their commands. Commands can have
  three words, such as `bladecp partner servers create`.
- On a narrow terminal, a question breaks its title into lines instead of
  cutting it, so the answer stays visible.
- A suspended status reads in amber: it can be undone.

## [0.3.2] - 2026-10-18

### Changed

- `bladecp analyze` treats every site as one that moves to BladeCP, WordPress or not. A backup whose main site has no WordPress is analyzed like any other: its sites, files, databases, mailboxes, DNS zone and cron jobs are listed as coming to BladeCP, instead of being refused.

## [0.3.1] - 2026-10-18

### Fixed

- `bladecp analyze` and the analyzer library read a backup compressed as
  several gzip blocks (members) the same way everywhere. In some browsers and
  Node versions the web entry stopped at the end of the first block and
  reported a cut file. Both entries now share one gzip reader, with no
  `DecompressionStream` and no zlib stream: it reads every block in turn and,
  like the migration, looks at what follows the last block only when the
  backup needs more data, so bytes added after the end of a complete backup no
  longer refuse it, while a damaged block in the middle still does.

## [0.3.0] - 2026-10-17

Know what a cPanel backup holds before you migrate it. The `--json` output,
the exit codes and the error codes of 0.2.0 keep their meaning; this release
only adds to them.

### Added

- `bladecp analyze <backup.tar.gz>` reads a full cPanel backup on your computer
  and shows what it holds (sites, WordPress, databases with engine and version,
  email, DNS, cron, PHP versions, files and size), what comes to BladeCP, what
  stays behind, the notes that matter and the smallest plan it needs (disk and
  databases). It ends with the `bladecp migrate` command ready to run. It needs
  no sign-in and no network: nothing from the backup leaves the computer.
- The analysis reads the backup the same way the migration does, once and as a
  stream (gzip, plain tar, GNU and PAX long names, sparse files), so it never
  loads the file into memory, even at 50 GB. Large files show a progress bar.
  When the migration would refuse the backup (a damaged or cut file, a site
  that is not WordPress, an active WordPress Multisite, a domain or a value of
  `wp-config.php` it does not accept, a backup with no database dump), it says
  why and what to do, and exits with `6`.
- `--prices` (with `--currency`) adds the cheapest plan of your account that
  fits the backup, with the price of now and the `--plan` and `--location` to
  migrate to it. Without a sign-in it explains how to sign in; if the plans do
  not load, the analysis still stands. The only request is the list of plans,
  with the currency.
- `bladecp analyze --json` prints the report in the `bladecp.analyze.v1`
  schema, with `ok: true` even when the backup does not migrate, so scripts
  and agents decide on `verdict`, `blockers` and `warnings`. Passwords, hashes,
  keys, email addresses and the text of `wp-config.php` never appear in the
  report or on the screen.
- The analyzer is also a library in the same package, with no dependencies:
  `@bladecp/cli/analyzer` (the core, for Node and browsers),
  `@bladecp/cli/analyzer/node` (a file path) and `@bladecp/cli/analyzer/web`
  (a `File` or `Blob`, with `DecompressionStream`).
- `reference.json` describes the `analyze` contract: the verdicts with their
  exit codes and every blocker and warning code with its message in the three
  languages.

## [0.2.0] - 2026-10-17

A new look for every screen and a CLI that keeps itself current. The `--json`
output, the exit codes of 0.1.0 and the error codes keep their meaning; this
release only adds to them.

### Added

- A new design for every screen on a terminal, with the identity of the
  BladeCP Hub: a horizon line, a rail of steps, quiet colors, and tables, help
  and progress that fit 40, 80 or 120 columns. Without a terminal the output
  stays the plain text of 0.1.0.
- `bladecp login` shows the BladeCP B in 3D, rendered on the fly: it spins for
  about 1.5 seconds and lands facing you, centered in its area and sized so
  the waiting screen fits the window. While the login waits for the browser,
  single points of light twinkle around it and stop when the login ends. Over
  SSH or with `BLADECP_MOTION=reduced` it shows the last frame still; without
  color it is drawn in ASCII; in CI, with `--json` or in a pipe it does not
  appear. While waiting for the browser, Enter opens it again, `c` copies the
  address and Esc cancels.
- `bladecp` alone on a terminal is a welcome screen: the account, what needs you
  right now and the shortcuts.
- `bladecp migrate` is a guided wizard on a terminal: the destination with the
  arrow keys, a confirmation with the plan, the place and the monthly price, the
  upload with a progress bar, every phase with its time, the preview, and
  approval right there with the key `a` (never with `--yes`).
- A phase that takes longer than usual says so, explains that the migration
  keeps going if you leave and, when it is very long, points to support. With
  `--json`, `migrations status` and `--watch` add a `slowPhase` field.
- `bladecp update` checks npm, shows what changed and updates with the package
  manager that installed the CLI (npm, pnpm, yarn, bun or Volta), with `--check`
  and `--yes`. Permission errors are explained without suggesting sudo.
- Once a day, in the background, the CLI asks the npm registry for the latest
  version and shows one quiet line at the end of interactive commands. Never in
  `--json`, pipes, CI or without color; turn it off with
  `BLADECP_NO_UPDATE_CHECK=1`, `NO_UPDATE_NOTIFIER` or
  `bladecp config set update-check off`. Nothing else is sent.
- `bladecp config list`, `get` and `set` for preferences: `auto-update` (off by
  default; when on, the CLI updates itself before a command on an interactive
  terminal), `update-check` and `lang`.
- When the API answers `426`, or sends `BladeCP-Min-CLI-Version` above the
  version in use, the CLI stops with `update_required` and the new exit code
  `11`.
- Short IDs: any command that takes a server or migration ID accepts its first
  characters (at least 4) when only one of yours starts with them.
- `bladecp servers --all`; deleted servers are hidden by default (`--json`
  still lists every server).
- `approve` and `cancel` ask for confirmation on a terminal; `--yes` skips it.
- `--debug` (or `--verbose`) describes each request on stderr, never the key.
- `--help --json` returns the help as one JSON document; `bladecp migrations
  --help` shows the whole group.
- Retries of a request show one quiet line, such as "Trying again in 4 s (2/5)".
- New error codes: `invalid_response`, `filesystem_error`, `ambiguous_id`,
  `migration_in_progress`, `confirmation_required`, `update_failed`,
  `update_required`, and `migration_failed` and `migration_cancelled` are now in
  `reference.json`.

### Fixed

- `servers` shows the domain when the API sends `primaryDomain`.
- An answer outside the contract (missing fields, an empty `data`, an HTML page
  with status 200) is reported as `invalid_response`, never as a JavaScript
  error or "HTTP 200".
- `migrations status --watch --json` keeps one JSON document per line, errors
  included.
- Running `migrate` again with another `--plan` or `--location` no longer
  continues the earlier migration silently: it asks on a terminal and refuses
  elsewhere, showing the destination in progress.
- A failed migration always shows a reason, and says why a new attempt is not
  available.
- Clear messages for `--json=true`, `--plan -1` and an empty `--api-url`; a
  callback with the wrong `state` no longer cancels the sign-in; `--no-wait
  --json` includes `domainPointing`; a phase conflict names the phase in words.
- Components of a failed or cancelled migration are "not run" instead of
  "waiting", and components the backup does not have are "none in the backup".
- "Backup received" is shown once, the plural of one part is right, and the
  Portuguese texts read better.
- `BLADECP_CONFIG_DIR` expands `~`; `NO_COLOR` follows no-color.org (an empty
  value keeps colors) and `FORCE_COLOR` forces colors in pipes; `CI` never asks.
- File system errors (permissions, a full disk) are explained in words.
- Saving a sign-in over another account or API address says so.

## [0.1.0] - 2026-10-17

First public release.

### Added

- `bladecp login` with the browser (one-time code, PKCE S256, local callback on `127.0.0.1`), with
  `--no-browser`, with `--token <key>` (or `--token -` from stdin) and with `BLADECP_API_KEY`.
- `bladecp logout` and `bladecp whoami`.
- `bladecp servers list` and `bladecp servers show <uuid>` with resource usage.
- `bladecp destinations list` with disk size and monthly prices, and `--currency <code>` to narrow them.
- `bladecp migrate <backup.tar.gz>`: local checks, destination choice, parallel part upload with retries,
  resume by running the same command again, domain confirmation and preview link.
- `bladecp migrations list`, `status [--watch]`, `review`, `approve`, `cancel` and `retry`.
- Without a terminal, `bladecp migrate` never chooses the destination: it needs `--plan` and `--location`, or
  `--yes` when the account has exactly one destination.
- Key problems (expired key, missing permission, too many active keys) point to the API keys page in the Hub.
- Once the domain of a migration is confirmed, `bladecp migrate` and `bladecp migrations status --watch` keep
  waiting for BladeCP to continue instead of asking for the domain again (exit code 10 only while it is still
  unanswered). A domain given with `--domain` at creation is never sent again.
- Text from the API, the network or file names is shown with control characters (C0, DEL, C1, escape
  sequences and bidirectional overrides) escaped visibly, so it cannot inject terminal sequences.
- `--json` output with a stable envelope, documented exit codes, and messages in English, Brazilian
  Portuguese and Spanish.
- A migration is complete once its preview is approved: `bladecp migrations status --watch` and
  `bladecp migrate` end with exit code 0 at `cutover_pending` and `cutover_stalled` (never 9). Pointing the
  domain is optional; the CLI shows the BladeCP nameservers and, when the API returns it, the address for an A
  record, and the `--json` output of `migrate` and `migrations status` adds `data.domainPointing`.

[Unreleased]: https://github.com/bladecp/bladecp-cli/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/bladecp/bladecp-cli/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/bladecp/bladecp-cli/releases/tag/v0.1.0
