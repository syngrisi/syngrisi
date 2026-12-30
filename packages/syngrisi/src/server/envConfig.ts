import { cleanEnv, host, num, port, str, bool } from 'envalid';
import crypto from 'crypto';
import path from 'path';

import dotenv from 'dotenv';
dotenv.config({ quiet: true });

if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = 'production';
}

export const env = cleanEnv(process.env, {
    NODE_ENV: str({ choices: ['development', 'production', 'test'] }),
    SYNGRISI_LOCAL_DIR: str({ default: '' }),
    SYNGRISI_VISUAL_DRIVER: str({ choices: ['mongoose', 'mikro-mongo', 'mikro-sqlite'], default: 'mongoose' }),
    SYNGRISI_VISUAL_SQLITE_FILE: str({ default: '' }),
    SYNGRISI_SETTINGS_DRIVER: str({ choices: ['mongoose', 'mikro-mongo', 'mikro-sqlite'], default: 'mongoose' }),
    SYNGRISI_SETTINGS_SQLITE_FILE: str({ default: '' }),
    SYNGRISI_DB_URI: str({ default: 'mongodb://127.0.0.1:27017/SyngrisiDb' }),
    SYNGRISI_APP_PORT: port({ default: 3000 }),
    SYNGRISI_IMAGES_PATH: str({ default: path.join(process.cwd(), './.snapshots-images') }),
    SYNGRISI_DOM_SNAPSHOTS_PATH: str({ default: '' }),  // If empty, uses SYNGRISI_IMAGES_PATH
    SYNGRISI_TMP_DIR: str({ default: path.join(process.cwd(), '.tmp') }),
    SYNGRISI_ADMIN_DATA_JOBS_PATH: str({ default: path.join(process.cwd(), '.tmp', 'admin-data-jobs') }),
    SYNGRISI_ADMIN_DATA_JOBS_TTL_MS: num({ default: 24 * 60 * 60 * 1000 }),
    SYNGRISI_ADMIN_DATA_MAX_CONCURRENT_JOBS: num({ default: 1 }),
    SYNGRISI_ADMIN_DATA_UPLOAD_MAX_SIZE_MB: num({ default: 10240 }),
    SYNGRISI_HTTP_LOG: bool({ default: false }),
    SYNGRISI_COVERAGE: bool({ default: false }),

    SYNGRISI_HOSTNAME: host({ default: 'localhost' }),

    SYNGRISI_AUTH: bool({ default: true }),
    SYNGRISI_TEST_MODE: bool({ default: false }),
    SYNGRISI_DISABLE_FIRST_RUN: bool({ default: false }),

    MONGODB_ROOT_USERNAME: str({ default: '' }),
    MONGODB_ROOT_PASSWORD: str({ default: '' }),
    LOGLEVEL: str({ choices: ['error', 'warn', 'info', 'verbose', 'debug', 'silly'], default: 'debug' }),
    // Legacy tests expect 20 rows per page; keep default aligned for e2e
    SYNGRISI_PAGINATION_SIZE: num({ default: 20 }),
    SYNGRISI_DISABLE_DEV_CORS: bool({ default: true, devDefault: true }),
    SYNGRISI_SESSION_STORE_KEY: str({ default: crypto.randomBytes(64).toString('hex') }),
    SYNGRISI_LOG_LEVEL: str({ default: 'debug' }),
    SYNGRISI_DISABLE_LOGS: bool({ default: false }),
    SYNGRISI_LOG_TO_DB: bool({ default: false }), // persist logs to the `vrslogs` collection (Admin → Logs); off by default
    SYNGRISI_AUTO_REMOVE_CHECKS_POLL_INTERVAL_MS: num({ default: 10 * 60 * 1000 }), // 10 minutes
    SYNGRISI_AUTO_REMOVE_CHECKS_MIN_INTERVAL_MS: num({ default: 24 * 60 * 60 * 1000 }),
    SYNGRISI_ENABLE_SCHEDULERS_IN_TEST_MODE: bool({ default: false }),

    // Note: SYNGRISI_RCA is intentionally NOT declared here. It is read directly
    // from process.env in services/rca.config.ts (only 'true'/'false' are
    // meaningful; anything else falls back to the persistent `rca_enabled`
    // setting). Declaring it as a strict envalid bool would crash the server on
    // an empty string (e.g. `SYNGRISI_RCA=` in docker-compose).

    // Change-similarity ("same change at other resolutions"): off by default
    SYNGRISI_CHANGE_SIM: bool({ default: false }),
    SYNGRISI_CHANGE_SIM_POLL_INTERVAL_MS: num({ default: 30 * 1000 }),
    SYNGRISI_CHANGE_SIM_BATCH_SIZE: num({ default: 20 }),

    // trunk features
    SYNGRISI_TRUNK_FEATURE_AI_SEVERITY: bool({ default: false }),
    SYNGRISI_AI_KEY: str({ default: '' }),
    OPENAI_API_BASE_URL: str({ default: 'https://api.openai.com/v1' }),
    OPENAI_API_KEY: str({ default: '' }),
    // AI Triage
    SYNGRISI_AI_TRIAGE_POLL_INTERVAL_MS: num({ default: 30 * 1000 }),
    SYNGRISI_AI_TRIAGE_BATCH_SIZE: num({ default: 10 }),
    SYNGRISI_AI_TRIAGE_MAX_ATTEMPTS: num({ default: 3 }), // give up and stamp a failed verdict after this many attempts
    SYNGRISI_V8_COVERAGE_ON_EXIT: bool({ default: false }),

    // Rate Limiting
    SYNGRISI_RATE_LIMIT_WINDOW_MS: num({ default: 15 * 60 * 1000 }), // 15 minutes
    SYNGRISI_RATE_LIMIT_MAX: num({ default: 50000 }),
    SYNGRISI_AUTH_RATE_LIMIT_WINDOW_MS: num({ default: 15 * 60 * 1000 }), // 15 minutes
    SYNGRISI_AUTH_RATE_LIMIT_MAX: num({ default: 200 }),
    // Mongo tuneables for tests/CI flake reduction
    SYNGRISI_MONGO_SOCKET_TIMEOUT_MS: num({ default: 60_000 }),
    SYNGRISI_MONGO_MAX_POOL_SIZE: num({ default: 20 }),
    SYNGRISI_MONGO_MIN_POOL_SIZE: num({ default: 2 }),
    SYNGRISI_MONGO_MAX_IDLE_TIME_MS: num({ default: 30_000 }),
    SYNGRISI_MONGO_WAIT_QUEUE_TIMEOUT_MS: num({ default: 30_000 }),
    SYNGRISI_MONGO_SERVER_SELECTION_TIMEOUT_MS: num({ default: 10_000 }),
    SYNGRISI_MONGO_CONNECT_TIMEOUT_MS: num({ default: 30_000 }),

    // SSO Configuration
    SSO_ENABLED: bool({ default: false }),
    SSO_PROTOCOL: str({ choices: ['', 'oauth2', 'saml'], default: '' }),
    SSO_CLIENT_ID: str({ default: '' }),
    SSO_CLIENT_SECRET: str({ default: '' }),
    SSO_AUTHORIZATION_URL: str({ default: '' }),
    SSO_TOKEN_URL: str({ default: '' }),
    SSO_USERINFO_URL: str({ default: '' }),
    SSO_CALLBACK_URL: str({ default: '/v1/auth/sso/oauth/callback' }),
    // SAML specific
    SSO_ENTRY_POINT: str({ default: '' }),
    SSO_ISSUER: str({ default: '' }),
    SSO_CERT: str({ default: '' }),
    SSO_IDP_ISSUER: str({ default: '' }),
    SSO_IDP_METADATA_URL: str({ default: '' }), // URL to fetch IdP metadata XML (alternative to manual SSO_ENTRY_POINT/SSO_CERT)
    // SAML signature verification. Signed responses AND assertions are required by
    // default. Set to true ONLY for a legacy IdP that cannot sign — this disables a
    // core SAML security control (auth bypass risk). Emits a startup warning when on.
    SSO_SAML_ALLOW_UNSIGNED: bool({ default: false }),
    // SSO user settings
    SSO_DEFAULT_ROLE: str({ choices: ['', 'user', 'admin', 'reviewer'], default: 'reviewer' }),
    SSO_AUTO_CREATE_USERS: bool({ default: true }),
    SSO_ALLOW_ACCOUNT_LINKING: bool({ default: true }),

    // Plugin System
    SYNGRISI_PLUGINS_ENABLED: str({ default: '' }),  // Comma-separated list of enabled plugins
    SYNGRISI_PLUGINS_DIR: str({ default: '' }),       // Directory for external plugins

    // Okta Auth Plugin
    // Deprecated: Use SYNGRISI_PLUGIN_JWT_AUTH_* variables instead
    OKTA_JWKS_URL: str({ default: '' }),
    OKTA_ISSUER: str({ default: '' }),
    OKTA_SERVICE_USER_ROLE: str({ default: '' }),
    OKTA_AUTH_HEADER: str({ default: '' }),

    // Custom Check Validator Plugin
    CHECK_MISMATCH_THRESHOLD: str({ default: '0' }),  // Mismatch % below which checks pass
    CHECK_VALIDATOR_SCRIPT: str({ default: '' }),     // Path to custom validation script

    // GitHub commit-status integration: reports a run's outcome back to the commit as a status check.
    // Dormant (zero requests) unless SYNGRISI_GITHUB_TOKEN, SYNGRISI_GITHUB_REPO and the run's commit are all present.
    SYNGRISI_GITHUB_TOKEN: str({ default: '' }),          // Personal/fine-grained access token with `repo:status` scope
    SYNGRISI_GITHUB_REPO: str({ default: '' }),           // '<owner>/<name>'
    SYNGRISI_PUBLIC_URL: str({ default: '' }),            // Public base URL used as the status target_url
    SYNGRISI_GITHUB_API_URL: str({ default: 'https://api.github.com' }), // Override for self-hosted GitHub Enterprise / tests

    // Webhook SSRF guard. OFF by default: Syngrisi is self-hosted and webhooks
    // to localhost / internal http services are a legitimate, long-supported use
    // case. Set to true on internet-exposed deployments to enforce https-only +
    // reject private/loopback/link-local targets (with SYNGRISI_WEBHOOK_ALLOWED_HOSTS
    // as the escape hatch).
    SYNGRISI_WEBHOOK_SSRF_PROTECTION: bool({ default: false }),
    // Comma-separated hostname allowlist that may use plain http and skip the
    // private/loopback/link-local IP-range rejection when SSRF protection is on.
    SYNGRISI_WEBHOOK_ALLOWED_HOSTS: str({ default: '' }),
});
