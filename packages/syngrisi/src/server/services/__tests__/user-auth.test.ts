import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import mongoose from 'mongoose';
import testUsers from '../../../seeds/testUsers.json';
import { hashUserPassword, verifyUserPassword } from '../../lib/userPassword';
import { hashSync } from '../../utils/hash';

const mongoUri = process.env.SYNGRISI_MONGO_STORAGE_TEST_URI || process.env.SYNGRISI_USER_DETAILS_TEST_MONGO_URI;

test('PBKDF2 password hashing and verification match passport-local-mongoose seed hashes', async () => {
    const testUser = testUsers.find(user => user.username === 'Test');
    assert.ok(testUser, 'Expected Test user in seeds/testUsers.json');

    assert.equal(await verifyUserPassword('123456aA-', testUser.password, testUser.salt), true);
    assert.equal(await verifyUserPassword('wrong-password', testUser.password, testUser.salt), false);
    assert.equal(await verifyUserPassword('', testUser.password, testUser.salt), false);
    assert.equal(await verifyUserPassword('123456aA-', undefined, testUser.salt), false);
    assert.equal(await verifyUserPassword('123456aA-', testUser.password, undefined), false);

    const { salt, password } = await hashUserPassword('SecretPass123!');
    assert.equal(salt.length, 64);
    assert.equal(password.length, 1024);
    assert.equal(await verifyUserPassword('SecretPass123!', password, salt), true);
    assert.equal(await verifyUserPassword('OtherPass123!', password, salt), false);
    await assert.rejects(hashUserPassword(''), /Password/);
});

