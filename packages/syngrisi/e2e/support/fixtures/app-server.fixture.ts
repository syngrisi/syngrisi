import { test as base } from 'playwright-bdd';
import { launchAppServer, isServerRunning, stopServerProcess, findAvailablePort } from '@utils/app-server';
import { getWorkerTempDir, resolveRepoRoot } from '@utils/fs';
import { hasTag, waitFor } from '@utils/common';
import { env } from '@config';
import { createLogger } from '@lib/logger';
import type { RunningAppServer } from '@utils/app-server';
import path from 'path';
import { clearDatabase } from '@utils/db-cleanup';
import fs from 'fs';
import { ensureDirSync } from 'fs-extra';

const reuseServerBetweenTests = env.E2E_REUSE_SERVER;
const logger = createLogger('AppServer');
const timingLogger = createLogger('timing');

// Track server config for @fast-server-reuse mode
// If config matches, we can reuse the server instead of restarting
interface ServerConfig {
  auth: string;
  ssoEnabled: string;
  dbUri: string;
  // Serialized @env: tag overrides — a scenario with custom server env must never
  // reuse a server launched without them (and vice versa).
  envTags: string;
}
const serverConfigMap = new Map<number, ServerConfig>();

function getServerConfigHash(envTags = ''): ServerConfig {
  return {
    auth: process.env.SYNGRISI_AUTH || 'false',
    ssoEnabled: process.env.SSO_ENABLED || 'false',
    dbUri: process.env.SYNGRISI_DB_URI || '',
    envTags,
  };
}

function configsMatch(a: ServerConfig, b: ServerConfig): boolean {
  return a.auth === b.auth && a.ssoEnabled === b.ssoEnabled && a.dbUri === b.dbUri && a.envTags === b.envTags;
}

export type AppServerFixture = {
  baseURL: string;
  backendHost: string;
  serverPort: number;
  config: {
    connectionString: string;
    defaultImagesPath: string;
  };
  getBackendLogs: () => string;
  getFrontendLogs: () => string;
  pid?: number;
  exitInfo?: {
    code: number | null;
    signal: NodeJS.Signals | null;
    message: string;
  };
  restart: (force?: boolean, noRetry?: boolean) => Promise<void>;
  start: () => Promise<void>;
  startNoRetry?: () => Promise<void>; // Optional: For validation tests expecting startup failure
  stop: () => Promise<void>;
};

// Helpers to get per-worker CID
const getCurrentCid = (): number => (
  process.env.DOCKER === '1'
    ? 100
    : parseInt(process.env.SYNGRISI_TEST_CID || process.env.TEST_WORKER_INDEX || '0', 10)
);

// Store server instances per CID to avoid cross-worker interference
const serverInstances = new Map<number, RunningAppServer>();
const serverFixtures = new Map<number, AppServerFixture>();
const skipAutoStartMap = new Map<number, boolean>();

function getFallbackConfig(): { connectionString: string; defaultImagesPath: string } {
  const repoRoot = resolveRepoRoot();
  const cid = getCurrentCid();
  return {
    connectionString:
      process.env.SYNGRISI_DB_URI ||
      env.SYNGRISI_DB_URI ||
      `mongodb://127.0.0.1/SyngrisiDbTest${cid}`,
    defaultImagesPath:
      process.env.SYNGRISI_IMAGES_PATH ||
      env.SYNGRISI_IMAGES_PATH ||
      path.resolve(repoRoot, 'baselinesTest', String(cid)),
  };
}

let lastKnownConfig = getFallbackConfig();

export function setSkipAutoStart(value: boolean): void {
  skipAutoStartMap.set(getCurrentCid(), value);
}

export function getSkipAutoStart(): boolean {
  return skipAutoStartMap.get(getCurrentCid()) ?? false;
}

/**
 * Playwright fixture that provides app server management
 * Launches the Syngrisi app server with test-specific environment variables
 */
