# Docker Compose pilot backup and restore

Run the commands from the directory containing `docker-compose.yml`. This runbook assumes the bundled MongoDB service and the default database name `SyngrisiDb`. If your pilot uses a different database name, substitute it in both database commands and in the application URI.

## Configure the pilot

- Keep `SYNGRISI_AUTH=true` and `SYNGRISI_TEST_MODE=false`. For a new deployment, leave `SYNGRISI_DISABLE_FIRST_RUN=false`, restrict access to the app while you finish setup, and set the Administrator password through the first-run UI.
- Generate a unique `SYNGRISI_SESSION_STORE_KEY` and store it with the deployment secrets. Keep the same key across restarts.
- MongoDB is reachable on the Compose network as `syngrisi-db:27017`. Compose publishes no MongoDB port on the host.
- Enable MongoDB authentication separately with `SYNGRISI_DOCKER_DB_AUTH_ARG=--auth`. For an empty data directory, set `MONGODB_ROOT_USERNAME` and `MONGODB_ROOT_PASSWORD` before starting MongoDB. The image creates the root user in `admin` during initialization. For an existing data directory, verify that an administrator already exists and can sign in before switching to `--auth`. Changing the initialization variables does not create or reset users in an existing database.
- Use a dedicated application user with `readWrite` on `SyngrisiDb`. Connect within the Compose network and point `SYNGRISI_DB_URI` to `mongodb://<app-user>:<url-encoded-password>@syngrisi-db:27017/SyngrisiDb?authSource=SyngrisiDb`. Provision that user on the restore target as well. The dumps below cover application data, including Syngrisi accounts, and exclude MongoDB administrator and application-user credentials.

For a new authenticated database, start `syngrisi-db` and open an administrator shell. Enter the MongoDB administrator password when prompted.

```sh
docker compose exec syngrisi-db sh -ec '
  exec mongosh SyngrisiDb --authenticationDatabase admin --username "$MONGO_INITDB_ROOT_USERNAME"
'
```

At the MongoDB prompt, create the app user and enter its password when prompted. Use that username and password in `SYNGRISI_DB_URI`.

```javascript
db.createUser({ user: 'syngrisi', pwd: passwordPrompt(), roles: ['readWrite'] })
```

## Back up the database and screenshots together

Stop the app and pause any other writers for the whole backup so that database records and files describe the same state. The default screenshot host path is `./baselines`. If you customized `SYNGRISI_DOCKER_IMAGES_PATH`, set `images` below to its resolved host path. Store the deployment settings and secrets separately and record the deployed Syngrisi and MongoDB versions with each backup.

```sh
umask 077
images=./baselines
backup=$(mktemp -d "$PWD/syngrisi-backup.XXXXXXXX")
docker compose stop syngrisi-app

docker compose exec -T syngrisi-db sh -ec '
  exec mongodump --db SyngrisiDb --archive --gzip \
    --authenticationDatabase admin --username "$MONGO_INITDB_ROOT_USERNAME" \
    --password "$MONGO_INITDB_ROOT_PASSWORD"
' > "$backup/database.archive.gz" &&
tar -C "$images" -czf "$backup/images.tar.gz" . &&
gzip -t "$backup/database.archive.gz" &&
tar -tzf "$backup/images.tar.gz" >/dev/null &&
printf 'Backup ready in %s\n' "$backup"
```

These commands use the MongoDB administrator credentials in the database container. For an existing database, ensure those variables match the actual administrator credentials before running the commands. Once the backup succeeds, retain both archives together in protected storage and restart the app with `docker compose start syngrisi-app`. If the backup fails, discard the incomplete backup and resolve the error before retrying.

The MongoDB archive works with `mongorestore`. Syngrisi's interactive `tasks:backup` and `tasks:restore` use a separate database archive format.

## Restore to an isolated target

1. Use a separate pilot host with the same Syngrisi and MongoDB versions, a fresh MongoDB data directory, and an empty screenshot directory. The Compose file uses fixed container names, so different Compose project names alone do not isolate two copies on the same host. Set the target deployment configuration and secrets before starting the database. Keep the app stopped until both restores finish.
2. Copy both archives from the same trusted backup. Set `backup` to that directory and `images` to the target's screenshot host path (default `./baselines`). Check the archives before importing.

   ```sh
   gzip -t "$backup/database.archive.gz"
   tar -tzf "$backup/images.tar.gz" >/dev/null
   docker compose up -d --wait syngrisi-db
   ```

3. Restore into the empty database and screenshot directory. If a command fails, keep the app stopped. Retry on a fresh target, since either restore can leave partial data.

   ```sh
   docker compose exec -T syngrisi-db sh -ec '
     exec mongorestore --archive --gzip --nsInclude "SyngrisiDb.*" --stopOnError \
       --authenticationDatabase admin --username "$MONGO_INITDB_ROOT_USERNAME" \
       --password "$MONGO_INITDB_ROOT_PASSWORD"
   ' < "$backup/database.archive.gz" &&
   mkdir -p "$images" &&
   tar -C "$images" -xzf "$backup/images.tar.gz"
   ```

4. Provision the target application user and run `docker compose up -d syngrisi-app`. Sign in with a restored Syngrisi account, compare a known run and check with the source, and open their screenshots and diff. Verify that an unauthenticated session cannot write checks. Record the backup time, elapsed restore time, and the checks performed before routing any traffic to the target.
