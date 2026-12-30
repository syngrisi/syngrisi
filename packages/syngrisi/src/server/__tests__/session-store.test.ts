import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import express from 'express';
import session from 'express-session';
import MongoStore from 'connect-mongo';

test('MikroORM Mongo reuses its client and keeps Passport sessions compatible with the URL-based store', async t => {
    const mongoUri = process.env.SYNGRISI_SESSION_TEST_MONGO_URI;
    if (!mongoUri) return t.skip('Set SYNGRISI_SESSION_TEST_MONGO_URI to a temporary loopback MongoDB');
    const uri = new URL(mongoUri);
    assert.equal(uri.protocol, 'mongodb:');
    assert.equal(uri.hostname, '127.0.0.1');
    uri.pathname = '/SyngrisiSessionTest_' + randomUUID();
    process.env.NODE_ENV = 'test';
    process.env.SYNGRISI_DB_URI = uri.href;
    process.env.SYNGRISI_LOCAL_DIR = '';
    process.env.SYNGRISI_TEST_MODE = 'true';
    process.env.SYNGRISI_AUTH = 'true';
    process.env.SYNGRISI_VISUAL_DRIVER = 'mikro-mongo';
    process.env.SYNGRISI_DISABLE_LOGS = 'true';
    process.env.SSO_ENABLED = 'false';

    const { config } = await import('../config');
    const { appSettings } = await import('../lib/AppSettings');
    const { default: User } = await import('../models/User.model');
    const visualModule = await import('../lib/visual');
    const legacyStore = MongoStore.create({ mongoUrl: uri.href });
    const servers: ReturnType<express.Express['listen']>[] = [];
    t.after(async () => {
        try {
            await Promise.all(servers.map(server => new Promise<void>((resolve, reject) => {
                server.close(error => error ? reject(error) : resolve());
            })));
            if (User.db.readyState === 1) await User.db.dropDatabase();
        } finally {
            await Promise.all([legacyStore.close(), visualModule.visual?.close(), User.db.close()]);
        }
    });

    const listen = async (app: express.Express) => {
        const server = app.listen(0, '127.0.0.1');
        servers.push(server);
        await once(server, 'listening');
        const address = server.address();
        assert(address && typeof address === 'object');
        return `http://127.0.0.1:${address.port}`;
    };

    await User.db.openUri(uri.href);
    await appSettings.init();
    const username = 'session-user';
    const password = 'session-test-password';
    const user = new User({ username, firstName: 'Test', lastName: 'User', role: 'user' });
    await user.setPassword(password);
    await user.save();

    const legacyApp = express();
    legacyApp.use(session({
        secret: config.storeSessionKey,
        store: legacyStore,
        resave: false,
        saveUninitialized: false,
        cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 },
    }));
    legacyApp.get('/', (req, res) => {
        Object.assign(req.session, { passport: { user: username } });
        res.json({ sid: req.sessionID });
    });
    const legacyResponse = await fetch(await listen(legacyApp));
    assert.equal(legacyResponse.status, 200);
    const legacyCookie = legacyResponse.headers.get('set-cookie')?.split(';')[0];
    assert(legacyCookie);
    const { sid } = await legacyResponse.json() as { sid: string };
    const collection = await legacyStore.collectionP;
    const stored = await collection.findOne({ _id: sid });
    assert.equal(typeof stored?.session, 'string');
    assert(stored?.expires instanceof Date);
    assert((await collection.indexes()).some(index => index.key.expires === 1 && index.expireAfterSeconds === 0));

    await visualModule.openVisual(uri.href);
    const database = visualModule.visual?.mongoDatabase();
    assert(database);
    const { ssoTokenStore } = await import('../services/sso/token-store');
    t.after(() => ssoTokenStore.destroy());
    const createStore = t.mock.method(MongoStore, 'create');
    const { default: app } = await import('../app');
    t.after(async () => {
        for (const call of createStore.mock.calls) {
            if (call.arguments[0].mongoUrl) await call.result?.close();
        }
    });
    assert.equal(createStore.mock.callCount(), 1);
    const [storeOptions] = createStore.mock.calls[0].arguments;
    assert.equal(storeOptions.client, database.client);
    assert.equal(storeOptions.dbName, database.databaseName);
    assert.equal(storeOptions.mongoUrl, undefined);
    const baseUrl = await listen(app);
    const currentUser = (cookie: string) => fetch(`${baseUrl}/v1/users/current`, { headers: { cookie }, redirect: 'manual' });

    // A request touches the TTL while resolving the user from the stored username.
    const shortenedExpiry = new Date(Date.now() + 60_000);
    await collection.updateOne({ _id: sid }, { $set: { expires: shortenedExpiry } });
    const restored = await currentUser(legacyCookie);
    assert.equal(restored.status, 200);
    assert.equal((await restored.json() as { username: string }).username, username);
    const touched = await collection.findOne({ _id: sid });
    assert(touched?.expires && touched.expires > shortenedExpiry);

    await User.updateOne({ _id: user._id }, { $set: { role: 'reviewer' } });
    const updated = await currentUser(legacyCookie);
    assert.equal(updated.status, 200);
    assert.equal((await updated.json() as { role: string }).role, 'reviewer');

    const logout = await fetch(`${baseUrl}/v1/auth/logout`, { headers: { cookie: legacyCookie } });
    assert.equal(logout.status, 200);
    assert.equal(await collection.findOne({ _id: sid }), null);
    const signedOut = await currentUser(legacyCookie);
    assert.notEqual(signedOut.status, 200);

    const login = await fetch(`${baseUrl}/v1/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password }),
    });
    assert.equal(login.status, 200);
    const loginCookie = login.headers.get('set-cookie');
    assert(loginCookie);
    assert.match(loginCookie, /HttpOnly; SameSite=Lax/);
    const [newSessionId] = decodeURIComponent(loginCookie.split(';')[0]).slice('connect.sid=s:'.length).split('.');
    const legacyRead = await new Promise<session.SessionData | null | undefined>((resolve, reject) => {
        legacyStore.get(newSessionId, (error, data) => error ? reject(error) : resolve(data));
    });
    assert.deepEqual(legacyRead && Reflect.get(legacyRead, 'passport'), { user: username });
});
