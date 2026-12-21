import type {
  AgentContextStrategy,
  AgentRuntime,
  BillingProvider,
  BrowserProvider,
  ConnectorProvider,
  JobPublisher,
  ManagedConnectorProvider,
  MessagingSurface,
  NotificationProvider,
  RealtimeFanout,
  SandboxProvider,
  TransactionalEmailProvider,
  WebProvider,
} from "@rakazo/adapter-kit";
import type {
  ComposioProvider,
  ConnectorRegistry,
  createRunExecutor,
  PluginRepoFetcher,
  PluginTextReader,
  RemoteConnectorDependencies,
  RunRuntimeEnv,
  UserDeviceGateway,
} from "@rakazo/adapters";
import {
  CodexCatalogCache,
  closeServerFoundation,
  configuredMessaging,
  contentKeyProviderFromEnv,
  createAgentHomeStore,
  createArtifactStore,
  createCloudAgentConnection,
  createConnectorRuntime,
  createDeadJobPruner,
  createDubPartnerProgram,
  createLifecycleEmailSender,
  createMediaGenerationProvider,
  createMeetingServices,
  createPaymentWalletProvider,
  createPluginMarketplace,
  createPushDelivery,
  createRunReconciler,
  createRunRuntime,
  createRunSandbox,
  createTicketChangeNotifier,
  drainRuns,
  fetchGitHubRepo,
  GraphileJobPublisher,
  InMemoryJobQueue,
  InMemoryRealtimeFanout,
  machineCleanupRecords,
  PiAgentRuntime,
  PiOAuthLogins,
  PostgresRealtimeFanout,
  piSessionsRoot,
  RemoteDiskAgentHomeStore,
  RUN_DRAIN_MS,
  RunJobPublisher,
  RunStarter,
  resolveDeploymentModel,
  ScriptedAgentRuntime,
  SpaceMemoryProviderResolver,
  startServerFoundation,
  UserDevices,
  verifyModelServesAgents,
  withHostComputerScreen,
} from "@rakazo/adapters";
import { createAuth, emailCopyAvailable } from "@rakazo/auth";
import type { ModelCredential } from "@rakazo/contracts";
import { settleWithTimeout } from "@rakazo/core";
import { encryptionKeyWarning } from "@rakazo/core/node/secrets-guard";
import type { Pool, PrismaClient } from "@rakazo/db";
import {
  configureProviderTransactionPool,
  createBoardEvents,
  createDb,
  createPool,
  databaseOutage,
  parsePositiveInteger,
  runAsSystem,
} from "@rakazo/db";
import type { Logger } from "@rakazo/logging";
import {
  bestEffort,
  createServiceLogger,
  getLogger,
  installLogger,
  SERVICE_NAMES,
} from "@rakazo/logging";
import { logRouteMiss } from "@rakazo/logging/hono";
import { MarkdownMemoryStore } from "@rakazo/memory";
import type { Hono } from "hono";
import { finishStalledOrganizationDeletions } from "./account/account-deletion.js";
import { authLibraryLogger } from "./auth/auth-library-failures.js";
import { organizationEnrollment, scimDirectory } from "./auth/directory-route.js";
import { requestSessions } from "./auth/request-session.js";
import { accountLifecycleHooks } from "./auth/session-hooks.js";
import { mobileAuthOrigins } from "./auth/trusted-origins.js";
import { mountWatchCallRoute, watchCallAccess } from "./auth/watch-call-access.js";
import { createBillingService } from "./billing/billing.js";
import { BILLING_WEBHOOK_MAX_BODY_BYTES, STORE_WEBHOOK_PATH } from "./billing/billing-webhook.js";
import { billingProviders } from "./billing/provider.js";
import { migratedSeatPool, startSeatWorker } from "./billing/seat-count.js";
import { prepareMcpAuthorization } from "./bot-access/public-api-routes.js";
import { createSpeechSummarizer } from "./calls/speech-summary.js";
import { startHomeCleanup } from "./computers/home-cleanup.js";
import { localSignupAdmitter } from "./computers/local-settings.js";
import { appUserDevices } from "./devices/app-user-devices.js";
import { apiEmail, emailErrorLogger } from "./email/email.js";
import { lifecycleEmailScheduler } from "./email/lifecycle-email.js";
import { sendWelcomeEmail } from "./email/marketing-email.js";
import { sendReferralEmails } from "./email/referral-email.js";
import type { AppEnv } from "./env.js";
import { loadEnv, withEnvOverrides } from "./env.js";
import type { AppLifecycle } from "./http/app-lifecycle.js";
import { createClientIpResolver, defaultTrustedProxies } from "./http/client-ip.js";
import { readBoundedBody } from "./http/http-body.js";
import { mountAppHttp } from "./http/mount-app-http.js";
import { startPeriodicSweep } from "./http/periodic-sweep.js";
import { moveMcpArgsIntoSecrets } from "./integrations/mcp-args-migration.js";
import { withListedServers } from "./integrations/plugin-submissions.js";
import { createMeetingAnswers } from "./meetings/meeting-answers.js";
import { messagingRouterStatus } from "./messaging/messaging-runtime.js";
import { recordSignInEnded } from "./models/model-connect-analytics.js";
import { apiPhoneCalls } from "./phone-calls/app-phone-calls.js";
import type { RouterDeps } from "./router.js";
import { createRouter, routerEnv } from "./router.js";
import { organizationLoginBrowser } from "./spaces/organization-login-browser.js";
import type { SpaceDeletionDeps } from "./spaces/space-deletion.js";
import { desktopSsoRoutes } from "./telemetry/desktop-sso.js";
import { startComputerVpnRuntime } from "./vpn/vpn-monitor.js";

