import express from 'express';
import helmet from 'helmet';
import compression from 'compression';
import fileUpload from 'express-fileupload';
import { cookieParser } from '@utils';
import { localDir, localRoutes } from './lib/localMode';
import { visual } from './lib/visual';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import passport from 'passport';
import { Strategy as LocalStrategy } from 'passport-local';
import path from 'path';
import log from '@logger';
import { config } from '@config';
import { baseDir } from '@lib/baseDir';
import routes from './routes/v1/index.route';
import authRoutes from './routes/ui/auth';
import adminRoutes from './routes/ui/admin';
import uiRoutes from './routes/ui';
import aiRoutes from './routes/ai.route';

import { compressionFilter, disableCors, apiLimiter, sdkVersionCheck } from './middlewares';
import { corsEmbedMiddleware } from './middlewares/corsEmbed';
import { User } from './models';
import { authenticatePrincipal, deserializePrincipal } from './services/principal.service';
import httpLoggerMiddleware from '@lib/httpLoggerWinston';
import errorHandler from './middlewares/errorHandler';
import { openAPIRouter } from './api-docs/openAPIRouter';
import { LogOpts } from '../types';
import { env } from './envConfig';
import { ensureLoggedInOrApiKeyOrShareToken } from './middlewares/ensureLogin/ensureLoggedIn';
import { scopeSnapshotsToShare } from './middlewares/scopeSnapshotsToShare';
import { initSSOStrategies } from './services/auth-sso.service';

const logMeta: LogOpts = { scope: 'app.ts', msgType: "Init" };

log.info('Init the application', logMeta);
const app = express();

if (env.NODE_ENV === 'production') {
    // TLS is typically terminated by a reverse proxy; trust X-Forwarded-Proto so
    // `secure` session cookies are issued over HTTPS-forwarded requests.
    app.set('trust proxy', 1);
}

log.info('\t- basic http conf', logMeta);

app.use(helmet(config.helmet));
if (localDir) app.use(localRoutes);
else app.use(disableCors);

app.use(compression({ filter: compressionFilter }));
// app.use(bodyParser.urlencoded({ extended: true }));

app.use(express.urlencoded({ extended: true }));

app.use(cookieParser());
app.use(fileUpload({
    useTempFiles: true,
    tempFileDir: path.join(config.tmpDir, 'uploads'),
    createParentPath: true,
    limits: { fileSize: Math.max(config.fileUploadMaxSize, config.adminDataUploadMaxSize) },
}));
app.use(express.json({ limit: config.jsonLimit }));
if (config.enableHttpLogger) app.use(httpLoggerMiddleware);

log.info('\t- authentication', logMeta);
// Session and Passport setup
const sessionDatabase = visual?.mongoDatabase();
if (!localDir) app.use(session({
    secret: config.storeSessionKey,
    resave: false,
    saveUninitialized: false,
    cookie: {
        secure: env.NODE_ENV === 'production',
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000,
    },
    store: MongoStore.create(sessionDatabase
        ? { client: sessionDatabase.client, dbName: sessionDatabase.databaseName }
        : { mongoUrl: config.connectionString }),
}));
app.use(passport.initialize());
if (!localDir) app.use(passport.session());
// passport-local-mongoose v9 returns async authenticate() - wrap it for passport-local callback API
const asyncAuthenticate = User.authenticate();
passport.use(new LocalStrategy({}, async (username, password, done) => {
    try {
        if (visual?.mongoDatabase()) {
            const result = await authenticatePrincipal(username, password);
            if (result.user) {
                done(null, result.user);
            } else {
                done(null, false, { message: result.message || 'Authentication failed' });
            }
            return;
        }
        const result = await asyncAuthenticate(username, password);
        if (result.user) {
            done(null, result.user);
        } else {
            done(null, false, { message: result.error?.message || 'Authentication failed' });
        }
    } catch (err) {
        done(err);
    }
}));
if (!localDir) initSSOStrategies(passport);

const legacySerialize = User.serializeUser() as (user: Express.User, done: (err: unknown, id?: unknown) => void) => void;
passport.serializeUser((user: Express.User, done: (err: unknown, id?: unknown) => void) => {
    if (visual?.mongoDatabase()) {
        done(null, (user as { username?: string })?.username);
        return;
    }
    legacySerialize(user, done);
});
passport.deserializeUser(deserializePrincipal);

// Credentialed CORS / CSRF / SameSite upgrade for Admin-configured origins (after session).
app.use(corsEmbedMiddleware);

log.info('\t- static files', logMeta);
app.use(
    '/snapshoots',
    ensureLoggedInOrApiKeyOrShareToken(),
    scopeSnapshotsToShare,
    express.static(config.defaultImagesPath)
);
app.use('/assets', express.static(path.join(baseDir, './mvc/views/react/assets'), {
    maxAge: '1y',
    immutable: true,
    setHeaders: (res) => {
        res.set('Access-Control-Allow-Origin', '*');
        res.set('Access-Control-Allow-Methods', 'GET');
        res.set('Access-Control-Allow-Headers', 'Content-Type');
    }
}));
app.use('/static', express.static(path.join(baseDir, './src/server/static/static')));

log.info('\t- routes', logMeta);
app.use('/v1', apiLimiter, sdkVersionCheck, routes);
app.use('/auth', authRoutes);
app.use('/admin', adminRoutes);
app.use('/ai', aiRoutes);
app.use('/', uiRoutes);

app.use('/swagger', openAPIRouter);

app.use(errorHandler());

export default app;
