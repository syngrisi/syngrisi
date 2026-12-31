## Syngrisi Environment Variables 

### Native Mode

1. `SYNGRISI_DB_URI`
   - Description: [Connection URI](https://www.mongodb.com/docs/manual/reference/connection-string/) for Mongo DB service
   - Default Value: `mongodb://127.0.0.1:27017/SyngrisiDb`

2. `SYNGRISI_IMAGES_PATH`
   - Description: Path to the folder for Syngrisi images, including screenshots and diffs.
   - Default Value: `./.snapshots-images/`

3. `SYNGRISI_DOM_SNAPSHOTS_PATH`
   - Description: Path to the folder for DOM snapshots used by Root Cause Analysis (RCA) feature. DOM snapshots are stored as compressed `.dom.gz` files.
   - Default Value: Uses `SYNGRISI_IMAGES_PATH` if not specified

4. `SYNGRISI_APP_PORT`
   - Description: TCP port for application server
   - Default Value: `3000`

5. `SYNGRISI_AUTH`
   - Description: Enables authentication
   - Default Value: `true`

6. `LOGLEVEL`
   - Description: Log level (`error` `warn`, `info`, `verbose`, `debug`, `silly`)
   - Default Value: `debug`

7. `SYNGRISI_PAGINATION_SIZE`
   - Description: Number of tests items on that return `/checks?page={page_num}` API
   - Default Value: `20`

8. `SYNGRISI_DISABLE_DEV_CORS`
   - Description: Disable CORS for vite dev server, only for dev and test purposes
   - Default Value: `-`

9. `SYNGRISI_COVERAGE`
   - Description: Enable coverage, if `true` generated coverage data to `./coverage`
   - Default Value: `-`

10. `SYNGRISI_RATE_LIMIT_WINDOW_MS`
   - Description: Window size for rate limiting in milliseconds
   - Default Value: `900000` (15 minutes)

11. `SYNGRISI_RATE_LIMIT_MAX`
    - Description: Maximum number of requests per window
    - Default Value: `50000`

12. `SYNGRISI_AUTH_RATE_LIMIT_WINDOW_MS`
    - Description: Window size for authentication rate limiting in milliseconds
    - Default Value: `900000` (15 minutes)

13. `SYNGRISI_AUTH_RATE_LIMIT_MAX`
    - Description: Maximum number of authentication requests per window
    - Default Value: `200`

14. `SYNGRISI_RCA`
    - Description: Enables Root Cause Analysis (RCA) feature. When enabled, the server accepts DOM snapshots and the UI displays the RCA panel.
    - Default Value: `false`
    - Note: To actually send DOM snapshots for RCA, set `SYNGRISI_DISABLE_DOM_DATA=false` (default is to skip DOM data).

15. `SYNGRISI_GITHUB_TOKEN`
    - Description: Personal/fine-grained GitHub access token with `repo:status` scope, used to report a run's outcome back to GitHub as a commit status. Never logged or persisted to the database.
    - Default Value: `-` (dormant, zero requests, until set together with `SYNGRISI_GITHUB_REPO` and a session's `commit` param)

16. `SYNGRISI_GITHUB_REPO`
    - Description: The `<owner>/<name>` GitHub repository to post commit statuses to.
    - Default Value: `-`

17. `SYNGRISI_PUBLIC_URL`
    - Description: Public base URL of this Syngrisi instance, used to build the `target_url` deep link on the GitHub commit status (points at the run's grid).
    - Default Value: `-`

18. `SYNGRISI_GITHUB_API_URL`
    - Description: Override for the GitHub API base URL (e.g. for GitHub Enterprise, or to point at a stub in tests).
    - Default Value: `https://api.github.com`

### Storage, Comparison & Webhook Controls

19. `SYNGRISI_LOCAL_DIR`
    - Description: Directory for single-user zero-DB local SQLite mode (`visual.sqlite`, `settings.sqlite`, and images stored together; binds to IPv4 loopback). Rejects explicit MongoDB and storage driver overrides.
    - Default Value: `-` (disabled)

20. `SYNGRISI_VISUAL_DRIVER`
    - Description: Storage driver for visual data (`mikro-mongo` or `mikro-sqlite`).
    - Default Value: `mikro-mongo`

21. `SYNGRISI_VISUAL_SQLITE_FILE`
    - Description: Absolute path to the SQLite file when `SYNGRISI_VISUAL_DRIVER=mikro-sqlite` (without `SYNGRISI_LOCAL_DIR`).
    - Default Value: `-`

22. `SYNGRISI_SETTINGS_DRIVER`
    - Description: Storage driver for settings data (`mikro-mongo` or `mikro-sqlite`).
    - Default Value: `mikro-mongo`

23. `SYNGRISI_SETTINGS_SQLITE_FILE`
    - Description: Absolute path to the SQLite file when `SYNGRISI_SETTINGS_DRIVER=mikro-sqlite` (without `SYNGRISI_LOCAL_DIR`).
    - Default Value: `-`

24. `SYNGRISI_DIFF_CONCURRENCY`
    - Description: Maximum number of concurrent image diff worker executions.
    - Default Value: `min(8, max(2, os.availableParallelism()))`

25. `SYNGRISI_DIFF_TIMEOUT_MS`
    - Description: Timeout in milliseconds for a single image diff operation (minimum `1000`).
    - Default Value: `60000`

26. `SYNGRISI_TX_MAX_RETRIES`
    - Description: Maximum retry attempts for transient write transaction conflicts in `VisualStore`.
    - Default Value: `20`

27. `SYNGRISI_ORPHAN_MIN_AGE_MS`
    - Description: Minimum age in milliseconds before an unreferenced image file is eligible for orphan-file cleanup.
    - Default Value: `60000`

28. `SYNGRISI_WEBHOOK_SSRF_PROTECTION`
    - Description: Enforce HTTPS-only webhook targets and block private, loopback, and link-local IP ranges. Keep `false` on trusted self-hosted networks where webhooks target localhost or internal HTTP services.
    - Default Value: `false`

29. `SYNGRISI_WEBHOOK_ALLOWED_HOSTS`
    - Description: Comma-separated hostname allowlist permitted to use plain HTTP and bypass private/loopback/link-local IP checks when `SYNGRISI_WEBHOOK_SSRF_PROTECTION=true`.
    - Default Value: `-`

### Docker Mode

The Compose database has no published host port. See [Pilot backup and restore](./RESTORE_PILOT.md) for setup and recovery.

1. `SYNGRISI_DOCKER_IMAGES_PATH`
   - Description: Host folder bind-mounted for Syngrisi images, including screenshots and diffs.
   - Default Value: `./baselines`

2. `SYNGRISI_DOCKER_PORT`
   - Description: Docker external Syngrisi App Server Port (host port)
   - Default Value: `5000`

3. `SYNGRISI_DOCKER_DB_AUTH_ARG`
   - Description: To enable mongo database authentication set it to `--auth` be sure that you create user for `SyngrisiDb` database and add appropriate values to connection string
   - Default Value: `--noauth`

4. `SYNGRISI_DOCKER_BACKUPS_PATH`
   - Description: Host Backup Folder path
   - Default Value: `./backups/`

5. `SYNGRISI_DOCKER_DB_PATH`
   - Description: Host Path to Syngrisi Database files
   - Default Value: `./data/db_data`

6. `SYNGRISI_DB_URI`
   - Description: [Connection URI](https://www.mongodb.com/docs/manual/reference/connection-string/) for Mongo DB service
   - Default Value: `mongodb://syngrisi-db/SyngrisiDb`

7. `SYNGRISI_IMAGES_PATH`
   - Description: Path to the folder for Syngrisi images, including screenshots and diffs.
   - Default Value: `./baselines/`

8. `SYNGRISI_AUTH`
   - Description: Enables application authentication
   - Default Value: `true`

9. `MONGODB_ROOT_USERNAME`
    - Description: Username for the Database Root user, that will be created at first Applications start
    - Default Value: -

10. `MONGODB_ROOT_PASSWORD`
    - Description: Password for the Database Root user, that will be created at first Applications start
    - Default Value: -

11. `SYNGRISI_TEST_MODE`
    - Description: Enables test admin user if equal `1`, used only for tests purposes
    - Default Value: `false`

12. `SYNGRISI_DISABLE_FIRST_RUN`
    - Description: Disable first run procedure, disabled if equal `1`, used only for tests purposes
    - Default Value: `false`

13. `SYNGRISI_SESSION_STORE_KEY`
    - Description: A Secret for session storage
    - Default Value: random generated

14. `SYNGRISI_HTTP_LOG`
    - Description: Enable HTTP logs, if `true` logging all HTTP request to `./logs/http.log` file
    - Default Value: `false`

15. `SYNGRISI_NPM_TAG`
    - Description: npm tag or version used during Docker build to install `@syngrisi/syngrisi` (e.g. `latest`, `2.3.0`)
    - Default Value: `latest`

16. `SYNGRISI_LOG_TO_DB`
    - Description: Persist application logs to the `vrslogs` collection so they appear on the **Admin → Logs** page. When `false`, logs go only to the console. Always disabled in test mode (`SYNGRISI_TEST_MODE=true`).
    - Default Value: `false`

### SSO (Single Sign-On) Configuration

SSO allows users to authenticate using external identity providers (OAuth2/Google or SAML).

**See Also:** [SSO Documentation](./sso/README.md) for detailed guides on architecture, integration, troubleshooting, and security.

**Important Security Note:** For security reasons, SSO secrets (client secret, certificates) must be configured via environment variables only. They cannot be set through the admin UI.

1. `SSO_ENABLED`
   - Description: Enable Single Sign-On authentication
   - Default Value: `false`

2. `SSO_PROTOCOL`
   - Description: SSO protocol to use (`oauth2` or `saml`). Required when SSO is enabled.
   - Default Value: - (empty, must be specified)

3. `SSO_CLIENT_ID`
   - Description: Client ID for OAuth2 authentication (e.g., Google OAuth)
   - Default Value: -

4. `SSO_CLIENT_SECRET`
   - Description: Client Secret for OAuth2 authentication. **Must be set via environment variable for security.**
   - Default Value: -

5. `SSO_ENTRY_POINT`
   - Description: URL of the Identity Provider (IdP) entry point for SAML
   - Default Value: -

6. `SSO_ISSUER`
   - Description: Entity ID/Issuer of the Identity Provider for SAML
   - Default Value: -

7. `SSO_CERT`
   - Description: Public certificate of the Identity Provider for SAML. **Must be set via environment variable for security.**
   - Default Value: -

8. `SSO_DEFAULT_ROLE`
   - Description: Default role assigned to new users created via SSO (`user`, `admin`, or `reviewer`)
   - Default Value: `reviewer`

9. `SSO_IDP_ISSUER`
   - Description: IdP Issuer for SAML (for issuer validation)
   - Default Value: -

10. `SSO_IDP_METADATA_URL`
    - Description: URL to fetch IdP metadata XML automatically. When set, Syngrisi will load SSO configuration (entry point, certificate) from the metadata URL instead of requiring manual configuration. Environment variables (`SSO_ENTRY_POINT`, `SSO_CERT`) take priority if set.
    - Default Value: -
    - Note: Requires `SSO_ISSUER` to be set. If the URL is unavailable at startup, falls back to environment variables.

11. `SSO_AUTO_CREATE_USERS`
    - Description: Automatically create users on successful SSO login
    - Default Value: `true`

12. `SSO_ALLOW_ACCOUNT_LINKING`
    - Description: Link SSO login to existing local account with same email
    - Default Value: `true`

#### OAuth2 Specific Variables

12. `SSO_AUTHORIZATION_URL`
    - Description: OAuth2 authorization endpoint URL (e.g., `https://idp.example.com/oauth/authorize`)
    - Default Value: -

13. `SSO_TOKEN_URL`
    - Description: OAuth2 token endpoint URL (e.g., `https://idp.example.com/oauth/token`)
    - Default Value: -

14. `SSO_USERINFO_URL`
    - Description: OAuth2 userinfo endpoint URL (e.g., `https://idp.example.com/oauth/userinfo`)
    - Default Value: -

15. `SSO_CALLBACK_URL`
    - Description: OAuth2 callback URL path
    - Default Value: `/v1/auth/sso/oauth/callback`

#### OAuth2 (Google) Setup Example

```bash
export SSO_ENABLED=true
export SSO_PROTOCOL=oauth2
export SSO_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
export SSO_CLIENT_SECRET=your-google-client-secret
```

#### SAML Setup Example

```bash
export SSO_ENABLED=true
export SSO_PROTOCOL=saml
export SSO_ENTRY_POINT=https://idp.example.com/sso/saml
export SSO_ISSUER=https://idp.example.com
export SSO_CERT="-----BEGIN CERTIFICATE-----
MIICpDCCAYwCCQD...
-----END CERTIFICATE-----"
```
