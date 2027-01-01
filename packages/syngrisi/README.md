# Syngrisi: Visual Testing Platform <a name="about"></a>

Syngrisi is an open-source visual regression testing platform designed to facilitate automated visual testing. It seamlessly integrates with both new and
existing test automation kits, providing an API for automated solutions and a user-friendly UI for reviewing and
managing visual test data.

**🧠 New — AI Triage (beta):** a vision-LLM classifies every failed check (intended change / likely bug / noise) with a confidence score, so you review verdicts instead of a wall of red diffs. Fully self-hosted — point it at a local model via Ollama and screenshots never leave your infrastructure. See [AI_TRIAGE.md](AI_TRIAGE.md).

## Try with a Single-Click

To quickly preview the project without setting it up locally, click the 'Open in Gitpod' button. Gitpod will automatically set up an environment, install the [Syngrisi Cucumber Boilerplate Project](https://github.com/syngrisi/syngrisi-cucumber-boilerplate), and launch the Syngrisi instance for you.

[![Open in Gitpod](https://gitpod.io/button/open-in-gitpod.svg)](https://gitpod.io/#https://github.com/syngrisi/syngrisi-cucumber-boilerplate)

## System Prerequisites <a name="prerequisites"></a>

There are two modes in which Syngrisi can be run:

- **Native Mode:** Utilize Node.js to run Syngrisi directly on your operating system for local execution.
- **Container Mode:** Utilizing Docker and Docker Compose, this mode is more apt for production environments.

### Native Mode

- [NodeJS](https://nodejs.org/en/download/) `v22.19.0` or above.
- [MongoDB Community Edition](https://docs.mongodb.com/manual/administration/install-community/) `8.0` or above (7.0 is also supported) — required for shared/team Native Mode. For single-user local evaluation without MongoDB, run zero-DB SQLite mode via `yarn start:local` (`SYNGRISI_LOCAL_DIR`).

### Container Mode

- [Docker + Docker Compose](https://docs.docker.com/engine/install/)

## Quick Start

<https://user-images.githubusercontent.com/23633060/225095007-39ee0a29-61c1-4f46-99ab-1af67052accb.mp4>

> [!TIP]
> If you want to try Syngrisi for the first time, you can use [boilerplate projects](#boilerplates); they are installed easily and quickly and allow you to evaluate the basic capabilities of the tool.

### Native Mode Installation

To install Syngrisi in the current folder:

```bash
npm init sy@latest
```

To install to a specific folder:

```bash
npm init sy@latest <path_to_syngrisi>
```

For more details on setup customization, refer to the [create-sy](../create-sy) package documentation.

> [!IMPORTANT]
> Ensure that MongoDB is running before starting Syngrisi in **native** mode.

To run the server, execute:

```shell script
npx sy
```

### Experimental single-user server

From a built source checkout, run `corepack yarn --cwd packages/syngrisi start:local` and open [Review Queue](http://127.0.0.1:3000/review-queue). This mode uses SQLite, writes to `packages/syngrisi/.syngrisi-local/` and binds only to IPv4 loopback. It supports visual checks, review, acceptance, recomparison, RCA DOM diffs and AI Match similarity. It has one guest user. Keep it on a trusted local machine. Team authentication, sharing, plugins, background tasks and administration require the normal server.

For a custom folder, start the built server with `SYNGRISI_LOCAL_DIR=/absolute/path node dist/server/server.js` from this package. Use a dedicated directory. Keep the SQLite files and images together, separate from the Git baselines used by Quick Start. Local mode rejects explicit MongoDB and storage overrides.

### Local backup and recovery

From this package with Node 22.19 or 24.19, stop the local server first. Use new directories outside the source for both destinations. Keep backups private because they contain settings, screenshots and captured DOM.

```sh
node dist/server/lib/localBackup.js check .syngrisi-local
node dist/server/lib/localBackup.js backup .syngrisi-local ../local-backup
node dist/server/lib/localBackup.js verify ../local-backup
node dist/server/lib/localBackup.js restore ../local-backup ../local-restored
SYNGRISI_LOCAL_DIR=../local-restored node dist/server/server.js
```

The server and offline tools share a directory lock. After a crash, leave SQLite journals in place. The tool recovers transactions in a temporary copy. It checks SQLite integrity, media references and SHA-256 checksums of backup files. Missing or invalid references block backup and restore. Unreferenced files are reported and preserved. The `check` command exits with 2 for reference issues or orphan files and 1 on operational errors. Open the restored Review Queue and verify an accepted baseline before switching directories.

### Storage boundaries for maintenance

Use the local backup tool above for single-user mode. The MongoDB backup and restore tools cannot capture a SQLite database. The server rejects MongoDB backup and restore jobs when either settings or visual data are in SQLite.

With the test-only `mikro-sqlite` visual driver, the MongoDB cleanup tools cannot see which images are in use. The server disables scheduled cleanup of checks and baselines and returns HTTP 501 for incompatible maintenance requests. Log cleanup remains available. Keep the same storage environment when invoking standalone maintenance tools and never point a MongoDB cleanup job at a SQLite image directory.

### Container Mode Installation

In addition to running the application natively, it can also be launched in a Docker container using a Docker Compose
file. To download and execute Docker and Docker Compose files for Syngrisi, follow these steps:

```bash
# Check if docker-compose is installed
command -v docker compose >/dev/null 2>&1 || { echo >&2 "docker-compose is required; please install it and run this command again."; exit 1; }

# Create the project folder
mkdir my_new_syngrisi_project && cd my_new_syngrisi_project

# Download Docker and Docker Compose files
curl -LO https://raw.githubusercontent.com/syngrisi/syngrisi/main/packages/syngrisi/syngrisi-app.dockerfile
curl -LO https://raw.githubusercontent.com/syngrisi/syngrisi/main/packages/syngrisi/docker-compose.yml

# Create and start services
sudo docker compose up
```

> [!NOTE]
> By default Docker pulls the `latest` npm tag of `@syngrisi/syngrisi`. To pin a specific release, set `SYNGRISI_NPM_TAG`, e.g. `SYNGRISI_NPM_TAG=3.19.1 docker compose up`.

You are free to modify the Docker Compose file according to your requirements. Ensure that service definitions and options are set up correctly; otherwise, services may not function as expected.

Environment variables for Docker Compose can be configured either in an environment file or directly in the shell. For detailed
configuration instructions, please refer to the Syngrisi documentation.

```shell script
sudo docker compose up
```

## Syngrisi Boilerplates  <a name="boilerplates"></a>

To quickly take a look at Syngrisi or start a new automation test project, you can use one of the boilerplates:

- [Syngrisi Cucumber Boilerplate project](https://github.com/syngrisi/syngrisi-cucumber-boilerplate): the project contains all the necessary steps for functional tests + steps for visual checks.
- [Syngrisi Playwright Boilerplate](https://github.com/syngrisi/syngrisi-playwright-boilerplate): Starter project for functional Playwright tests with the ability to do visual checks based on Syngrisi

## Configuration via Environment Variables <a name="env"></a>

Customize Syngrisi's behavior effortlessly using environment variables, without any need to modify the codebase.
The System Environment variables have priority more than correspondent Syngrisi Admin Settings if they exist.
For example, to set the log level to debug, use the following command:

Windows:`set SYNGRISI_LOG_LEVEL=debug`
macOS/Linux: `export SYNGRISI_LOG_LEVEL=debug`

You can also include the variables in your `.env` or modify variables in `docker-compose.yml` file before start Syngrisi
service.

More details on environment variables are available in the [docs/environment_variables.md](docs/environment_variables.md) file.

## API documentation

To view the OpenAPI documentation, use Swagger. The documentation is available at:

Swagger UI: `http://your-domain/swagger/`

Swagger JSON: `http://your-domain/swagger/json`

## Devices list <a name="devices"></a>

Syngrisi includes a [list](./src/server/static/static/data/custom_devices.json) of recognized devices, sourced from BrowserStack.

The application sets the platform icon based on this list. Do not edit this file directly. If you wish to add your own devices, simply create an additional file named `custom_devices.json`; the data from this file will be appended to the main list.

## Development

> [!NOTE]
> MongoDB 8.0+ is required for shared/team Native Mode, while single-user local evaluation can run zero-DB SQLite via `yarn start:local` (`SYNGRISI_LOCAL_DIR`).

- Clone the repository and install workspace dependencies from the monorepo root (Corepack / Yarn 1.22+; `npm` is blocked).

    ```sh
    git clone git@github.com:syngrisi/syngrisi.git
    cd syngrisi
    yarn install
    cd packages/syngrisi/
    ```

- Build the project

    ```sh
    yarn build
    ```

- Copy `.env.template` to `.env` and set your own variables if needed

    ```sh
    cp .env.template .env
    ```

- Start the application (MongoDB) or zero-DB local SQLite mode

    ```sh
    yarn start
    # or zero-DB single-user local mode:
    yarn start:local
    ```

- Or use development mode (builds UI once, watches server, auth disabled)

    ```sh
    yarn dev
    ```

## Seed Demo Data <a name="seed-data"></a>

To quickly populate your Syngrisi instance with demo data for evaluation and testing purposes, use the seed script:

```sh
yarn seed
```

For an isolated feature-tour demo (separate DB/images, auth off, RCA + AI Triage on), run from the monorepo root:

```sh
seed-data/run-demo.sh
# or with a custom port:
PORT=3010 seed-data/run-demo.sh
```

**What it does:**
- Creates test data with various check statuses (NEW, PASSED, FAILED)
- Generates tests across different browsers (Chromium, Firefox, WebKit)
- Creates tests for multiple branches (main, develop, feature/*, release/*)
- Populates tests with different viewport sizes
- Creates mixed-status tests to demonstrate all application features

**Requirements:**
- Syngrisi server must be running (`yarn start`)
- MongoDB must be accessible
- Default connection: `http://localhost:3000` with API key `123`

**Use cases:**
- **First-time evaluation**: Quickly see what Syngrisi can do with pre-populated realistic data
- **Demo/Presentation**: Showcase Syngrisi features without running actual tests
- **Development**: Test UI components and features with consistent data
- **QA/Testing**: Verify application behavior with various test scenarios

**Customization:**

You can customize the seed script by setting environment variables:

```sh
# Custom Syngrisi URL and API key
SYNGRISI_URL=http://your-server:3000 SYNGRISI_API_KEY=your-key yarn seed
```

> [!WARNING]
> The seed script creates test data in your database. Use it only in development or demo environments, not in production.

## License

Syngrisi is available under the MIT License. For more details, refer to the [LICENSE](./LICENSE.md) file.