// A stop that hands runs back is allowed 30 seconds before the process is killed.
const REQUEST_DRAIN_MS = 20_000;

export interface AppHandles extends AppLifecycle {
  app: Hono;
  prisma: PrismaClient;
  jobs: JobPublisher;
  sandbox: SandboxProvider;
  composio?: ComposioProvider;
  connectors: ConnectorRegistry;
  messaging?: MessagingSurface;
  email?: TransactionalEmailProvider;
  notifications: NotificationProvider;
  executor: ReturnType<typeof createRunExecutor>;
  runtime: AgentRuntime;
  warmPluginMarketplace: () => Promise<void>;
}

// Startup and everything it schedules (pollers, team chat, the in-memory job
// queue, retries) runs across tenants. Requests start without a context and get
// one per route: tenant for signed-in procedures, system for auth and webhooks.
export function createApp(overrides: CreateAppOverrides = {}): Promise<AppHandles> {
  return runAsSystem("api startup and background work", () => buildApp(overrides));
}

type CreateAppOverrides = Partial<AppEnv> & {
  prisma?: PrismaClient;
  realtime?: RealtimeFanout;
  sandbox?: SandboxProvider;
  composio?: ComposioProvider;
  /** Test-only connector providers registered beside the configured ones. */
  connectors?: ConnectorProvider[];
  pipedream?: ManagedConnectorProvider;
  messaging?: MessagingSurface;
  email?: TransactionalEmailProvider;
  notifications?: NotificationProvider;
  billing?: BillingProvider;
  remoteConnectors?: RemoteConnectorDependencies;
  pluginRepoFetcher?: PluginRepoFetcher;
  pluginMarketplaceRead?: PluginTextReader;
  modelConnectionFetch?: typeof fetch;
  logger?: Logger;
  runtime?: AgentRuntime;
  contextStrategy?: AgentContextStrategy;
  /** Test-only stand-in for desktops connected to this server. */
  userDevices?: UserDeviceGateway;
  /** Test-only present moment the agent is told. */
  now?: () => Date;
  /** Test-only web search and fetch. */
  web?: WebProvider;
  /** Test-only page browser. */
  browser?: BrowserProvider;
};

