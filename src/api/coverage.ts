// How the CLI reaches each Customer API operation: a command of its own, or
// the generic `bladecp api`. Every operation of src/api/operations.ts must be
// here (`pnpm typecheck` fails otherwise), so a new route of the API is never
// forgotten; test/openapi.test.ts checks that each command exists and calls
// its operation.

import type { OperationId } from './operations.js';
import type { Coverage } from './types.js';

const MACHINE = { api: 'machine' } as const;

export const COVERAGE: Record<OperationId, Coverage> = {
  // Account
  getMe: { command: 'whoami' },
  postConnectToken: { command: 'login' },
  getHealth: { api: 'probe' },

  // Servers
  getProvisions: { command: 'servers.list' },
  getProvisionsByUuid: { command: 'servers.show' },
  getProvisionsByUuidUsage: { command: 'servers.show' },

  // Self-service migrations
  'getMeMigration-destinations': { command: 'destinations.list' },
  postMeMigrations: { command: 'migrate' },
  'postMeMigrationsByUuidUpload-url': { command: 'migrate' },
  'postMeMigrationsByUuidComplete-upload': { command: 'migrate' },
  'postMeMigrationsByUuidConfirm-upload': { command: 'migrate' },
  getMeMigrations: { command: 'migrations.list' },
  getMeMigrationsByUuid: { command: 'migrations.status' },
  'postMeMigrationsByUuidDiscovery-review': { command: 'migrations.review' },
  postMeMigrationsByUuidApprove: { command: 'migrations.approve' },
  postMeMigrationsByUuidCancel: { command: 'migrations.cancel' },
  postMeMigrationsByUuidRetry: { command: 'migrations.retry' },

  // Domains
  getProvisionsByUuidDomains: { command: 'domains.list' },
  postProvisionsByUuidDomains: { command: 'domains.add' },
  deleteProvisionsByUuidDomainsByHost: { command: 'domains.remove' },
  getProvisionsDomainsAvailability: { command: 'domains.check' },

  // Apps
  getAppsCatalog: { command: 'apps.list' },
  getAppsBySlug: { command: 'apps.show' },
  postProvisionsByUuidAppsInstall: { command: 'apps.install' },

  // WordPress Toolkit
  getProvisionsByUuidWordpress: { command: 'wordpress.status' },
  postProvisionsByUuidWordpressDashboard: { command: 'wordpress.dashboard' },
  postProvisionsByUuidWordpressCoreUpdate: { command: 'wordpress.update.core' },
  postProvisionsByUuidWordpressPluginsBySlugUpdate: { command: 'wordpress.update.plugin' },
  postProvisionsByUuidWordpressThemesBySlugUpdate: { command: 'wordpress.update.theme' },
  getProvisionsByUuidWordpressCommandsById: { command: 'wordpress.task' },

  // Backups (opt-in key scopes; no command yet, `bladecp api` reaches them)
  getProvisionsByUuidBackups: { api: 'advanced' },
  getProvisionsByUuidBackupsByRunIdComplete: { api: 'advanced' },
  'getProvisionsByUuidBackupsByRunIdDatabase-users': { api: 'advanced' },
  'getProvisionsByUuidBackupsByRunIdDatabase-usersByAccountIdCurrent': { api: 'advanced' },
  getProvisionsByUuidBackupsByRunIdDatabases: { api: 'advanced' },
  getProvisionsByUuidBackupsByRunIdFiles: { api: 'advanced' },
  getProvisionsByUuidBackupsByRunIdMailboxes: { api: 'advanced' },
  'getProvisionsByUuidBackupsDatabase-users': { api: 'advanced' },
  getProvisionsByUuidBackupsDatabases: { api: 'advanced' },
  getProvisionsByUuidBackupsDatabasesCurrent: { api: 'advanced' },
  getProvisionsByUuidBackupsDownloads: { api: 'advanced' },
  getProvisionsByUuidBackupsMailboxes: { api: 'advanced' },
  getProvisionsByUuidBackupsOperations: { api: 'advanced' },
  getProvisionsByUuidBackupsOperationsByOperationId: { api: 'advanced' },
  postProvisionsByUuidBackups: { api: 'advanced' },
  postProvisionsByUuidBackupsCompleteRestores: { api: 'advanced' },
  postProvisionsByUuidBackupsDownloads: { api: 'advanced' },
  postProvisionsByUuidBackupsDownloadsByOperationIdLink: { api: 'advanced' },
  postProvisionsByUuidBackupsMailboxesRestores: { api: 'advanced' },
  postProvisionsByUuidBackupsOperationsByOperationIdUndo: { api: 'advanced' },
  postProvisionsByUuidBackupsRestores: { api: 'advanced' },
  postProvisionsByUuidBackupsRestoresPreview: { api: 'advanced' },

  // Components
  getComponentsCatalog: { command: 'components.list' },

  // Partner catalog
  getPartnerPlans: { command: 'partner.plans' },
  getPartnerLocations: { command: 'partner.locations' },
  'getPartnerOption-groups': { command: 'partner.options' },
  'getPartnerPlansByPlanUuidOption-groups': { command: 'partner.options' },
  getBrandingAssets: { command: 'partner.branding' },

  // Partner: customers' servers
  postProvisionsSimple: { command: 'partner.servers.create' },
  patchProvisionsByUuid: { command: 'partner.servers.plan' },
  patchProvisionsByUuidOptions: { command: 'partner.servers.options' },
  deleteProvisionsByUuid: { command: 'partner.servers.delete' },
  postProvisionsByUuidCancel: { command: 'partner.servers.cancel' },
  postProvisionsByUuidSuspend: { command: 'partner.servers.suspend' },
  postProvisionsByUuidUnsuspend: { command: 'partner.servers.unsuspend' },
  'postProvisionsByUuidSso-link': { command: 'partner.servers.open' },
  // Signed by the WHMCS installation: only the module opens the Panel this way.
  'postProvisionsByUuidPanel-access': MACHINE,

  // Partner: Vibe accounts
  'getVibeAccountsBy-external-serviceByExternalServiceId': { command: 'partner.vibe.find' },
  postVibeAccounts: { command: 'partner.vibe.create' },
  getVibeAccountsByAccountId: { command: 'partner.vibe.show' },
  patchVibeAccountsByAccountId: { command: 'partner.vibe.plan' },
  deleteVibeAccountsByAccountId: { command: 'partner.vibe.terminate' },
  postVibeAccountsByAccountIdSuspend: { command: 'partner.vibe.suspend' },
  postVibeAccountsByAccountIdReactivate: { command: 'partner.vibe.reactivate' },
  'postVibeAccountsByAccountIdReactivate-serving': { command: 'partner.vibe.resume' },
  postVibeAccountsByAccountIdSso: { command: 'partner.vibe.open' },

  // Partner: Vibe flows between the WHMCS module and BladeCP
  'getVibeCommercial-readiness': MACHINE,
  'postVibeIdentity-link-intents': MACHINE,
  'postVibeIdentity-link-intentsByIntentIdExchange': MACHINE,
  'postVibeCommercial-catalogsSync': MACHINE,
  'postVibeCommercial-action-ticketsRedeem': MACHINE,
  'postVibeContext-recoveryRedeem': MACHINE,
  'postVibeContext-recoveryConfirm': MACHINE,
  postVibeSupportWhmcsStart: MACHINE,
  postVibeSupportWhmcsAuthorize: MACHINE,
  postVibeSupportIntents: MACHINE,
  getVibeFederationInstallationsByInstallationIdCapabilities: MACHINE,
  postVibeFederationStart: MACHINE,
  postVibeFederationIntents: MACHINE,
  postVibeFederationIntentsByIntentIdAuthenticate: MACHINE,
  postVibeFederationSso: MACHINE,
  postVibeFederationLogout: MACHINE,

  // Partner: marketplace
  getMarketplaceSummary: { command: 'partner.marketplace.summary' },
  getMarketplaceOrders: { command: 'partner.marketplace.orders' },
  'getMarketplaceCommission-lines': { command: 'partner.marketplace.commissions' },
  getMarketplaceStatements: { command: 'partner.marketplace.statements' },
  getMarketplaceStatementsById: { command: 'partner.marketplace.statement' },
  'getMarketplaceSubstrate-invoices': { command: 'partner.marketplace.invoices' },

  // Partner: webhooks
  'getWebhook-endpoints': { command: 'partner.webhooks.list' },
  'getWebhook-endpointsById': { command: 'partner.webhooks.show' },
  'postWebhook-endpoints': { command: 'partner.webhooks.create' },
  'patchWebhook-endpointsById': { command: 'partner.webhooks.update' },
  'deleteWebhook-endpointsById': { command: 'partner.webhooks.delete' },
  'postWebhook-endpointsByIdRotate-secret': { command: 'partner.webhooks.rotate-secret' },
  'getWebhook-deliveries': { command: 'partner.webhooks.deliveries' },
  'postWebhook-deliveriesByIdReplay': { command: 'partner.webhooks.replay' },

  // Partner: Fast Deploy migrations
  getMigrations: { command: 'partner.migrations.list' },
  getMigrationsByRequestUuid: { command: 'partner.migrations.show' },
  postMigrationsByRequestUuidApprove: { command: 'partner.migrations.approve' },
  postMigrationsByRequestUuidCancel: { command: 'partner.migrations.cancel' },
  postMigrationsByRequestUuidRetry: { command: 'partner.migrations.retry' },
  'postMigrationsByRequestUuidDiscovery-review': { command: 'partner.migrations.review' },
  'getMigrationsBilling-queue': { command: 'partner.migrations.billing-queue' },
  'postMigrationsByRequestUuidBilling-link': { command: 'partner.migrations.billing-link' },
  'postMigrationsByRequestUuidClaim-url': { command: 'partner.migrations.claim-url' },
  postMigrations: MACHINE,
  'postMigrationsByRequestUuidUpload-url': MACHINE,
  'postMigrationsByRequestUuidComplete-upload': MACHINE,
  'postMigrationsByRequestUuidConfirm-upload': MACHINE,
  postMigrationsByRequestUuidService: MACHINE,
  'postMigrationsByRequestUuidBilling-linkClaim-required': MACHINE,
  postMigrationsClaimsVerify: MACHINE,
  postMigrationsByRequestUuidCommercial: MACHINE,

  // GPU machines (the card metrics, the history and the wait for a card that
  // comes back are details the Hub shows; `bladecp api` reaches them)
  getMeGpuCatalog: { command: 'gpu.catalog' },
  getMeGpuInstances: { command: 'gpu.list' },
  getMeGpuInstancesByUuid: { command: 'gpu.show' },
  getMeGpuInstancesByUuidSessions: { command: 'gpu.show' },
  getMeGpuInstancesByUuidSpend: { command: 'gpu.show' },
  getMeGpuInstancesByUuidUsage: { api: 'advanced' },
  getMeGpuInstancesByUuidHistory: { api: 'advanced' },
  postMeGpuInstances: { command: 'gpu.create' },
  postMeGpuInstancesByUuidHibernate: { command: 'gpu.hibernate' },
  postMeGpuInstancesByUuidRestore: { command: 'gpu.restore' },
  postMeGpuInstancesByUuidReboot: { command: 'gpu.reboot' },
  'postMeGpuInstancesByUuidRestore-waiting': { api: 'advanced' },
  'deleteMeGpuInstancesByUuidRestore-waiting': { api: 'advanced' },
  deleteMeGpuInstancesByUuid: { command: 'gpu.delete' },
  'getMeGpuSsh-keys': { command: 'gpu.ssh-keys.list' },
  'postMeGpuSsh-keys': { command: 'gpu.ssh-keys.add' },
  'deleteMeGpuSsh-keysByUuid': { command: 'gpu.ssh-keys.remove' },

  // AI models
  getMeAiModels: { command: 'ai.models' },
  getMeAiNotices: { api: 'advanced' },
  getMeAiKeys: { command: 'ai.keys.list' },
  postMeAiKeys: { command: 'ai.keys.create' },
  patchMeAiKeysByUuid: { command: 'ai.keys.update' },
  deleteMeAiKeysByUuid: { command: 'ai.keys.revoke' },
  getMeAiUsage: { command: 'ai.usage' },
  getMeAiLimits: { command: 'ai.limits' },
  putMeAiLimits: { command: 'ai.limits.set' },

  // Balance (top-ups only in the Hub)
  getMeWallet: { command: 'balance' },
  getMeWalletEntries: { command: 'balance.entries' },

  // Partner: GPU and AI models usage accounts
  getUsageAccounts: { command: 'partner.usage.list' },
  getUsageAccountsByUsageAccountUuid: { command: 'partner.usage.show' },
  'getUsageAccountsBy-external-serviceByExternalServiceId': { command: 'partner.usage.find' },
  patchUsageAccountsByUsageAccountUuid: { command: 'partner.usage.limits' },
  postUsageAccountsByUsageAccountUuidSuspend: { command: 'partner.usage.suspend' },
  postUsageAccountsByUsageAccountUuidReactivate: { command: 'partner.usage.reactivate' },
  'postUsageAccountsByUsageAccountUuidSso-link': { command: 'partner.usage.open' },
  getUsageAccountsByUuidUsage: { command: 'partner.usage.spend' },
  getUsageAccountsByUsageAccountUuidGpuInstances: { command: 'partner.usage.machines' },
  'postUsageAccountsByUsageAccountUuidGpuHibernate-all': { command: 'partner.usage.hibernate-all' },
  getUsageAccountsByUsageAccountUuidAiKeys: { command: 'partner.usage.keys' },
  getUsageSettlements: { command: 'partner.usage.settlements' },
  getUsageCatalog: { command: 'partner.usage.catalog' },
  getUsageWallet: { command: 'partner.usage.balance' },
  getUsageWalletEntries: { command: 'partner.usage.balance.entries' },

  // Partner: usage flows of the WHMCS module (the account is born from a customer identity)
  postUsageAccounts: MACHINE,
  postUsageCeilings: MACHINE,
  postUsageSettlementsConfirm: MACHINE,
  // Ending an account follows the WHMCS service: only the module ends it.
  deleteUsageAccountsByUsageAccountUuid: MACHINE,
  'postUsageIdentity-link-intents': MACHINE,
  'postUsageIdentity-link-intentsByIntentIdExchange': MACHINE,
};
