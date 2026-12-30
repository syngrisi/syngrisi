#!/usr/bin/env node
import app from './app';
import v8 from 'v8';
import { config } from '@config';
import log from '@logger';
import { colors } from '@utils/colors';
import connectDB from '@lib/connectDb';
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
import mongoose from 'mongoose';
import { initPlugins } from './plugins';
import { adminDataJobService } from './services';

const logMeta = { scope: 'entrypoint' };

log.info('Connect to database', logMeta);

connectDB().then(async () => {
    log.debug('run init jobs', logMeta);
    const settings = await openSettings({
        driver: env.SYNGRISI_SETTINGS_DRIVER,
        mongoUri: config.connectionString,
        dbName: mongoose.connection.name,
        sqliteFile: env.SYNGRISI_SETTINGS_SQLITE_FILE,
        testMode: env.SYNGRISI_TEST_MODE,
    });
    await appSettings.init(settings.store);
    await runMigrations();
    await openVisual(config.connectionString);
    createTempDir();
    await createBasicUsers();
    await createInitialSettings();
    if (config.testMode) await createTestsUsers();
    await adminDataJobService.initialize();

    // Initialize plugin system
    log.info('Initializing plugin system', logMeta);
    await initPlugins();

    const server = app.listen(config.port, () => {
        log.info(
            colors.green(`Syngrisi version: ${colors.blue((config.version))} started at http://${config.host}:${config.port}`),
            logMeta
        );
        log.info(
            colors.whiteBright('Press <Ctrl+C> to exit'), logMeta
        );
        // Skip schedulers in test mode unless explicitly enabled
        if (!config.testMode || env.SYNGRISI_ENABLE_SCHEDULERS_IN_TEST_MODE) {
            autoCleanupSchedulers.checks.start();
            autoCleanupSchedulers.logs.start();
            autoCleanupSchedulers.baselines.start();
        } else {
            log.debug('Skipping auto-cleanup schedulers in test mode', logMeta);
        }
        // Triage scheduler self-gates on isTriageEnabled(), so it is safe to always run.
        triageScheduler.start();
        // Change-similarity scheduler self-gates on the SYNGRISI_CHANGE_SIM env flag.
        changeSigScheduler.start();
    });


    // exit events
    const onCloseSignal = () => {
        log.info('sigint received, shutting down');
        if (!config.testMode || env.SYNGRISI_ENABLE_SCHEDULERS_IN_TEST_MODE) {
            autoCleanupSchedulers.checks.stop();
            autoCleanupSchedulers.logs.stop();
            autoCleanupSchedulers.baselines.stop();
        }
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
            log.info('server closed 👋');
            process.exit();
        });
        setTimeout(() => process.exit(1), 10000).unref(); // Force shutdown after 10s
    };

    process.on('SIGINT', onCloseSignal);
    process.on('SIGTERM', onCloseSignal);
}).catch(err => {
    log.error(`Server startup failed: ${errMsg(err)} `);
    process.exit(1);
});