async function buildApp(overrides: CreateAppOverrides): Promise<AppHandles> {
  const {
    prisma: prismaOverride,
    realtime: realtimeOverride,
    sandbox: sandboxOverride,
    composio: composioOverride,
    connectors: connectorOverrides = [],
    pipedream: pipedreamOverride,
    messaging: messagingOverride,
    email: emailOverride,
    notifications: notificationsOverride,
    billing: billingOverride,
    remoteConnectors,
    modelConnectionFetch,
    pluginRepoFetcher,
    pluginMarketplaceRead,
    logger: loggerOverride,
    runtime: runtimeOverride,
    contextStrategy,
    userDevices: userDevicesOverride,
    web,
    browser,
    now,
    ...envOverrides
  } = overrides;
  const env = withEnvOverrides(loadEnv(process.env), envOverrides);
  const runtimeEnv: RunRuntimeEnv = { ...env, inboundEmailDomain: env.inboundEmail?.domain };
  const logger = loggerOverride ?? createServiceLogger({ service: SERVICE_NAMES.api });
  installLogger(logger);
  const { store, billingProvider } = billingProviders(env, billingOverride);
  // Graphile holds one LISTEN connection for the lifetime of the billing worker.
  const seatUrl = env.realtimeDatabaseUrl === env.databaseUrl ? undefined : env.realtimeDatabaseUrl;
  const seatListener = billingProvider && !seatUrl ? 1 : 0;
  const poolMax = parsePositiveInteger(process.env.DB_POOL_MAX, 8);
  configureProviderTransactionPool(poolMax);
  const created = prismaOverride
    ? { prisma: prismaOverride, pool: undefined }
    : createDb(env.databaseUrl, {
        poolMax: poolMax + seatListener,
        idleTimeoutMillis: parsePositiveInteger(process.env.DB_POOL_IDLE_MS, 0),
        applicationName: "rakazo-api",
        keyProvider: contentKeyProviderFromEnv(),
        encryptContent: env.contentEncryption,
        onQuerySuccess: () => databaseOutage.querySucceeded(),
      });
  const clientIp = createClientIpResolver({
    // Unset trusts the proxies a stack is built with: on loopback or on the API's own networks.
    // Trusting none would make the web proxy every client, one sign-in rate-limit bucket for all.
    trustedProxies: env.trustedProxies.length > 0 ? env.trustedProxies : defaultTrustedProxies(),
    header: env.clientIpHeader,
  });
  const weakEncryptionKey = encryptionKeyWarning(process.env);
  if (weakEncryptionKey) logger.warn(weakEncryptionKey);
  const foundation = await startServerFoundation({
    prisma: created.prisma,
    realtime:
      realtimeOverride ??
      (created.pool
        ? new PostgresRealtimeFanout({
            connectionString: env.realtimeDatabaseUrl,
            publisher: created.pool,
          })
        : new InMemoryRealtimeFanout()),
    encryptionKey: env.encryptionKey,
    runningExperiments: env.experiments,
  });
  const { prisma, realtime, secrets, analytics, experiments, events } = foundation;
  const partnerProgram = env.dubApiKey ? createDubPartnerProgram(env.dubApiKey) : undefined;
  const boardEvents = createBoardEvents(realtime);
  const inMemoryJobs = env.wakeupDriver === "memory" ? new InMemoryJobQueue() : undefined;
  // prismaOverride skips createDb, so there is no shared pool; keep a bounded one for jobs.
  let ownedJobPool: Pool | undefined;
  if (!inMemoryJobs && !created.pool) {
    ownedJobPool = createPool(env.databaseUrl, {
      poolMax: parsePositiveInteger(process.env.DB_POOL_MAX, 4) + seatListener,
      applicationName: "rakazo-api-jobs",
    });
  }
  const jobPool = inMemoryJobs ? undefined : (created.pool ?? ownedJobPool);
  if (!inMemoryJobs && !jobPool)
    throw new Error("Graphile job publisher requires a PostgreSQL pool");
  const seatPool = jobPool ?? (billingProvider && (await migratedSeatPool(created.pool)));
  const shutdown = new AbortController();
  const runDrain = drainRuns(shutdown.signal, RUN_DRAIN_MS);
  // Chat starts in the process that receives it; the worker only takes what this one can't.
  const runs = inMemoryJobs ? undefined : new RunStarter(realtime, { signal: shutdown.signal });
  const jobs =
    inMemoryJobs ?? new RunJobPublisher(prisma, new GraphileJobPublisher(jobPool!, prisma), runs!);
  foundation.useJobs(jobs);
  const ticketChanges = createTicketChangeNotifier({
    boardEvents,
    jobs,
    prisma,
    deploymentLabs: env.deploymentLabs,
  });
  const home = createAgentHomeStore(env.dataDir, prisma, process.env, {
    saveLimits: env.workspaceSaveLimits,
    pool: created.pool,
  });
  const sandbox: SandboxProvider =
    sandboxOverride ??
    (await createRunSandbox(env.sandboxProvider, {
      ...env.sandboxOptions,
      supervisorUrl: env.sandboxSupervisorUrl,
      supervisorToken: env.sandboxSupervisorToken,
      dataDir: env.dataDir,
      prisma,
      secrets,
      unreferencedMachines: machineCleanupRecords(jobs),
      remoteDiskHome: home instanceof RemoteDiskAgentHomeStore ? home : undefined,
    }));
  const memoryProviders = new SpaceMemoryProviderResolver(prisma, secrets);
  const oauthLogins = new PiOAuthLogins<ModelCredential>(undefined, { prisma, secrets }, (ended) =>
    recordSignInEnded(analytics, ended),
  );
  const artifacts = createArtifactStore(env.dataDir, prisma);
  const memory = new MarkdownMemoryStore(prisma);
  const messagingSetup: Partial<ReturnType<typeof configuredMessaging>> = messagingOverride
    ? { messaging: messagingOverride }
    : configuredMessaging({
        prisma,
        secrets,
        jobs,
        env,
        deploymentModelConfigured: env.deploymentModelConfigured,
        openSignup: env.messagingOpenSignup,
        pollInboundMessages: true,
      });
  const { messaging, installations: messagingInstallations } = messagingSetup;
  const { email, localEmailEmulator, lifecycleEmailKinds, botEmail } = apiEmail(env, {
    override: emailOverride,
    singleProcess: Boolean(inMemoryJobs),
  });
  const onEmailError = emailErrorLogger("transactional email delivery failed");
  // One instance: chat runs submit videos and, in single-process mode, background polls finish them.
  const mediaGeneration = createMediaGenerationProvider();
  const billing = billingProvider
    ? createBillingService({
        prisma,
        provider: billingProvider,
        experiments,
        ...(store && { store }),
        seatBackups: Boolean(seatPool),
        sandbox,
        mediaGeneration,
        realtime,
        webOrigin: env.webOrigin,
        managedModelsAvailable: resolveDeploymentModel().configured,
        analytics,
        partnerProgram,
        scheduleLifecycleEmail:
          lifecycleEmailKinds.length > 0
            ? lifecycleEmailScheduler({
                kinds: lifecycleEmailKinds,
                prisma,
                jobs,
                webOrigin: env.webOrigin,
                origin: env.authUrl,
                secret: env.authSecret,
              })
            : undefined,
      })
    : undefined;
  const modelCreditsEnabled = billing?.modelCreditsEnabled ?? false;
  await prisma.deploymentSettings.upsert({
    where: { id: "default" },
    create: { id: "default", modelCreditsEnabled },
    update: { modelCreditsEnabled },
  });
  const connectors = createConnectorRuntime(
    runtimeEnv,
    { prisma, secrets, events, jobs },
    {
      network: remoteConnectors,
      composio: composioOverride,
      pipedream: pipedreamOverride,
      connectors: connectorOverrides,
    },
  );
  const { mcpOAuth, mcp, pipedream, integrationSettings, stack, userCloudAgents } = connectors;
  const baseRuntime =
    runtimeOverride ??
    (env.agentRuntime === "scripted"
      ? new ScriptedAgentRuntime()
      : new PiAgentRuntime({
          sessionRoot: env.piSessionRecording ? piSessionsRoot(env.dataDir) : undefined,
        }));
  const { pushTokens, notifications, workActivities } = await createPushDelivery({
    prisma,
    jobs,
    encryptionKey: env.encryptionKey,
    expoAccessToken: env.expoAccessToken,
    apnsVoip: env.apnsVoip,
    notifications: notificationsOverride,
  });
  foundation.useWorkActivities(workActivities);
  const {
    provider: meetingProvider,
    media: meetingMediaConfig,
    meetings,
    calendar: meetingCalendar,
  } = await createMeetingServices({ prisma, jobs, events, env });
  // Every Space deletion, from account deletion, the organization sweep or an import rollback,
  // tears down the same bots, computers, meetings and secrets.
  const spaceDeletionDeps: SpaceDeletionDeps = {
    prisma,
    sandbox,
    home,
    jobs,
    memoryProviders,
    artifacts,
    dataDir: env.dataDir,
    messagingInstallations,
    secrets,
    meetings,
    meetingCalendar,
    env,
  };
  const { userDeviceSecret, userDeviceHub, userDevices, deviceUpgrade } = await appUserDevices(
    prisma,
    env,
    events,
    shutdown.signal,
  );
  const browserEgressEnabled =
    Boolean(userDevices) && URL.parse(env.webOrigin)?.protocol === "https:";
  const deviceSessions = {
    prisma,
    devices: userDevices ?? new UserDevices({ prisma, forwardSecret: userDeviceSecret }),
    publishSpaceChange: events.publishSpaceChange,
  };
  const directory = await scimDirectory(prisma, env);
  const mcpAuth = await prepareMcpAuthorization(env, prisma);
  const auth = createAuth(prisma, {
    enrollMember: organizationEnrollment(env.enrollmentOrganizationId, { prisma, events, billing }),
    mcpOAuthPlugins: mcpAuth?.plugins,
    directoryProvisioning: Boolean(directory),
    apiKeyRequestsPerMinute: env.apiKeyRequestsPerMinute,
    analytics,
    partnerProgram,
    passwordAuth: env.passwordAuth,
    breachedPasswordCheck: env.breachedPasswordCheck,
    oidc: env.oidc,
    social: env.social,
    secret: env.authSecret,
    baseURL: env.authUrl,
    webOrigin: env.webOrigin,
    signupsEnabled: env.signupsEnabled,
    signupAllowlist: env.signupAllowlist,
    blockDisposableEmails: env.blockDisposableEmails,
    admitsSignup: env.desktopStackToken ? localSignupAdmitter(env.desktopStackToken) : undefined,
    phonePairingEnabled: env.desktopPhonePairing === true,
    email,
    logger: authLibraryLogger("auth.request.failed"),
    onEmailError,
    afterSignIn:
      email && emailCopyAvailable("welcome")
        ? (userId, headers) =>
            sendWelcomeEmail(
              {
                prisma,
                email,
                origin: env.authUrl,
                secret: env.authSecret,
                onError: emailErrorLogger("welcome email delivery failed"),
              },
              userId,
              headers,
            )
        : undefined,
    extraOrigins: [...mobileAuthOrigins(env.nodeEnv), ...env.extraAuthOrigins],
    androidAppCertFingerprints: env.passkeyAndroidCertFingerprints,
    ...accountLifecycleHooks({
      spaceDeletion: spaceDeletionDeps,
      events,
      billing,
      pushTokens,
      workActivities,
      deviceSessions,
    }),
  });
  const oauthTokenUpgrade = auth
    .encryptStoredOAuthTokens()
    .catch((error) => getLogger().error("oauth token encryption upgrade failed", error));
  const mcpArgsMove = moveMcpArgsIntoSecrets(prisma, secrets, { signal: shutdown.signal })
    .then(({ moved }) => {
      if (moved) getLogger().info("mcp server arguments encrypted", { count: moved });
    })
    .catch((error) => {
      if (!shutdown.signal.aborted) getLogger().error("mcp server arguments move failed", error);
    });
  // One provider instance so emulator launches and polls share the same Map.
  const cloudAgent = createCloudAgentConnection({
    CLOUD_AGENT_PROVIDER: env.cloudAgentProvider,
    CURSOR_API_KEY: env.cursorApiKey,
    CLOUD_AGENT_SPACE_ID: env.cloudAgentSpaceId,
  });
  const paymentWallet = await createPaymentWalletProvider({
    PAYMENT_WALLET_PROVIDER: env.paymentWalletProvider,
    PAYMENT_WALLET_CLIENT_ID: env.paymentWalletClientId,
  });
  // One cache serves models.list, selection checks and run model resolution: a list warms runs.
  const codexCatalog = new CodexCatalogCache();
  // The computers bots may reach: paired desktops, and this server's own screen when it has one.
  const botUserDevices =
    userDevicesOverride ??
    withHostComputerScreen(userDevices, {
      prisma,
      sandboxKind: env.sandboxProvider,
      url: env.sandboxOptions.hostComputerUrl,
      token: env.sandboxOptions.hostComputerToken,
    });
  const phoneCalls = await apiPhoneCalls({ ...foundation, jobs, notifications, env });
  const { runtime, executor, jobHandlers, messagingDelivery, teamChat, pageRevisions } =
    createRunRuntime(runtimeEnv, connectors, {
      billingEnabled: modelCreditsEnabled,
      phoneCalls: phoneCalls.service,
      analytics,
      experiments,
      mediaGeneration,
      meetingWork: meetingProvider && meetings.work.bind(meetings),
      meetingCalendar,
      contextStrategy,
      prisma,
      runtime: baseRuntime,
      pageRevisionRuntime: runtimeOverride ?? new PiAgentRuntime(),
      codexCatalog,
      sandbox,
      memory,
      memoryProviders,
      home,
      artifacts,
      secretStore: secrets,
      secretHttp: remoteConnectors,
      notifications,
      jobs,
      events,
      onTicketChange: ticketChanges,
      email: botEmail,
      // Single-process mode answers the job here; otherwise the worker does.
      lifecycleEmail:
        email && lifecycleEmailKinds.length > 0
          ? createLifecycleEmailSender({
              kinds: lifecycleEmailKinds,
              prisma,
              email,
              jobs,
              analytics,
            })
          : undefined,
      messaging,
      isMessagingInstallationActive: messagingInstallations
        ? (id: string) => messagingInstallations.isActive(id)
        : undefined,
      cloudAgent,
      userDevices: botUserDevices,
      paymentWallet,
      realtime,
      web,
      browser,
      stoppingSignal: shutdown.signal,
      shutdownSignal: runDrain.signal,
      now,
    });

  if (inMemoryJobs) {
    await inMemoryJobs.start(jobHandlers);
  }
  runs?.attach(jobHandlers);
  const reconciler = inMemoryJobs
    ? createRunReconciler(
        {
          analytics,
          prisma,
          secretStore: secrets,
          phoneCalls: phoneCalls.service,
          jobs,
          events,
          notifications,
          sandbox,
          cloudAgent,
          userCloudAgents,
          paymentWallet,
          mediaGeneration,
          billingEnabled: modelCreditsEnabled,
        },
        { reconcileDeadJobs: seatPool ? createDeadJobPruner(seatPool) : undefined },
        { messagingDelivery, teamChat },
      )
    : undefined;
  reconciler?.start();
  const stopReferralEmails =
    email && billing?.referralsEnabled && emailCopyAvailable("referral")
      ? startPeriodicSweep(
          sendReferralEmails({
            prisma,
            email,
            appUrl: new URL("/app", env.webOrigin).href,
            origin: env.authUrl,
            secret: env.authSecret,
            onError: onEmailError,
          }),
          onEmailError,
        )
      : undefined;

  const stopHomeCleanup = startHomeCleanup(
    home,
    { pool: created.pool, sandbox },
    email && billing
      ? {
          prisma,
          email,
          appUrl: new URL("/app", env.webOrigin).href,
          syncBilling: (customerId) => billing.sync(customerId),
        }
      : undefined,
  );

  const stopOrganizationDeletions = startPeriodicSweep(
    finishStalledOrganizationDeletions({
      ...spaceDeletionDeps,
      billing,
      connectors: stack.connector,
    }),
    (error) => getLogger().error("stalled organization deletion failed", error),
  );

  startComputerVpnRuntime({ prisma, env, events, signal: shutdown.signal });
  const meetingRuntime = new PiAgentRuntime();
  const meetingMedia =
    meetingMediaConfig &&
    meetingProvider &&
    (await import("./meetings/media/app-meeting-media.js")).appMeetingMedia({
      prisma,
      secrets,
      env,
      runtime: meetingRuntime,
      resolveModel: executor.resolveModel,
      config: meetingMediaConfig,
      billingEnabled: modelCreditsEnabled,
      providerId: meetingProvider.describe().id,
      enabled: (spaceId) => meetings.enabled(spaceId),
    });
  const pluginMarketplace = createPluginMarketplace(pluginMarketplaceRead);
  const routerDeps: RouterDeps = {
    phoneCalls: phoneCalls.service,
    organizationLoginBrowser: await organizationLoginBrowser(env.encryptionKey),
    // The server's own screen is independent of a routine's paired-computer approval.
    userDevices: userDevicesOverride ?? userDevices,
    browserEgressEnabled,
    mediaGeneration,
    pageRevisions,
    meetings,
    meetingCalendar,
    meetingAnswers: createMeetingAnswers({
      prisma,
      runtime: meetingRuntime,
      resolveModel: executor.resolveModel,
      offline: meetingProvider?.describe().capabilities.offline === true,
      billingEnabled: modelCreditsEnabled,
    }),
    speechSummary:
      env.voiceSummaryMinChars === undefined
        ? undefined
        : {
            minChars: env.voiceSummaryMinChars,
            summarize: createSpeechSummarizer({
              prisma,
              runtime,
              resolveModel: executor.resolveModel,
            }),
          },
    analytics,
    experiments,
    pluginRepoFetcher: withListedServers(prisma, pluginRepoFetcher ?? fetchGitHubRepo),
    pluginMarketplace,
    pluginMarketplaceRead,
    cloudAgent,
    userCloudAgents,
    paymentWallet,
    codexCatalog,
    prisma,
    notifications,
    pushTokens,
    workActivities,
    events,
    ticketChanges,
    boardEvents,
    auth,
    jobs,
    sandbox,
    memory,
    memoryProviders,
    home,
    secrets,
    oauthLogins,
    integrationSettings,
    mcpOAuth,
    mcpOAuthDefaults: connectors.mcpOAuthDefaults,
    mcp,
    mcpEvents: connectors.mcpEvents,
    connectors: stack.connector,
    remoteConnectors,
    modelConnectionFetch,
    // The scripted runtime never calls a provider, so neither does its connect.
    modelConnectionCheck: env.agentRuntime === "pi" ? verifyModelServesAgents : undefined,
    artifacts,
    email,
    botEmail,
    onEmailError,
    dataDir: env.dataDir,
    billing,
    messagingInstallations,
    deploymentMessagingSettings: messagingSetup.deploymentSettings,
    personalLinq: messagingSetup.personalLinq,
    messagingWebhookOrigin: env.inboundOrigin ?? env.apiUrl ?? env.webOrigin,
    messagingDelivery,
    messaging: messagingRouterStatus(messaging, env.messagingOpenSignup, env.teamChatBotId),
    env: routerEnv(env),
  };
  const router = createRouter(routerDeps);
  let seatWorker: Awaited<ReturnType<typeof startSeatWorker>>;
  const { app, inFlight, voiceNotes, messagingRuntime, stopLargeUploadSweep } = await mountAppHttp({
    env,
    logger,
    clientIp,
    auth,
    prisma,
    realtime,
    secrets,
    artifacts,
    home,
    sandbox,
    jobs,
    events,
    email,
    localEmailEmulator,
    onEmailError,
    billing,
    billingProvider,
    directory,
    pushTokens,
    deviceSessions,
    meetings,
    meetingProvider,
    meetingMedia,
    meetingCalendar,
    userDeviceHub,
    userDevices,
    userDeviceSecret,
    browserEgressEnabled,
    messaging,
    messagingInstallations,
    messagingDelivery,
    teamChat,
    mcpAuth,
    routerDeps,
    router,
    spaceDeletionDeps,
    integrationProviders: [stack.composio, pipedream, connectors.digitalocean],
    seatQueueDown: () => seatWorker?.down(),
  });
  if (billing && billingProvider && store) {
    app.post(STORE_WEBHOOK_PATH, async (c) => {
      const raw = await readBoundedBody(c.req.raw, BILLING_WEBHOOK_MAX_BODY_BYTES);
      if (raw === null) return c.json({ error: "Payload too large" }, 413);
      try {
        const event = await store.parseNotification(raw, c.req.raw.headers);
        if (!event) return c.json({ error: "Invalid signature" }, 401);
        if (event !== "ignored") await billing.syncStorePurchase(event.purchaseToken);
        return c.json({ ok: true });
      } catch {
        getLogger().warn("store subscription sync failed");
        return c.json({ error: "Sync failed" }, 503);
      }
    });
  }
  const sessions = requestSessions({ auth, prisma });
  const watch = watchCallAccess({ prisma, authSecret: env.authSecret, sessions });
  if (env.phoneCallsEnabled) mountWatchCallRoute(app, watch, env);
  seatWorker = await startSeatWorker(seatPool, billing, REQUEST_DRAIN_MS, seatUrl);
  app.route("/", desktopSsoRoutes(analytics));
  const phoneHandlers = phoneCalls.serve(app, deviceUpgrade, watch.callActor, botUserDevices);
  app.use("*", logRouteMiss);

  let stopped: Promise<void> | undefined;
  return {
    app,
    prisma,
    jobs,
    sandbox,
    composio: stack.composio,
    connectors: stack.connector,
    messaging,
    email,
    notifications,
    executor,
    runtime,
    warmPluginMarketplace: () => pluginMarketplace.warm(),
    awaitIdle: inMemoryJobs ? () => inMemoryJobs.awaitIdle() : undefined,
    backgroundFailures: inMemoryJobs ? () => inMemoryJobs.failureCounts() : undefined,
    ...phoneHandlers,
    stop: (options = {}) => {
      if (!options.letRunsFinish) runDrain.end();
      stopped ??= (async () => {
        // Abort boot waits before draining jobs, so stop() never waits out waitForComputerReady,
        // and end run claims at once while ordinary requests still finish.
        shutdown.abort();
        // Kills any ffmpeg a voice note is running; the next start's sweep resumes the note.
        voiceNotes.stop();
        const stoppingHomeCleanup = stopHomeCleanup();
        const stoppingSeats = bestEffort("stop seat worker", seatWorker?.stop());
        // Aborted runs and live phone calls hand themselves back while realtime is still open.
        const runsStopped = Promise.all([runs?.stop(), phoneCalls.drain()]);
        // The next release polls for chat messages now; replies from turns still running send.
        await messagingRuntime?.stopReceiving();
        await options.connectionsClosed;
        // Handlers still running would otherwise query the pool after it ends.
        const requestsSettled = settleWithTimeout(inFlight.settled(), REQUEST_DRAIN_MS);
        auth.disposeOidcDiscovery();
        await userDeviceHub?.close();
        await oauthLogins.abortAll();
        await stopReferralEmails?.();
        const cacheCleanup = await stoppingHomeCleanup;
        await stopOrganizationDeletions();
        await stopLargeUploadSweep?.();
        await reconciler?.stop();
        await oauthTokenUpgrade;
        await mcpArgsMove;
        await runsStopped;
        await messagingRuntime?.stop();
        await requestsSettled;
        await stoppingSeats;
        await settleWithTimeout(billing?.drainSeatUpdates(), REQUEST_DRAIN_MS);
        await botEmail?.drain?.();
        await email?.drain?.();
        await closeServerFoundation(foundation, { jobs, connectors });
        // A stalled cache rename or seat listener can still hold a connection.
        const pool = bestEffort("close database pool", created.pool?.end());
        const jobPoolClose = bestEffort("close job database pool", ownedJobPool?.end());
        const closing = cacheCleanup === "done" ? Promise.all([pool, jobPoolClose]) : jobPoolClose;
        await settleWithTimeout(closing, REQUEST_DRAIN_MS);
        await analytics?.flush();
        await logger.flush({ timeoutMs: 2_000 });
      })();
      return stopped;
    },
  };
}