export const appServerFixture = base.extend<{ appServer: AppServerFixture }>({
  appServer: [
    async ({ page, $step, $uri }, use, testInfo) => {
      // CRITICAL: Set TEST_WORKER_INDEX BEFORE any code that uses getCurrentCid()
      // This ensures proper isolation between parallel workers
      // BUT: Don't override if already set to a high value (100+) - this means we're in a
      // spawned subprocess that needs its own unique isolation
      const existingWorkerIndex = getCurrentCid();
      if (existingWorkerIndex < 100) {
        process.env.TEST_WORKER_INDEX = String(testInfo.parallelIndex);
      }

      const tempDir = getWorkerTempDir();
      logger.debug(`Using temp directory: ${tempDir}`);

      const cid = getCurrentCid();
      const isFastMode = hasTag(testInfo, '@fast-server');
      const isFastModeReuse = hasTag(testInfo, '@fast-server-reuse')
        || (isFastMode && env.E2E_FAST_SERVER_REUSE);
      const skipAppStart = hasTag(testInfo, '@no-app-start') || getSkipAutoStart();
      const fixtureStart = performance.now();
      const envKeysToReset = [
        'SYNGRISI_AUTH',
        'SYNGRISI_AUTH_OVERRIDE',
        'SYNGRISI_API_KEY',
        'SYNGRISI_TEST_MODE',
        'SYNGRISI_DISABLE_FIRST_RUN',
        'SYNGRISI_APP_PORT',
        'SYNGRISI_DB_URI',
        'SYNGRISI_IMAGES_PATH',
        'SSO_ENABLED',
        'SSO_CLIENT_ID',
        'SSO_CLIENT_SECRET',
        'SSO_PROTOCOL',
        // OAuth2/Logto specific
        'SSO_AUTHORIZATION_URL',
        'SSO_TOKEN_URL',
        'SSO_USERINFO_URL',
        'SSO_CALLBACK_URL',
        'LOGTO_ADMIN_ENDPOINT',
        // Plugins
        'SYNGRISI_PLUGINS_ENABLED',
        'SYNGRISI_PLUGIN_JWT_AUTH_ENABLED',
        'SYNGRISI_PLUGIN_JWT_AUTH_JWKS_URL',
        'SYNGRISI_PLUGIN_JWT_AUTH_ISSUER',
        'SYNGRISI_PLUGIN_JWT_AUTH_SERVICE_USER_ROLE',
        'SYNGRISI_PLUGIN_JWT_AUTH_HEADER_NAME',
        'SYNGRISI_PLUGIN_JWT_AUTH_HEADER_PREFIX',
        'SYNGRISI_PLUGIN_JWT_AUTH_AUTO_PROVISION',
        'SYNGRISI_PLUGIN_JWT_AUTH_JWKS_CACHE_TTL',
        'SYNGRISI_PLUGIN_JWT_AUTH_AUDIENCE',
        'SYNGRISI_PLUGIN_JWT_AUTH_REQUIRED_SCOPES',
        'SYNGRISI_PLUGIN_JWT_AUTH_ISSUER_MATCH',
        'SYNGRISI_RCA',
        'SYNGRISI_DISABLE_DOM_DATA',
        'SYNGRISI_AI_TRIAGE_ENABLED',
        'SYNGRISI_AI_TRIAGE_PROVIDER_JSON',
        'CHECK_MISMATCH_THRESHOLD',
      ];
      const originalEnv: Record<string, string | undefined> = { ...process.env };
      envKeysToReset.forEach((key) => {
        originalEnv[key] = process.env[key];
      });
      const envOverrides = Object.fromEntries(
        (testInfo.tags || [])
          .filter((tag) => tag.startsWith('@env:'))
          .map((tag) => {
            const [, key, ...rest] = tag.split(':');
            const value = rest.join(':');
            return [key, value];
          }),
      );
      // MongoDB cleanup cannot reset the visual SQLite store. Use a fresh file
      // per scenario and include its path in the server reuse key.
      if ((envOverrides.SYNGRISI_VISUAL_DRIVER ?? process.env.SYNGRISI_VISUAL_DRIVER) === 'mikro-sqlite') {
        envOverrides.SYNGRISI_VISUAL_SQLITE_FILE = testInfo.outputPath('visual.sqlite');
      }
      Object.entries(envOverrides).forEach(([k, v]) => {
        // Tag-set keys must be restored in teardown too, or they leak into every
        // following scenario of this worker (they are not in envKeysToReset).
        if (!(k in originalEnv)) originalEnv[k] = process.env[k];
        process.env[k] = v;
        logger.info(`Applied env override from tag: ${k}=${v}`);
      });
      const envTagsKey = JSON.stringify(Object.entries(envOverrides).sort());
      const existingInstance = serverInstances.get(cid);
      let fixtureValue: AppServerFixture = {
        baseURL: '',
        backendHost: env.E2E_BACKEND_HOST,
        serverPort: 0,
        config: lastKnownConfig,
        getBackendLogs: () => 'App server not started',
        getFrontendLogs: () => '',
        restart: async (force = false) => {
          logger.info(`Restarting server...`);
        },
        start: async () => {
          logger.info(`Starting server...`);
        },
        startNoRetry: async () => {
          logger.info(`Starting server (no retry)...`);
        },
        stop: async () => {
          logger.info(`Stopping server...`);
        },
      };

      const stopServer = async () => {
        logger.info(`Stopping server...`);
        const currentInstance = serverInstances.get(cid);
        if (currentInstance) {
          await currentInstance.stop();
          serverInstances.delete(cid);
        } else {
          // Fallback only when we lost the in-memory process handle.
          // Avoid broad pkill when we already know the exact child process.
          const { stopServerProcess } = require('@utils/app-server');
          stopServerProcess();
        }
        fixtureValue.baseURL = '';
        fixtureValue.serverPort = 0;
        fixtureValue.getBackendLogs = () => 'App server stopped';
        fixtureValue.getFrontendLogs = () => '';
        serverFixtures.set(cid, fixtureValue);
      };

      const startServer = async (forceRestart = false, noRetry = false) => {
        // Reset skipAutoStart when explicitly starting server
        // This ensures server starts even after "I clear Database and stop Server" step
        skipAutoStartMap.set(cid, false);

        // Stop any existing server instance first
        const existingInstance = serverInstances.get(cid);
        if (existingInstance) {
          // Only reuse if explicitly allowing reuse AND not forcing a restart
          if (reuseServerBetweenTests && !forceRestart && await isServerRunning(existingInstance.serverPort)) {
            logger.info(`Reusing existing server (port ${existingInstance.serverPort})`);
            fixtureValue.baseURL = existingInstance.baseURL;
            fixtureValue.backendHost = existingInstance.backendHost;
            fixtureValue.serverPort = existingInstance.serverPort;
            fixtureValue.config = existingInstance.config;
            fixtureValue.getBackendLogs = existingInstance.getBackendLogs;
            fixtureValue.getFrontendLogs = existingInstance.getFrontendLogs;
            fixtureValue.stop = stopServer;
            fixtureValue.start = async () => {
              logger.info(`Starting server...`);
              await startServer();
            };
            fixtureValue.restart = async (force = false, noRetryParam = false) => {
              logger.info(`Restarting server...`);
              await startServer(force, noRetryParam);
            };
            serverFixtures.set(cid, fixtureValue);
            return;
          }
          if (reuseServerBetweenTests && !forceRestart) {
            logger.warn(`Skipping reuse for stale server instance on port ${existingInstance.serverPort}`);
          }
          logger.info(`Stopping existing server before restart`);
          await existingInstance.stop();
          serverInstances.delete(cid);
        }

        logger.info(`Launching Syngrisi app server${noRetry ? ' (noRetry mode)' : ''}`);
        // Use current process.env for server restart (includes env variables set by "I set env variables:")
        const instance = await launchAppServer({
          env: {},
          noRetry, // Pass noRetry to skip retries for validation tests
        });
        serverInstances.set(cid, instance);
        lastKnownConfig = instance.config;
        logger.success(`Server launched successfully`);
        logger.info(`Base URL: ${instance.baseURL}`);
        logger.info(`Server: ${instance.backendHost}:${instance.serverPort}`);

        // Update existing fixture object so callers see latest values
        fixtureValue.baseURL = instance.baseURL;
        fixtureValue.backendHost = instance.backendHost;
        fixtureValue.serverPort = instance.serverPort;
        fixtureValue.config = lastKnownConfig;
        fixtureValue.getBackendLogs = instance.getBackendLogs;
        fixtureValue.getFrontendLogs = instance.getFrontendLogs;
        fixtureValue.stop = stopServer;
        fixtureValue.start = async () => {
          logger.info(`Starting server...`);
          await startServer();
        };
        fixtureValue.restart = async (force = false, noRetryParam = false) => {
          logger.info(`Restarting server${noRetryParam ? ' (noRetry)' : ''}...`);
          await startServer(force, noRetryParam);
        };

        serverFixtures.set(cid, fixtureValue);
      };

      // For validation tests that expect startup failure - no retry logic
      const startServerNoRetry = async () => {
        skipAutoStartMap.set(cid, false);

        const existingInstance = serverInstances.get(cid);
        if (existingInstance) {
          logger.info(`Stopping existing server before restart (noRetry mode)`);
          await existingInstance.stop();
          serverInstances.delete(cid);
        }

        logger.info(`Launching Syngrisi app server (noRetry mode)`);
        // Call with noRetry: true to fail immediately on startup error
        const instance = await launchAppServer({
          env: {},
          noRetry: true,
        });
        serverInstances.set(cid, instance);
        lastKnownConfig = instance.config;
        logger.success(`Server launched successfully`);

        fixtureValue.baseURL = instance.baseURL;
        fixtureValue.backendHost = instance.backendHost;
        fixtureValue.serverPort = instance.serverPort;
        fixtureValue.config = lastKnownConfig;
        fixtureValue.getBackendLogs = instance.getBackendLogs;
        fixtureValue.getFrontendLogs = instance.getFrontendLogs;
        fixtureValue.stop = stopServer;
        fixtureValue.start = async () => {
          await startServer();
        };
        fixtureValue.startNoRetry = startServerNoRetry;
        fixtureValue.restart = async (force = false) => {
          await startServer(force);
        };

        serverFixtures.set(cid, fixtureValue);
      };

      if (isFastMode || isFastModeReuse) {
        // Use wide, deterministic spacing to avoid port collisions across 15+ workers
        const preferredPort = 5100 + cid * 50;
        // In reuse mode our own server from the previous scenario is still listening on its
        // port — probing for a "free" port would skip right past it and defeat reuse entirely
        // (and leak the old process). Keep the live server's port; otherwise find a free one.
        const existingFastInstance = serverInstances.get(cid);
        const existingFastRunning = isFastModeReuse && existingFastInstance
          ? await isServerRunning(existingFastInstance.serverPort)
          : false;
        const portFindStart = performance.now();
        const workerPort = existingFastRunning
          ? existingFastInstance!.serverPort
          : await findAvailablePort(preferredPort, 200);
        timingLogger.info(`[timing] Port finding: ${Math.round(performance.now() - portFindStart)}ms`);

        const workerDbName = `SyngrisiDbTest${cid}`;
        const workerDbUri = `mongodb://localhost/${workerDbName}`;

        const modeLabel = isFastModeReuse ? 'Fast Server Reuse Mode' : 'Fast Server Mode';
        logger.info(`Running in ${modeLabel} (CID: ${cid})`);

        process.env.SYNGRISI_APP_PORT = String(workerPort);
        process.env.SYNGRISI_DB_URI = workerDbUri;

        // Fast-server mode runs without authentication and SSO
        // Explicitly reset these to prevent leakage from SSO tests
        process.env.SYNGRISI_AUTH = 'false';
        process.env.SSO_ENABLED = 'false';
        delete process.env.SSO_CLIENT_ID;
        delete process.env.SSO_CLIENT_SECRET;
        delete process.env.SSO_PROTOCOL;
        delete process.env.SSO_AUTHORIZATION_URL;
        delete process.env.SSO_TOKEN_URL;
        delete process.env.SSO_USERINFO_URL;
        delete process.env.SSO_CALLBACK_URL;
        delete process.env.LOGTO_ENDPOINT;
        delete process.env.LOGTO_ADMIN_ENDPOINT;

        const running = existingFastRunning || await isServerRunning(workerPort);
        const currentConfig = getServerConfigHash(envTagsKey);
        const existingConfig = serverConfigMap.get(cid);
        const existingInstance = serverInstances.get(cid);

        // Check if we can reuse the server (only in fast-server-reuse mode)
        const canReuseServer = isFastModeReuse &&
          running &&
          existingInstance &&
          existingConfig &&
          configsMatch(currentConfig, existingConfig);

        // Reset the database to a clean state for every scenario. When the server keeps
        // running (reuse), preserve the startup-seeded collections (users/sessions/settings)
        // via soft clean; a fresh launch re-seeds them, so the whole DB can be dropped.
        const dbClearStart = performance.now();
        logger.info(canReuseServer
          ? `${modeLabel}: soft-cleaning DB (server stays up)`
          : `${modeLabel}: full reset enabled, dropping DB and baselines`);
        await clearDatabase(cid, true, Boolean(canReuseServer));
        timingLogger.info(`[timing] DB clear: ${Math.round(performance.now() - dbClearStart)}ms`);

        const currentWorkerIndex = getCurrentCid();

        // Define launchFreshInstance outside the if/else so it can be used by restart/start methods
        const launchFreshInstance = async (useProcessEnvAuth = false, noRetry = false) => {
          // By default, fast-server mode disables auth to avoid race conditions
          // But if test explicitly sets SYNGRISI_AUTH via "I set env variables", respect it
          const envOverrides: Record<string, string> = {
            SSO_ENABLED: 'false',
          };

          if (!useProcessEnvAuth) {
            // Default: explicitly disable auth to prevent race conditions with parallel workers
            envOverrides.SYNGRISI_AUTH = 'false';
          }
          // If useProcessEnvAuth is true, don't override - let process.env value be used

          const instance = await launchAppServer({
            cid,
            env: envOverrides,
            noRetry, // Pass noRetry to skip retries for validation tests
          });
          serverInstances.set(cid, instance);
          serverConfigMap.set(cid, getServerConfigHash(envTagsKey));
          lastKnownConfig = instance.config;
          fixtureValue.baseURL = instance.baseURL;
          fixtureValue.backendHost = instance.backendHost;
          fixtureValue.serverPort = instance.serverPort;
          fixtureValue.config = instance.config;
          fixtureValue.getBackendLogs = instance.getBackendLogs;
          fixtureValue.getFrontendLogs = instance.getFrontendLogs;
        };

        if (canReuseServer) {
          // Reuse existing server - just cleared the DB, server is still running
          logger.info(`Fast-server-reuse: reusing existing server on port ${workerPort}`);
          timingLogger.info(`[timing] Server reused (skipped restart)`);

          // Soft clean preserves vrsappsettings for the live server, so feature toggles set by
          // the previous scenario (AI provider, auto-cleanup) would leak into this one. Reset
          // them through the server's own API — it updates both the DB and the in-memory
          // settings cache (direct DB writes would be invisible to the cache for its 30s TTL).
          const settingsDefaults: Array<{ name: string; value: unknown; enabled: boolean }> = [
            { name: 'ai_triage_enabled', value: 'false', enabled: true },
            { name: 'ai_triage_provider', value: { type: 'openai', baseUrl: '', apiKey: '', model: '' }, enabled: true },
            { name: 'auto_remove_old_checks', value: { days: 365, lastRunAt: null }, enabled: false },
            { name: 'auto_remove_old_baselines', value: { days: 120, keepLast: 5, lastRunAt: null }, enabled: false },
            { name: 'auto_remove_old_logs', value: { days: 120, lastRunAt: null }, enabled: true },
          ];
          for (const setting of settingsDefaults) {
            try {
              const resp = await fetch(`${existingInstance.baseURL}/v1/settings/${setting.name}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ value: setting.value, enabled: setting.enabled }),
              });
              if (!resp.ok) logger.warn(`Failed to reset setting '${setting.name}': HTTP ${resp.status}`);
            } catch (e) {
              logger.warn(`Failed to reset setting '${setting.name}': ${String(e)}`);
            }
          }

          fixtureValue.baseURL = existingInstance.baseURL;
          fixtureValue.backendHost = existingInstance.backendHost;
          fixtureValue.serverPort = existingInstance.serverPort;
          fixtureValue.config = existingInstance.config;
          fixtureValue.getBackendLogs = existingInstance.getBackendLogs;
          fixtureValue.getFrontendLogs = existingInstance.getFrontendLogs;
        } else {
          // Need to start fresh server
          if (running) {
            const stopStart = performance.now();
            // In reuse mode the previous scenario's server is intentionally still running
            // (e.g. after a config-hash mismatch) — stop it explicitly, otherwise the
            // waitFor below would idle for the full 90s waiting on a server nobody stops.
            const staleInstance = serverInstances.get(cid);
            if (staleInstance) {
              logger.info(`${modeLabel}: stopping existing server on port ${workerPort} before relaunch`);
              await staleInstance.stop();
            } else {
              logger.info(`${modeLabel}: waiting for existing server on port ${workerPort} to stop (no pkill to avoid cross-kill)`);
            }
            await waitFor(() => isServerRunning(workerPort).then((r) => !r), {
              timeoutMs: 90000,
              description: `Server stop on port ${workerPort}`,
            });
            serverInstances.delete(cid);
            timingLogger.info(`[timing] Server stop wait: ${Math.round(performance.now() - stopStart)}ms`);
          }

          // Launch fresh instance
          await launchFreshInstance();
        }

        fixtureValue = {
          baseURL: fixtureValue.baseURL,
          backendHost: fixtureValue.backendHost,
          serverPort: fixtureValue.serverPort,
          config: fixtureValue.config,
          getBackendLogs: fixtureValue.getBackendLogs,
          getFrontendLogs: fixtureValue.getFrontendLogs,
          restart: async (force = false, noRetry = false) => {
            logger.info(`Fast mode restart: relaunching server on port ${workerPort}${noRetry ? ' (noRetry)' : ''}`);
            const currentInstance = serverInstances.get(cid);
            if (currentInstance) {
              await currentInstance.stop();
              serverInstances.delete(cid);
            } else if (currentWorkerIndex < 100) {
              stopServerProcess();
            }
            await waitFor(() => isServerRunning(workerPort).then((r) => !r), {
              timeoutMs: 90000,
              description: `Server stop on port ${workerPort}`,
            });
            // Use process.env values since test may have set them via "I set env variables"
            await launchFreshInstance(true, noRetry);
          },
          start: async () => {
            logger.info(`Fast mode: restarting server to apply latest env on port ${workerPort} (using process.env)`);
            const currentInstance = serverInstances.get(cid);
            if (currentInstance) {
              await currentInstance.stop();
              serverInstances.delete(cid);
            } else if (currentWorkerIndex < 100) {
              stopServerProcess();
            }
            await waitFor(() => isServerRunning(workerPort).then((r) => !r), {
              timeoutMs: 90000,
              description: `Server stop on port ${workerPort}`,
            });
            // Use process.env values since test may have set them via "I set env variables"
            await launchFreshInstance(true);
          },
          stop: async () => {
            logger.info(`Fast mode: stopping server on port ${workerPort}`);
            const currentInstance = serverInstances.get(cid);
            if (currentInstance) {
              await currentInstance.stop();
              serverInstances.delete(cid);
            } else if (currentWorkerIndex < 100) {
              stopServerProcess();
            }
            await waitFor(() => isServerRunning(workerPort).then((r) => !r), {
              timeoutMs: 45000,
              description: `Server stop on port ${workerPort}`,
            });
          },
        };

        serverFixtures.set(cid, fixtureValue);
      } else if (skipAppStart) {
        logger.info(`Skipping automatic app server launch (tag @no-app-start or skipAutoStart flag)`);
        fixtureValue = {
          baseURL: existingInstance?.baseURL || '',
          backendHost: existingInstance?.backendHost || env.E2E_BACKEND_HOST,
          serverPort: existingInstance?.serverPort || 0,
          config: existingInstance?.config || lastKnownConfig,
          getBackendLogs: existingInstance?.getBackendLogs || (() => 'App server not started'),
          getFrontendLogs: existingInstance?.getFrontendLogs || (() => ''),
          restart: async (force = false, noRetry = false) => {
            await startServer(force, noRetry);
          },
          start: async () => {
            await startServer();
          },
          startNoRetry: async () => {
            await startServerNoRetry();
          },
          stop: async () => {
            await stopServer();
          },
        };
        serverFixtures.set(cid, fixtureValue);
      } else if (existingInstance && reuseServerBetweenTests) {
        logger.info(`Reusing already running server on port ${existingInstance.serverPort}`);
        fixtureValue = {
          baseURL: existingInstance.baseURL,
          backendHost: existingInstance.backendHost,
          serverPort: existingInstance.serverPort,
          config: existingInstance.config,
          getBackendLogs: existingInstance.getBackendLogs,
          getFrontendLogs: existingInstance.getFrontendLogs,
          restart: async (force = false, noRetry = false) => {
            logger.info(`Restarting server...`);
            await startServer(force, noRetry);
          },
          start: async () => {
            logger.info(`Starting server...`);
            await startServer();
          },
          stop: async () => {
            await stopServer();
          },
        };
        serverFixtures.set(cid, fixtureValue);
      } else {
        fixtureValue = {
          baseURL: '',
          backendHost: env.E2E_BACKEND_HOST,
          serverPort: 0,
          config: lastKnownConfig,
          getBackendLogs: () => '',
          getFrontendLogs: () => '',
          restart: async (force = false, noRetry = false) => {
            logger.info(`Restarting server...`);
            await startServer(force, noRetry);
          },
          start: async () => {
            logger.info(`Starting server...`);
            await startServer();
          },
          startNoRetry: async () => {
            logger.info(`Starting server (no retry)...`);
            await startServerNoRetry();
          },
          stop: async () => {
            await stopServer();
          },
        };
        serverFixtures.set(cid, fixtureValue);
        await startServer();
      }

      const writeBackendLog = (text: string) => {
        try {
          const outputDir = testInfo.outputDir;
          ensureDirSync(outputDir);
          fs.writeFileSync(path.join(outputDir, 'backend-logs.txt'), text, { encoding: 'utf8' });
        } catch (err) {
          logger.warn(`Failed to write backend logs: ${String(err)}`);
        }
      };

      try {
        const fixtureValue = serverFixtures.get(cid)!;
        await use(fixtureValue);
      } finally {
        // Reset skipAutoStart flag after each test
        skipAutoStartMap.set(cid, false);
        // If E2E_DEBUG is enabled and test failed, pause before stopping the server
        if (env.E2E_DEBUG && (testInfo.status === 'failed' || testInfo.status === 'timedOut')) {
          const location = `${$uri || 'unknown'}`;
          const stepTitle = $step?.title || 'unknown';

          logger.warn(`E2E_DEBUG is enabled - server will remain running until you resume...`);
          logger.warn(`Press 'Resume' in the browser inspector to stop the server and continue.`);
          logger.error(`Test ${testInfo.status}!`);
          logger.error(`Scenario: ${testInfo.title}`);
          logger.error(`Step: ${stepTitle}`);
          logger.error(`Location: ${location}`);
          logger.error(`Feature file: ${testInfo.file}`);

          // Log the step where failure occurred
          if (testInfo.titlePath && testInfo.titlePath.length > 0) {
            logger.error(`Title path: ${testInfo.titlePath.join(' > ')}`);
          }

          // Log failure details
          if (testInfo.errors && testInfo.errors.length > 0) {
            logger.error('Failure reason:');
            testInfo.errors.forEach((error, index) => {
              logger.error(`Error ${index + 1}:`);
              if (error.message) {
                logger.error(error.message);
              }
              if (error.stack) {
                logger.error('Stack trace:');
                logger.error(error.stack);
              }
            });
          }
          await page.pause();
        }

        const runningInstance = serverInstances.get(cid);
        if (isFastMode && !isFastModeReuse) {
          // @fast-server: stop server and clean database after test
          logger.info(`Fast Mode: stopping server and cleaning database after test`);
          if (runningInstance) {
            await runningInstance.stop();
            serverInstances.delete(cid);
            serverFixtures.delete(cid);
          }
          await clearDatabase(cid, true, false);
        } else if (isFastModeReuse) {
          // @fast-server-reuse: keep server running, just log total fixture time
          const totalFixtureTime = Math.round(performance.now() - fixtureStart);
          timingLogger.info(`[timing] Total fixture time (fast-server-reuse): ${totalFixtureTime}ms`);
          // Server stays running, no cleanup needed
        } else if (runningInstance && !getSkipAutoStart() && !reuseServerBetweenTests) {
          logger.info(`Stopping server...`);
          await runningInstance.stop();
          serverInstances.delete(cid);
          serverFixtures.delete(cid);
          logger.info(`Server stopped`);
        }
        // Persist backend logs and exit info if available
        const logFixture = serverFixtures.get(cid);
        const backendLogs = logFixture?.getBackendLogs?.() || '';
        const exitInfo = logFixture?.exitInfo;
        if (backendLogs || exitInfo) {
          const meta = logFixture?.pid ? `[pid=${logFixture.pid} port=${logFixture.serverPort}]\n` : '';
          const logText = [
            meta,
            exitInfo ? `[exit] ${exitInfo.message}\n` : '',
            backendLogs,
          ].join('');
          writeBackendLog(logText);
        }
        // Restore initial process.env snapshot, removing any transient keys added by steps
        for (const key of Object.keys(process.env)) {
          if (!(key in originalEnv)) {
            delete process.env[key];
          }
        }
        Object.keys(originalEnv).forEach((key) => {
          const initial = originalEnv[key];
          if (initial === undefined) {
            delete process.env[key];
          } else {
            process.env[key] = initial;
          }
        });
      }
    },
    { scope: 'test' },  // Note: Cannot use 'worker' scope due to dependencies on test fixtures (page, $step, $uri)
  ],
});
