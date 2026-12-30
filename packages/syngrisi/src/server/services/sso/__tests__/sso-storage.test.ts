import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ObjectId } from '@mikro-orm/mongodb';

const baseMongoUri = process.env.SYNGRISI_MONGO_STORAGE_TEST_URI || process.env.SYNGRISI_SESSION_TEST_MONGO_URI;

interface StoredUserShape {
    _id: unknown;
    username: string;
    provider: string;
    providerId?: string;
}

function buildTempMongoUri(uri: string, dbName: string): string {
    const parsed = new URL(uri);
    parsed.pathname = `/${dbName}`;
    return parsed.toString();
}

test('SSO services and mongo-dump operate on visual.mongoDatabase() when mikro-mongo is active', async (t) => {
    if (!baseMongoUri) {
        t.skip('Set SYNGRISI_MONGO_STORAGE_TEST_URI or SYNGRISI_SESSION_TEST_MONGO_URI to run SSO storage tests');
        return;
    }

    const previousEnv = {
        SYNGRISI_VISUAL_DRIVER: process.env.SYNGRISI_VISUAL_DRIVER,
        SYNGRISI_TEST_MODE: process.env.SYNGRISI_TEST_MODE,
        SSO_AUTO_CREATE_USERS: process.env.SSO_AUTO_CREATE_USERS,
        SSO_ALLOW_ACCOUNT_LINKING: process.env.SSO_ALLOW_ACCOUNT_LINKING,
    };

    process.env.SYNGRISI_VISUAL_DRIVER = 'mikro-mongo';
    process.env.SYNGRISI_TEST_MODE = 'true';
    process.env.SSO_AUTO_CREATE_USERS = 'true';
    process.env.SSO_ALLOW_ACCOUNT_LINKING = 'true';

    const { default: mongoose } = await import('mongoose');
    const visualModule = await import('../../../lib/visual');
    const { User } = await import('../../../models');
    const { ssoUserService } = await import('../sso-user.service');
    const { accountLinkingService } = await import('../account-linking.service');
    const { writeCollectionDump, importCollectionDump, recreateIndexes } = await import('../../admin-data/mongo-dump');

    const dbName = `syngrisi_sso_storage_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const tempUri = buildTempMongoUri(baseMongoUri, dbName);

    t.after(async () => {
        try {
            const activeDb = visualModule.visual?.mongoDatabase();
            if (activeDb) {
                await activeDb.dropDatabase();
            }
        } finally {
            await visualModule.visual?.close();
            process.env.SYNGRISI_VISUAL_DRIVER = previousEnv.SYNGRISI_VISUAL_DRIVER;
            process.env.SYNGRISI_TEST_MODE = previousEnv.SYNGRISI_TEST_MODE;
            process.env.SSO_AUTO_CREATE_USERS = previousEnv.SSO_AUTO_CREATE_USERS;
            process.env.SSO_ALLOW_ACCOUNT_LINKING = previousEnv.SSO_ALLOW_ACCOUNT_LINKING;
        }
    });

    assert.equal(mongoose.connection.readyState, 0);

    await visualModule.openVisual(tempUri);
    const db = visualModule.visual?.mongoDatabase();
    assert.ok(db, 'Expected visual.mongoDatabase() to be active');
    if (!db) {
        return;
    }

    t.mock.method(User, 'findOne', () => assert.fail('Unexpected Mongoose User.findOne call'));
    t.mock.method(User, 'findById', () => assert.fail('Unexpected Mongoose User.findById call'));
    t.mock.method(User, 'findByIdAndUpdate', () => assert.fail('Unexpected Mongoose User.findByIdAndUpdate call'));
    const userPrototype = Object.getPrototypeOf(User.hydrate({})) as { save: () => Promise<unknown> };
    t.mock.method(userPrototype, 'save', () => assert.fail('Unexpected Mongoose User.prototype.save call'));

    // 1. Auto-create a new SSO user in visual.mongoDatabase()
    const createdResult = await ssoUserService.processUser(
        {
            id: 'oauth-alice-1',
            email: 'alice@example.com',
            emails: [{ value: 'alice@example.com' }],
            name: { givenName: 'Alice', familyName: 'Smith' },
        },
        'oauth',
    );
    assert.equal(createdResult.isNewUser, true);
    assert.equal(createdResult.wasLinked, false);
    const createdUser = createdResult.user as StoredUserShape;
    assert.equal(createdUser.username, 'alice@example.com');
    assert.equal(createdUser.provider, 'oauth');
    assert.equal(createdUser.providerId, 'oauth-alice-1');

    const storedCreated = await db.collection(User.collection.name).findOne({ username: 'alice@example.com' });
    assert.ok(storedCreated);
    if (!storedCreated) {
        return;
    }
    assert.equal(storedCreated.provider, 'oauth');
    assert.equal(storedCreated.providerId, 'oauth-alice-1');

    // 2. Repeat login finds the existing user by providerId
    const repeatResult = await ssoUserService.processUser(
        {
            id: 'oauth-alice-1',
            email: 'alice@example.com',
            name: { givenName: 'Alice', familyName: 'Smith' },
        },
        'oauth',
    );
    assert.equal(repeatResult.isNewUser, false);
    assert.equal(repeatResult.wasLinked, false);
    const repeatUser = repeatResult.user as StoredUserShape;
    assert.equal(String(repeatUser._id), String(storedCreated._id));

    const fetchedById = await ssoUserService.getUserById(String(storedCreated._id));
    assert.ok(fetchedById);
    assert.equal((fetchedById as StoredUserShape).username, 'alice@example.com');

    await ssoUserService.updateLastLogin(String(storedCreated._id));
    const afterLastLogin = await db.collection(User.collection.name).findOne({ _id: storedCreated._id });
    assert.ok(afterLastLogin?.lastLogin instanceof Date);

    // 3. Auto-link a pre-inserted local user with matching username
    const localUserId = new ObjectId();
    await db.collection(User.collection.name).insertOne({
        _id: localUserId,
        username: 'bob@example.com',
        firstName: 'Bob',
        lastName: 'Jones',
        role: 'user',
        provider: 'local',
        authSource: 'local',
        createdDate: new Date(),
    });

    const autoLinkedResult = await ssoUserService.processUser(
        {
            id: 'saml-bob-1',
            email: 'bob@example.com',
            name: { givenName: 'Bob', familyName: 'Jones' },
        },
        'saml',
    );
    assert.equal(autoLinkedResult.isNewUser, false);
    assert.equal(autoLinkedResult.wasLinked, true);
    const autoLinkedUser = autoLinkedResult.user as StoredUserShape;
    assert.equal(autoLinkedUser.provider, 'saml');
    assert.equal(autoLinkedUser.providerId, 'saml-bob-1');

    const storedLinked = await db.collection(User.collection.name).findOne({ _id: localUserId });
    assert.equal(storedLinked?.provider, 'saml');
    assert.equal(storedLinked?.providerId, 'saml-bob-1');

    // 4. Unlink and explicitly re-link via accountLinkingService
    const unlinkResult = await accountLinkingService.unlinkAccount(localUserId.toHexString());
    assert.equal(unlinkResult.success, true);
    assert.equal((unlinkResult.user as StoredUserShape | undefined)?.provider, 'local');

    const afterUnlink = await db.collection(User.collection.name).findOne({ _id: localUserId });
    assert.equal(afterUnlink?.provider, 'local');
    assert.equal(afterUnlink?.providerId, undefined);

    const linkResult = await accountLinkingService.linkAccount({
        userId: localUserId.toHexString(),
        provider: 'oauth',
        providerId: 'oauth-bob-2',
        email: 'bob@example.com',
    });
    assert.equal(linkResult.success, true);
    const relinkedUser = linkResult.user as StoredUserShape | undefined;
    assert.equal(relinkedUser?.provider, 'oauth');
    assert.equal(relinkedUser?.providerId, 'oauth-bob-2');

    const afterRelink = await db.collection(User.collection.name).findOne({ _id: localUserId });
    assert.equal(afterRelink?.provider, 'oauth');
    assert.equal(afterRelink?.providerId, 'oauth-bob-2');

    // 5. Verify writeCollectionDump, importCollectionDump, and recreateIndexes
    const sourceCollection = 'sso_dump_source';
    const targetCollection = 'sso_dump_target';
    await db.collection(sourceCollection).createIndex({ slug: 1 }, { unique: true, name: 'slug_unique' });
    await db.collection(sourceCollection).insertMany([
        { _id: new ObjectId(), slug: 'alpha', order: 1, createdAt: new Date('2026-01-01T00:00:00.000Z') },
        { _id: new ObjectId(), slug: 'beta', order: 2, createdAt: new Date('2026-01-02T00:00:00.000Z') },
    ]);
    const sourceIndexes = await db.collection(sourceCollection).indexes();

    const dumpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'syngrisi-sso-dump-'));
    t.after(async () => {
        await fsp.rm(dumpDir, { recursive: true, force: true });
    });
    const dumpPath = path.join(dumpDir, `${sourceCollection}.bson.gz`);

    const exportedCount = await writeCollectionDump(
        sourceCollection,
        dumpPath,
        () => undefined,
        async () => undefined,
    );
    assert.equal(exportedCount, 2);

    const importedCount = await importCollectionDump(
        targetCollection,
        dumpPath,
        () => undefined,
        async () => undefined,
    );
    assert.equal(importedCount, 2);

    await recreateIndexes(
        targetCollection,
        sourceIndexes.map((idx) => JSON.parse(JSON.stringify(idx)) as Record<string, unknown>),
    );

    const restoredDocs = await db.collection(targetCollection).find({}).sort({ order: 1 }).toArray();
    assert.equal(restoredDocs.length, 2);
    assert.equal(restoredDocs[0].slug, 'alpha');
    assert.equal(restoredDocs[1].slug, 'beta');
    assert.ok(restoredDocs[0].createdAt instanceof Date);

    const restoredIndexes = await db.collection(targetCollection).indexes();
    const slugIndex = restoredIndexes.find((idx) => idx.name === 'slug_unique');
    assert.ok(slugIndex);
    assert.equal(slugIndex?.unique, true);
});