test('User seeding, authentication, API keys, and CRUD run through MikroORM Mongo without Mongoose', async (t) => {
    if (!mongoUri) {
        return t.skip('Set SYNGRISI_MONGO_STORAGE_TEST_URI or SYNGRISI_USER_DETAILS_TEST_MONGO_URI to a temporary loopback MongoDB');
    }
    const uri = new URL(mongoUri);
    assert.equal(uri.protocol, 'mongodb:');
    const dbName = 'SyngrisiUserAuthTest_' + randomUUID();
    uri.pathname = '/' + dbName;

    process.env.SYNGRISI_LOCAL_DIR = '';
    process.env.SYNGRISI_TEST_MODE = 'true';
    process.env.SYNGRISI_AUTH = 'true';
    process.env.SYNGRISI_VISUAL_DRIVER = 'mikro-mongo';
    process.env.SYNGRISI_DISABLE_LOGS = 'true';

    const store = await import('../../lib/visual');
    const { default: User } = await import('../../models/User.model');
    const { appSettings } = await import('../../lib/AppSettings');
    const { createBasicUsers } = await import('../../lib/startup/createBasicUsers');
    const { createTestsUsers } = await import('../../lib/startup/createTestsUsers');
    const { authenticatePrincipal, findPrincipalByApiKey } = await import('../principal.service');
    const { changePasswordFirstRun, changeUserPassword, generateApiKey } = await import('../auth.service');
    const { createUser, getUserById, getUserByUsername, updateUserById } = await import('../user.service');

    if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
    }
    assert.equal(mongoose.connection.readyState, 0);

    await store.openVisual(uri.href);
    const db = store.visual?.mongoDatabase();
    assert.ok(db, 'Expected active MikroORM Mongo database');

    t.after(async () => {
        try {
            await store.visual?.mongoDatabase()?.dropDatabase();
        } finally {
            await store.visual?.close();
        }
    });

    t.mock.method(User, 'findOne', () => assert.fail('Unexpected Mongoose User.findOne'));
    t.mock.method(User, 'findById', () => assert.fail('Unexpected Mongoose User.findById'));
    t.mock.method(User, 'updateOne', () => assert.fail('Unexpected Mongoose User.updateOne'));
    t.mock.method(User.prototype, 'save', () => assert.fail('Unexpected Mongoose User.prototype.save'));

    let firstRun = true;
    t.mock.method(appSettings, 'isAuthEnabled', (async () => true) as typeof appSettings.isAuthEnabled);
    t.mock.method(appSettings, 'isFirstRun', (async () => firstRun) as typeof appSettings.isFirstRun);
    t.mock.method(appSettings, 'get', (async (name: string) => ({ name, value: String(firstRun) })) as unknown as typeof appSettings.get);
    t.mock.method(appSettings, 'set', (async (name: string, value: unknown) => {
        if (name === 'first_run') {
            firstRun = Boolean(value);
        }
    }) as typeof appSettings.set);

    // Startup user seeding
    await createBasicUsers();
    await createBasicUsers();
    await createTestsUsers();

    const usersCollection = db.collection(User.collection.name);
    const adminRow = await usersCollection.findOne({ username: 'Administrator' });
    const guestRow = await usersCollection.findOne({ username: 'Guest' });
    assert.ok(adminRow);
    assert.ok(guestRow);

    const seededTestAuth = await authenticatePrincipal('Test', '123456aA-');
    assert.ok(seededTestAuth.user);
    assert.equal(seededTestAuth.user.username, 'Test');
    assert.equal(seededTestAuth.user.role, 'admin');

    // First-run Administrator password change
    await changePasswordFirstRun('AdminFirstRun1!');
    assert.equal(firstRun, false);
    const adminFirstAuth = await authenticatePrincipal('Administrator', 'AdminFirstRun1!');
    assert.ok(adminFirstAuth.user);
    assert.equal(adminFirstAuth.user.username, 'Administrator');

    const badAdminAuth = await authenticatePrincipal('Administrator', 'wrong-pass');
    assert.equal(badAdminAuth.user, null);
    assert.equal(badAdminAuth.message, 'Password or username is incorrect');

    await assert.rejects(changePasswordFirstRun('AdminSecondRun1!'), /forbidden/);

    // Authenticated password change
    await assert.rejects(changeUserPassword('missing-user', 'a', 'b'), /user is not logged in/);
    await assert.rejects(
        changeUserPassword('Administrator', 'wrong-current', 'AdminNext2!'),
        /Password or username is incorrect/,
    );
    await changeUserPassword('Administrator', 'AdminFirstRun1!', 'AdminNext2!');
    assert.equal((await authenticatePrincipal('Administrator', 'AdminFirstRun1!')).user, null);
    assert.equal((await authenticatePrincipal('Administrator', 'AdminNext2!')).user?.username, 'Administrator');

    // API key generation and lookup
    const rawApiKey = await generateApiKey('Test');
    assert.ok(rawApiKey.length > 0);
    const apiPrincipal = await findPrincipalByApiKey(hashSync(rawApiKey));
    assert.ok(apiPrincipal);
    assert.equal(apiPrincipal.username, 'Test');
    assert.equal(await findPrincipalByApiKey('nonexistent-api-key-hash'), null);
    await assert.rejects(generateApiKey('missing-user'), /cannot find the user/);

    // User creation and duplicate username guard
    const created = await createUser({
        username: 'alice@example.com',
        firstName: 'Alice',
        lastName: 'Smith',
        role: 'reviewer',
        password: 'AliceInit1!',
    });
    assert.ok(created);
    assert.equal(created.username, 'alice@example.com');
    assert.equal(created.role, 'reviewer');
    const createdId = String(created.id);
    assert.ok(createdId.length > 0);

    assert.equal((await authenticatePrincipal('alice@example.com', 'AliceInit1!')).user?.username, 'alice@example.com');

    await assert.rejects(
        createUser({
            username: 'alice@example.com',
            firstName: 'Duplicate',
            lastName: 'User',
            role: 'user',
            password: 'DupPassword1!',
        }),
        { statusCode: 400, message: 'Email already taken' },
    );

    const fetchedById = await getUserById(createdId);
    assert.ok(fetchedById);
    assert.equal(fetchedById.username, 'alice@example.com');

    const fetchedByUsername = await getUserByUsername('alice@example.com');
    assert.ok(fetchedByUsername);
    assert.equal(fetchedByUsername.username, 'alice@example.com');
    assert.equal(fetchedByUsername.password, undefined);
    assert.equal('salt' in fetchedByUsername ? fetchedByUsername.salt : undefined, undefined);

    // Username rename + password change via updateUserById
    await assert.rejects(
        updateUserById(createdId, { username: 'Test' }),
        { statusCode: 400, message: 'Email already taken' },
    );

    const updated = await updateUserById(createdId, {
        username: 'alice.renamed@example.com',
        firstName: 'Alicia',
        password: 'AliceUpdated2!',
    });
    assert.equal(updated.username, 'alice.renamed@example.com');
    assert.equal(updated.firstName, 'Alicia');

    assert.equal((await authenticatePrincipal('alice@example.com', 'AliceUpdated2!')).user, null);
    assert.equal((await authenticatePrincipal('alice.renamed@example.com', 'AliceInit1!')).user, null);
    assert.equal(
        (await authenticatePrincipal('alice.renamed@example.com', 'AliceUpdated2!')).user?.username,
        'alice.renamed@example.com',
    );
    assert.equal(mongoose.connection.readyState, 0);
});
