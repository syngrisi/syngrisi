#!/usr/bin/env node
import { join } from 'node:path';
import { acquireLocalLock } from './lib/localLock';
import { localDir } from './lib/localMode';
import v8 from 'v8';
import { config } from '@config';
import log from '@logger';
import { colors } from '@utils/colors';
import { openMongoStorage, closeMongoStorage } from './lib/mongoStorage';
import { createTempDir, createBasicUsers, createInitialSettings, createTestsUsers } from '@lib/startup';
import { autoCleanupSchedulers } from '@lib/schedulers/autoCleanupSchedulers';
import { triageScheduler } from '@lib/schedulers/triageScheduler';
import { changeSigScheduler } from '@lib/schedulers/changeSigScheduler';
import { runMigrations } from '@lib/migrations';
import { env } from '@env';
import { errMsg } from './utils';
import { appSettings } from '@settings';
import { openVisual, visual } from './lib/visual';
import { openSettings } from './lib/AppSettings/openSettings';
import { initPlugins } from './plugins';
import { adminDataJobService } from './services';

const logMeta = { scope: 'entrypoint' };
const visualUsesSqlite = env.SYNGRISI_VISUAL_DRIVER === 'mikro-sqlite';
const cleanupSchedulers = visualUsesSqlite ? [autoCleanupSchedulers.logs] : Object.values(autoCleanupSchedulers);

async function start() {
    const release = localDir ? await acquireLocalLock(localDir) : undefined;
    if (!localDir) {
        log.info('Connect to database', logMeta);
        await openMongoStorage(config.connectionString);
    }
    log.debug('run init jobs', logMeta);
    const settings = await openSettings({
        driver: localDir ? 'mikro-sqlite' : env.SYNGRISI_SETTINGS_DRIVER,
        mongoUri: config.connectionString,
        sqliteFile: localDir ? join(localDir, 'settings.sqlite') : env.SYNGRISI_SETTINGS_SQLITE_FILE,
        testMode: Boolean(localDir) || env.SYNGRISI_TEST_MODE,
    });
    await appSettings.init(settings.store);
    if (!localDir) await runMigrations();
    await openVisual(config.connectionString);
    if (visual?.mongoDatabase()) {
        await closeMongoStorage();
    }
    createTempDir();
    if (!localDir) await createBasicUsers();
    await createInitialSettings();
    if (localDir) {
        if (await appSettings.isAuthEnabled()) throw Error('Local SQLite mode requires guest access');
    } else {
        if (config.testMode) await createTestsUsers();
        await adminDataJobService.initialize();
        log.info('Initializing plugin system', logMeta);
        await initPlugins();
    }

    const onListening = () => {
        log.info(
            colors.green(`Syngrisi version: ${colors.blue((config.version))} started at http://${config.host}:${config.port}`),
            logMeta
        );
        log.info(
            colors.whiteBright('Press <Ctrl+C> to exit'), logMeta
        );
        if (!localDir) {
            // Skip schedulers in test mode unless explicitly enabled
            if (!config.testMode || env.SYNGRISI_ENABLE_SCHEDULERS_IN_TEST_MODE) {
                if (visualUsesSqlite) {
                    log.warn('Check and baseline auto-cleanup require MongoDB visual storage', logMeta);
                }
                cleanupSchedulers.forEach(scheduler => scheduler.start());
            } else {
                log.debug('Skipping auto-cleanup schedulers in test mode', logMeta);
            }
            // Triage scheduler self-gates on isTriageEnabled(), so it is safe to always run.
            triageScheduler.start();
        }
        // Change-similarity scheduler self-gates on the SYNGRISI_CHANGE_SIM env flag.
        changeSigScheduler.start();
    };
    // Build the session middleware after the selected MongoDB client is available.
    const { default: app } = await import('./app');
    const server = localDir ? app.listen(config.port, '127.0.0.1', onListening) : app.listen(config.port, onListening);

    // exit events
    const onCloseSignal = () => {
        log.info('sigint received, shutting down');
        cleanupSchedulers.forEach(scheduler => scheduler.stop());
        triageScheduler.stop();
        changeSigScheduler.stop();
        if (config.codeCoverage && env.SYNGRISI_V8_COVERAGE_ON_EXIT) {
            log.info('take coverage');
            v8.takeCoverage();
            v8.stopCoverage();
        }
        server.close(async () => {
            await visual?.close();
            await settings.close();
            await closeMongoStorage();
            await release?.();
            log.info('server closed 👋');
            process.exit();
        });
        setTimeout(() => process.exit(1), 10000).unref(); // Force shutdown after 10s
    };

    process.on('SIGINT', onCloseSignal);
    process.on('SIGTERM', onCloseSignal);
}

start().catch(err => {
    log.error(`Server startup failed: ${errMsg(err)} `);
    process.exit(1);
});
