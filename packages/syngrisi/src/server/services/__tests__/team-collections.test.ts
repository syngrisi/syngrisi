import { test } from 'node:test';
import assert from 'node:assert/strict';

const stubMongooseMethod = (
    target: object,
    methodName: string,
    restorers: Array<() => void>,
): void => {
    const original: unknown = Reflect.get(target, methodName);
    Reflect.set(target, methodName, () => {
        assert.fail(`Mongoose fallback must not be used in mikro-mongo mode (${methodName})`);
    });
    restorers.push(() => {
        Reflect.set(target, methodName, original);
    });
};

test('team collection services execute against visual.mongoDatabase() in mikro-mongo mode', async (t) => {
    const baseUri = process.env.SYNGRISI_MONGO_STORAGE_TEST_URI || process.env.SYNGRISI_SESSION_TEST_MONGO_URI;
    if (!baseUri) {
        t.skip('SYNGRISI_MONGO_STORAGE_TEST_URI / SYNGRISI_SESSION_TEST_MONGO_URI is not set');
        return;
    }

    const parsedUri = new URL(baseUri);
    assert.equal(parsedUri.hostname, '127.0.0.1', 'Test MongoDB URI must target 127.0.0.1');
    parsedUri.pathname = `/syngrisi_team_test_${process.pid}_${Date.now()}`;
    const testDbUri = parsedUri.toString();

    const prevDriver = process.env.SYNGRISI_VISUAL_DRIVER;
    const prevTestMode = process.env.SYNGRISI_TEST_MODE;
    process.env.SYNGRISI_VISUAL_DRIVER = 'mikro-mongo';
    process.env.SYNGRISI_TEST_MODE = 'true';

    const envKeys = [
        'SYNGRISI_TEST_PLUGIN_DBKEY',
        'SYNGRISI_TEST_PLUGIN_ENVKEY',
        'SYNGRISI_TEST_PLUGIN_BOOLENVKEY',
        'SYNGRISI_TEST_PLUGIN_DEFAULTKEY',
    ] as const;
    const prevPluginEnv = new Map<string, string | undefined>(
        envKeys.map(key => [key, process.env[key]]),
    );

    const restorers: Array<() => void> = [];
    const originalFetch = globalThis.fetch;

    const mongoose = (await import('mongoose')).default;
    if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
    }
    assert.equal(mongoose.connection.readyState, 0);

    const { ObjectId } = await import('bson');
    const visualModule = await import('../../lib/visual');
    const { Check, ShareToken, Webhook, PluginSettings, Log } = await import('@models');
    const shareService = await import('../share.service');
    const { webhookService } = await import('../webhook.service');
    const pluginSettingsService = await import('../plugin-settings.service');
    const logsService = await import('../logs.service');

    t.after(async () => {
        globalThis.fetch = originalFetch;
        for (const restore of restorers.reverse()) {
            restore();
        }
        for (const key of envKeys) {
            const value = prevPluginEnv.get(key);
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
        if (prevDriver === undefined) delete process.env.SYNGRISI_VISUAL_DRIVER;
        else process.env.SYNGRISI_VISUAL_DRIVER = prevDriver;
        if (prevTestMode === undefined) delete process.env.SYNGRISI_TEST_MODE;
        else process.env.SYNGRISI_TEST_MODE = prevTestMode;

        try {
            const db = visualModule.visual?.mongoDatabase();
            if (db) {
                await db.dropDatabase();
            }
        } finally {
            if (visualModule.visual) {
                await visualModule.visual.close();
            }
        }
    });

    await visualModule.openVisual(testDbUri);
    const db = visualModule.visual?.mongoDatabase();
    assert.ok(db, 'Expected visual.mongoDatabase() to be initialized');

    stubMongooseMethod(ShareToken, 'create', restorers);
    stubMongooseMethod(ShareToken, 'findOne', restorers);
    stubMongooseMethod(ShareToken, 'find', restorers);
    stubMongooseMethod(ShareToken, 'findByIdAndUpdate', restorers);
    stubMongooseMethod(ShareToken, 'updateMany', restorers);

    stubMongooseMethod(Webhook, 'create', restorers);
    stubMongooseMethod(Webhook, 'find', restorers);
    stubMongooseMethod(Webhook, 'paginate', restorers);
    stubMongooseMethod(Webhook, 'findByIdAndUpdate', restorers);
    stubMongooseMethod(Webhook, 'findByIdAndDelete', restorers);

    stubMongooseMethod(PluginSettings, 'find', restorers);
    stubMongooseMethod(PluginSettings, 'findOne', restorers);
    stubMongooseMethod(PluginSettings, 'getEffectiveConfig', restorers);
    stubMongooseMethod(PluginSettings, 'upsertSettings', restorers);
    stubMongooseMethod(PluginSettings, 'updateOne', restorers);
    stubMongooseMethod(PluginSettings, 'create', restorers);

    stubMongooseMethod(Log, 'create', restorers);
    stubMongooseMethod(Log, 'insertMany', restorers);
    stubMongooseMethod(Log, 'paginate', restorers);
    stubMongooseMethod(Log, 'distinct', restorers);

    // 1. share.service
    const checkId = new ObjectId();
    const userId = new ObjectId();
    await visualModule.visual!.insert(Check, {
        _id: checkId,
        name: 'Team collection share check',
        test: new ObjectId(),
        suite: new ObjectId(),
        app: new ObjectId(),
        run: new ObjectId(),
        branch: 'main',
        os: 'macOS',
        browserName: 'chrome',
        browserVersion: '120',
        viewport: '1280x720',
        status: ['new'],
        creatorId: userId,
        creatorUsername: 'tester',
    });

    const actor = { _id: userId, username: 'tester' };
    const createdShare = await shareService.createShareToken(checkId.toHexString(), actor);
    assert.ok(createdShare.token);
    assert.match(createdShare.shareTokenId, /^[a-f0-9]{24}$/);
    assert.ok(createdShare.shareUrl.includes(`checkId=${checkId.toHexString()}`));

    const validated = await shareService.validateShareToken(checkId.toHexString(), createdShare.token);
    assert.ok(validated);
    assert.equal(String(validated._id), createdShare.shareTokenId);
    assert.equal('id' in validated ? validated.id : String(validated._id), createdShare.shareTokenId);
    assert.equal(await shareService.validateShareToken('not-an-object-id', createdShare.token), null);

    const foundShare = await shareService.findShareToken(createdShare.token);
    assert.ok(foundShare);
    assert.equal('id' in foundShare ? foundShare.id : String(foundShare._id), createdShare.shareTokenId);

    const activeTokens = await shareService.getShareTokensForCheck(checkId.toHexString());
    assert.equal(activeTokens.length, 1);
    assert.equal('id' in activeTokens[0] ? activeTokens[0].id : String(activeTokens[0]._id), createdShare.shareTokenId);
    assert.deepEqual(await shareService.getShareTokensForCheck('not-an-object-id'), []);

    await shareService.revokeShareToken(createdShare.shareTokenId, actor);
    assert.equal(await shareService.validateShareToken(checkId.toHexString(), createdShare.token), null);
    assert.equal((await shareService.getShareTokensForCheck(checkId.toHexString())).length, 0);
    await assert.rejects(
        () => shareService.revokeShareToken('not-an-object-id', actor),
        /Share token not found/,
    );

    const secondShare = await shareService.createShareToken(checkId.toHexString(), actor);
    const thirdShare = await shareService.createShareToken(checkId.toHexString(), actor);
    assert.ok(secondShare.token !== thirdShare.token);
    const revokedCount = await shareService.revokeAllTokensForCheck(checkId.toHexString(), actor);
    assert.equal(revokedCount, 2);
    assert.equal((await shareService.getShareTokensForCheck(checkId.toHexString())).length, 0);

    // 2. webhook.service
    const webhookUrl = 'https://93.184.216.34/hook';
    const createdWebhook = await webhookService.createWebhook({
        url: webhookUrl,
        events: ['check.created'],
        secret: 's3cr3t',
        enabled: true,
    });
    const createdWebhookJson = createdWebhook.toJSON();
    assert.equal(createdWebhookJson.url, webhookUrl);
    assert.equal(createdWebhookJson.secret, 's3cr3t');
    const createdWebhookId = String('id' in createdWebhookJson ? createdWebhookJson.id : createdWebhook._id);
    assert.match(createdWebhookId, /^[a-f0-9]{24}$/);

    const webhookPage = await webhookService.getWebhooks({}, { page: 1, limit: 10, sortBy: 'createdDate:desc' });
    assert.equal(webhookPage.totalResults, 1);
    const firstPageWebhookJson = webhookPage.results[0].toJSON();
    assert.equal(String('id' in firstPageWebhookJson ? firstPageWebhookJson.id : webhookPage.results[0]._id), createdWebhookId);

    const updatedWebhook = await webhookService.updateWebhook(createdWebhookId, {
        events: ['check.created', 'check.updated'],
        enabled: true,
    });
    assert.deepEqual(updatedWebhook.toJSON().events, ['check.created', 'check.updated']);

    const fetchCalls: Array<{ url: string; method?: string; body?: string }> = [];
    globalThis.fetch = async (input, init) => {
        fetchCalls.push({
            url: typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url,
            method: init?.method,
            body: typeof init?.body === 'string' ? init.body : undefined,
        });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
    };

    await webhookService.triggerWebhooks('check.updated', { checkId: checkId.toHexString() });
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, webhookUrl);
    assert.equal(fetchCalls[0].method, 'POST');
    assert.ok(fetchCalls[0].body?.includes('check.updated'));

    const removedWebhook = await webhookService.removeWebhook(createdWebhookId);
    const removedWebhookJson = removedWebhook.toJSON();
    assert.equal(String('id' in removedWebhookJson ? removedWebhookJson.id : removedWebhook._id), createdWebhookId);
    assert.equal((await webhookService.getWebhooks({}, {})).totalResults, 0);
    await assert.rejects(
        () => webhookService.updateWebhook('not-an-object-id', { enabled: false }),
        /cannot find webhook with id/,
    );
    await assert.rejects(
        () => webhookService.removeWebhook('not-an-object-id'),
        /cannot find webhook with id/,
    );

    // 3. plugin-settings.service
    process.env.SYNGRISI_TEST_PLUGIN_DBKEY = 'from-env';
    process.env.SYNGRISI_TEST_PLUGIN_ENVKEY = '42';
    process.env.SYNGRISI_TEST_PLUGIN_BOOLENVKEY = 'true';
    delete process.env.SYNGRISI_TEST_PLUGIN_DEFAULTKEY;

    const upsertedSettings = await pluginSettingsService.upsertSettings('test-plugin', {
        displayName: 'Test Plugin',
        enabled: true,
        settings: { dbKey: 'from-db' },
        settingsSchema: [
            {
                key: 'dbKey',
                label: 'DB Key',
                type: 'string',
                defaultValue: 'from-default',
                envVariable: 'SYNGRISI_TEST_PLUGIN_DBKEY',
            },
            {
                key: 'envKey',
                label: 'Env Key',
                type: 'number',
                defaultValue: 10,
                envVariable: 'SYNGRISI_TEST_PLUGIN_ENVKEY',
            },
            {
                key: 'boolEnvKey',
                label: 'Bool Env Key',
                type: 'boolean',
                defaultValue: false,
                envVariable: 'SYNGRISI_TEST_PLUGIN_BOOLENVKEY',
            },
            {
                key: 'defaultKey',
                label: 'Default Key',
                type: 'string',
                defaultValue: 'from-default',
                envVariable: 'SYNGRISI_TEST_PLUGIN_DEFAULTKEY',
            },
        ],
    });
    assert.equal(upsertedSettings.pluginName, 'test-plugin');
    assert.equal(upsertedSettings.enabled, true);
    assert.match(String('id' in upsertedSettings ? upsertedSettings.id : upsertedSettings._id), /^[a-f0-9]{24}$/);

    const allSettings = await pluginSettingsService.find({ pluginName: 'test-plugin' });
    assert.equal(allSettings.length, 1);
    const oneSetting = await pluginSettingsService.findOne({ pluginName: 'test-plugin' });
    assert.ok(oneSetting);
    assert.equal(oneSetting.pluginName, 'test-plugin');

    const effective = await pluginSettingsService.getEffectiveConfig('test-plugin');
    assert.equal(effective.enabled, true);
    assert.deepEqual(effective.config.dbKey, { value: 'from-db', source: 'db' });
    assert.deepEqual(effective.config.envKey, { value: 42, source: 'env' });
    assert.deepEqual(effective.config.boolEnvKey, { value: true, source: 'env' });
    assert.deepEqual(effective.config.defaultKey, { value: 'from-default', source: 'default' });

    await pluginSettingsService.updateOne(
        { pluginName: 'test-plugin' },
        { $set: { description: 'Updated plugin description' } },
    );
    const updatedSetting = await pluginSettingsService.findOne({ pluginName: 'test-plugin' });
    assert.equal(updatedSetting?.description, 'Updated plugin description');

    // 4. logs.service
    const singleLogRes = await logsService.createLogs({
        message: 'first log',
        level: 'info',
        user: 'alice',
        scope: 'auth',
        msgType: 'LOGIN',
    });
    assert.deepEqual(singleLogRes, { message: 'success' });

    const manyLogsRes = await logsService.createManyLogs([
        { message: 'second log', level: 'warn', user: 'bob', scope: 'check', msgType: 'CREATE' },
        { message: 'third log', level: 'error', user: 'carol', scope: 'check', msgType: 'FAIL' },
    ]);
    assert.deepEqual(manyLogsRes, { message: 'success', count: 2 });

    const filteredLogs = await logsService.queryLogs(
        { level: 'warn' },
        { page: 1, limit: 10, sortBy: 'timestamp:desc' },
    );
    assert.equal(filteredLogs.totalResults, 1);
    assert.equal(Reflect.get(filteredLogs.results[0], 'message'), 'second log');
    assert.match(String(Reflect.get(filteredLogs.results[0], 'id')), /^[a-f0-9]{24}$/);

    const pagedLogs = await logsService.queryLogs(
        {},
        { page: 1, limit: 2, sortBy: 'timestamp:asc' },
    );
    assert.equal(pagedLogs.totalResults, 3);
    assert.equal(pagedLogs.totalPages, 2);
    assert.equal(pagedLogs.results.length, 2);

    const levels = await logsService.distinct('level');
    assert.deepEqual(new Set(levels), new Set(['info', 'warn', 'error']));
});
