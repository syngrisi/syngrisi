<div align="center">

<img src="assets/logo.svg" width="92" alt="Syngrisi logo" />

# Syngrisi

### Three failed checks. One missing checkout button.

See what changed, review related checks, and share the evidence with your team.
Syngrisi compares screenshots from automated tests with approved baselines, then gives your
team a self-hosted place to review each change.

[![npm](https://img.shields.io/npm/v/@syngrisi/syngrisi?color=6366f1&label=npm)](https://www.npmjs.com/package/@syngrisi/syngrisi)
[![CI](https://img.shields.io/github/actions/workflow/status/syngrisi/syngrisi/ci.yml?branch=main&label=CI)](https://github.com/syngrisi/syngrisi/actions)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22-brightgreen)](https://nodejs.org)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#contributing)
[![Stars](https://img.shields.io/github/stars/syngrisi/syngrisi?style=social)](https://github.com/syngrisi/syngrisi/stargazers)

</div>

---

## Try a visual review

[![Checkout example with the missing payment button highlighted](assets/screenshots/checkout-preview.png)](docs-src/adoption-2027/try.html)

Download or clone this repository and open either HTML file in your browser. No account, database or server is required for the demos. GitHub shows the source when you click the file links.

- **[Compare two screenshots](docs-src/adoption-2027/try.html)** — explore the checkout example or select two same-sized PNG or JPEG files. The preview compares pixels locally, up to 4 megapixels and 16 MB per file.
- **[Review 12 example checks](docs-src/adoption-2027/review.html)** — inspect related changes, mark a defect, approve a baseline or undo a decision. Reload to reset.

These interactive prototypes use sample screens and a simplified comparison. For a first persistent check without a database service, try the [local Quick Start](quick-start/README.md). For shared review, follow the [server setup](#-quick-start).

## 🎬 Demo

https://github.com/user-attachments/assets/24a666f0-6dc5-439d-be9a-8d7b2e411655


## Why Syngrisi?

Visual checks help catch layout changes that ordinary unit tests may not cover. Syngrisi
provides an open-source, self-hosted workflow to compare and review those changes:

- 🆓 **Free & MIT-licensed** — no per-screenshot pricing, no seat limits.
- 🔒 **Your data stays yours** — runs entirely on your own infrastructure.
- 🔌 **Drop-in SDKs** for Playwright, WebdriverIO and Cucumber, plus a REST API.
- 🐳 **Docker setup** with a Compose configuration. First use requires configuring
  and running the server and connecting a test project.

## ✨ Features

- 🖼️ **Pixel-perfect comparison** — powered by a Resemble.js-based engine with `nothing` / `antialiasing` / `colors` match modes.
- 🎯 **Tolerance threshold** — let checks pass within a configurable mismatch budget (per-baseline or per-check).
- 🙈 **Ignore regions & vertical-shift handling** — mask dynamic areas and absorb scroll offsets.
- 🌐 **Cross-browser, OS & viewport** — capture and group results by browser, platform, viewport and git branch.
- ✅ **Review workflow** — accept/reject baselines (with `expectedBaselineId` -> `409 Conflict` concurrent-accept protection), mark checks as bugs, batch-accept, and share single checks via link.
- 🩺 **Capture diagnostics & hints** — surfaces actionable hints on failed checks (vertical shift stabilization, dimension/viewport/OS/browser changes, fallback-branch baseline comparison, and missing font/DOM metadata).
- 🧭 **Powerful filtering & grouping** — group by run, suite, browser, platform or status; build nested `AND`/`OR` filters.
- 🧠 **AI Triage** _(beta, optional)_ — a configured vision model can suggest a verdict for a failed check. Review suggestions before accepting a change. Providers include self-hosted local models through Ollama.
- 🎯 **AI Match** _(beta)_ — from one failed check, instantly find **similar visual changes** on other resolutions and browsers, ranked by a similarity score — review the whole cluster of "one bug, many viewports" in a single pass. 100% local, no model required.
- 🤖 **Root Cause Analysis** _(beta)_ — stores a DOM snapshot alongside a screenshot to help investigate what changed.
- 🕰️ **Baseline Time Machine** — scrub through a check's accepted baselines over time with a history slider, with an optional AI-generated one-line summary of what changed between steps; open it from the baselines grid or straight from a check's context menu.
- 🔐 **Auth, roles & SSO** — username/password, API keys, plus OAuth2 / SAML 2.0 single sign-on and an admin panel.
- 🧩 **Plugin system & rich configuration** — extend behaviour and tune everything through environment variables.
- 🔔 **Webhooks** — check, test and run (`run.finished`) lifecycle events with secret signing.
- 🌿 **Branch baseline fallback** _(opt-in)_ — a feature branch with no baseline of its own is compared against the project's main-branch baseline instead of starting from scratch; toggled per project under **Admin → Settings → Project settings**.
- ⬆️ **Baseline promotion** — promote a feature branch's accepted baselines to the project's main branch in one step, from the run menu or via `POST /v1/baselines/promote` for CI ([guide](packages/syngrisi/docs/BRANCH_BASELINES.md#promoting-baselines-on-merge)).
- 🗑️ **Per-project retention** _(opt-in)_ — auto-delete old checks per project on a configurable day window, set under **Admin → Settings → Project settings** ([guide](packages/syngrisi/docs/RETENTION.md)).
- ✅ **GitHub commit status** — report a run's pass/fail state straight to the PR, with a deep link back to the grid.
- 🐳 **Self-hosted & Docker-ready** — Express + MikroORM backend (MongoDB for shared team servers, or zero-DB local SQLite mode), React + Mantine UI.
- 🤖 **MCP server** — let AI agents query runs, view diffs and accept checks from the IDE.

## 📸 Screenshots

<table>
  <tr>
    <td width="50%"><img src="assets/screenshots/side-by-side.png" alt="Side-by-side slider comparison of baseline and actual" /><br/><sub><b>Side-by-side compare</b> — drag the slider between baseline and actual.</sub></td>
    <td width="50%"><img src="assets/screenshots/rca.png" alt="Root Cause Analysis panel listing DOM changes" /><br/><sub><b>Root Cause Analysis</b> — the DOM-level changes behind a diff, ranked by severity.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="assets/screenshots/diff-chart.png" alt="Single-element diff" /><br/><sub><b>Pinpoint diffs</b> — exactly what changed, down to a single chart point.</sub></td>
    <td width="50%"><img src="assets/screenshots/checks-and-settings.png" alt="Per-test checks with a customizable dark UI" /><br/><sub><b>Per-test checks</b> — every check at a glance, with a customizable UI (dark theme, layouts, fields).</sub></td>
  </tr>
</table>

<div align="center">
  <img src="assets/screenshots/highlight.png" width="100%" alt="Difference highlighting reveals a tiny sub-pixel change on a globe" /><br/>
  <sub><b>Difference highlighting</b> — a 0.09% change across a handful of points becomes impossible to miss.</sub>
</div>

## ✨ NEW: AI Triage — let AI sort the red from the real _(beta)_

A vision model can inspect the baseline, current screenshot and difference image to suggest which checks need attention. Test it on your own examples before relying on its suggestions.

- 🧠 **Suggested verdicts** — intended change, likely bug, noise or uncertain, with a confidence score and a short explanation.
- ⚡ **Optional auto-acceptance** — keep manual review enabled until you have measured misses and false approvals for your project.
- 🗂️ **Triage at a glance** — group and filter the grid by AI verdict, so "9 noise, 3 real
  regressions" replaces "47 red checks". Verdicts update live, no reload.
- 🔒 **100% private — bring your own model** — point it at a **local model via Ollama**
  (Qwen-VL, Gemma…) and your screenshots never leave your machine. Or use any
  OpenAI-compatible / Anthropic / Gemini endpoint.
- 🎛️ **Yours to tune** — per-project verdicts, fully editable prompt with `{{placeholders}}`,
  few-shot example images, and a manual queue (restart / cancel) grouped by run.
- 🐳 **Private AI out of the box** — `docker compose --profile ai up` starts a bundled
  **Ollama** with a vision model and wires triage to it via env: zero API keys, zero
  screenshot egress. See [Private AI with Ollama](packages/syngrisi/docs/AI_FEATURES.md#private-ai-with-ollama-docker-profile).

> Enabled per project, **off by default**. See [AI Triage docs](packages/syngrisi/AI_TRIAGE.md).

<table>
  <tr>
    <td width="50%"><img src="assets/screenshots/ai-config.png" alt="Admin AI settings: provider and per-project triage" /><br/><sub><b>Provider & per-project config</b> — a known provider or a self-hosted model; custom verdicts and auto-accept threshold.</sub></td>
    <td width="50%"><img src="assets/screenshots/ai-filter.png" alt="Filter checks by AI verdict" /><br/><sub><b>Filter by verdict</b> — focus on likely bugs; hide intended changes and noise.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="assets/screenshots/ai-grouping.png" alt="Group tests by AI verdict" /><br/><sub><b>Group by AI verdict</b> — triage a wall of red at a glance.</sub></td>
    <td width="50%"><img src="assets/screenshots/ai-queue.png" alt="AI triage queue grouped by run" /><br/><sub><b>Analysis queue</b> — grouped by run, with manual restart / cancel.</sub></td>
  </tr>
</table>

## 🎯 NEW: AI Match — one bug, every viewport, one click _(beta)_

> **A single layout regression rarely fails just once.** Bump a header and it breaks on
> mobile, tablet, desktop and in every browser you capture — a dozen red checks for **one
> root cause**. AI Match collapses that noise: open any failed check, hit the **AI Match**
> icon, and Syngrisi pulls up every other check with the *same* visual change.


https://github.com/user-attachments/assets/3dca7b0f-5056-423d-bef7-81d2ac6f6125


- 🎯 **Same change, everywhere** — ranks candidate matches from other resolutions and browsers by visual similarity. Check each candidate before applying a decision.
- 📊 **Ranked by similarity** — each match shows a `~NN%` score so the closest siblings sort
  to the top; the main grid filters down to just the cluster, auto-expanded.
- ⚡ **Instant & 100% local** — built on a lightweight colour-histogram change descriptor, **no
  ML model and no network** required. Matching is computed once per check in the background.
- 🧹 **Review the cluster, not the chaos** — accept or reject the whole "one bug across N
  viewports" group in a single pass, using the same per-check controls you already know.
- 🎛️ **Tunable per project** — set the match threshold (stricter = fewer, surer matches) under
  **Admin → AI → Projects settings**.

> Enabled per project, **off by default**.

## 🚀 Quick Start

### Try a local check

With Node.js 22.19+ and Corepack, run this from the Syngrisi checkout. From another project, use the full path to the same launcher.

```sh
./quick-start/syngrisi
```

The launcher installs dependencies in the Syngrisi checkout on first use and initializes `.syngrisi/` in the current directory. The [local trial](quick-start/README.md) detects a one-pixel change, shows a diagnostic hint and verifies the restored image. It uses SQLite for local history. You can share approved PNGs and a JSON manifest via Git.

To capture your own page and open the review in your browser, run

```sh
./quick-start/syngrisi https://example.com
```

The first capture downloads headless Chromium if needed. Approve the image, stop the viewer with Ctrl+C and run the command again to compare. You can also [install the standalone archive](quick-start/README.md) in another project.

### Scaffold a new project (recommended)

```bash
npm init sy@latest
```

The interactive CLI sets up a ready-to-run project with Syngrisi and your chosen test
framework. Prefer a template? The
[**Playwright BDD boilerplate**](https://github.com/syngrisi/syngrisi-playwright-bdd-boilerplate)
is the **recommended starting point for the fastest start** — Gherkin/BDD with ~150 ready-made
steps, first-class Syngrisi visual checks, and AI-agent tooling out of the box. You can also
start from the plain
[Playwright](https://github.com/syngrisi/syngrisi-playwright-boilerplate) or
[Cucumber](https://github.com/syngrisi/syngrisi-cucumber-boilerplate) boilerplate
([▶ open in Gitpod](https://gitpod.io/#https://github.com/syngrisi/syngrisi-cucumber-boilerplate)).
Testing in another language? There are also
[Playwright + Python](https://github.com/syngrisi/syngrisi-playwright-python-boilerplate) and
[Playwright + Java](https://github.com/syngrisi/syngrisi-playwright-java-boilerplate) boilerplates.

### Run the server with Docker

```bash
mkdir my-syngrisi && cd my-syngrisi
curl -LO https://raw.githubusercontent.com/syngrisi/syngrisi/main/packages/syngrisi/syngrisi-app.dockerfile
curl -LO https://raw.githubusercontent.com/syngrisi/syngrisi/main/packages/syngrisi/docker-compose.yml
docker compose up
```

Then open **http://localhost:3000**. See the
[main app README](packages/syngrisi/README.md) for native (non-Docker) setup.

## 🧪 Use it in your tests

**Playwright** (via [`@syngrisi/playwright-sdk`](packages/playwright-sdk/README.md)):

```ts
import { expect, test } from '@playwright/test';
import { PlaywrightDriver } from '@syngrisi/playwright-sdk';

test('homepage looks right', async ({ page }) => {
  const driver = new PlaywrightDriver({
    page,
    url: process.env.SYNGRISI_URL ?? 'http://localhost:3000/',
    apiKey: process.env.SYNGRISI_API_KEY,
  });

  await driver.startTestSession({ params: { app: 'My App', test: 'Homepage', branch: 'main' } });
  try {
    await page.goto('https://example.com');
    await driver.waitForFonts();
    const result = await driver.check({
      checkName: 'Homepage',
      imageBuffer: await page.screenshot({ animations: 'disabled' }),
    });
    expect([result.status].flat(), 'Homepage must match its approved Syngrisi baseline').toEqual(['passed']);
  } finally {
    await driver.stopTestSession();
  }
});
```

Also available: [`@syngrisi/wdio-sdk`](packages/wdio-sdk/README.md) for WebdriverIO,
[`wdio-syngrisi-cucumber-service`](packages/wdio-syngrisi-cucumber-service/README.md) for
Cucumber, and the framework-agnostic
[`@syngrisi/core-api`](packages/core-api/README.md) REST client.

### CI / GitHub Action

Pass the commit SHA into `startTestSession` so the Syngrisi server can post a
`syngrisi/visual` commit status on your PR (requires `SYNGRISI_GITHUB_TOKEN` /
`SYNGRISI_GITHUB_REPO` / `SYNGRISI_PUBLIC_URL` on the server):

```ts
await driver.startTestSession({
  params: { app: 'My App', test: 'Homepage', run: 'ci-run', commit: process.env.GITHUB_SHA },
});
```

Then gate the job on the run's outcome with the bundled composite action:

```yaml
- name: Gate on Syngrisi result
  uses: syngrisi/syngrisi/.github/actions/syngrisi-status@main
  with:
    syngrisi-url: ${{ secrets.SYNGRISI_URL }}
    api-key: ${{ secrets.SYNGRISI_API_KEY }}
    run-id: ${{ steps.visual-tests.outputs.run-id }}
```

See [CI Guide](packages/syngrisi/docs/CI.md) for the full setup, required env
vars, and the `/v1/tests` poll API.

## ⚖️ How it compares

| | **Syngrisi** | Applitools | Percy | Chromatic |
|---|:---:|:---:|:---:|:---:|
| Open source (MIT) | ✅ | ❌ | ❌ | ❌ |
| Self-hosted / data ownership | ✅ | Enterprise only | ❌ (cloud) | ❌ (cloud) |
| Free to run | ✅ | ❌ | Limited tier | Limited tier |
| Pixel comparison & diffs | ✅ | ✅ | ✅ | ✅ |
| Playwright & WebdriverIO SDKs | ✅ | ✅ | ✅ | Partial |
| Root Cause Analysis | ✅ _(beta)_ | ✅ _(AI)_ | — | — |
| AI triage of diffs | ✅ _(beta, **self-hosted / local model**)_ | ✅ _(cloud only)_ | — | — |
| Managed cloud & scaling | self-managed | ✅ | ✅ | ✅ |

Syngrisi trades a managed cloud and a large hosted feature set for being **free,
open-source and fully under your control**. If you want to own your visual testing
stack, it's built for you.

## 📦 Monorepo

```
packages/
├── syngrisi/                              # Main application (Express + React)
├── core-api/                              # Framework-agnostic REST client
├── core-api-python/                       # Python REST client (+ Playwright driver)
├── playwright-sdk/                        # Playwright SDK
├── wdio-sdk/                              # WebdriverIO SDK
├── wdio-syngrisi-cucumber-service/        # WebdriverIO + Cucumber service
├── wdio-cucumber-viewport-logger-service/ # In-viewport step logger
├── node-resemble.js/                      # Image comparison library
├── mcp/                                   # MCP server for AI agents
└── create-sy/                             # `npm init sy` project scaffolder
```

- **Just running tests?** Install the SDK for your framework (`@syngrisi/playwright-sdk` or `@syngrisi/wdio-sdk`).
- **Hosting the server?** Use the `@syngrisi/syngrisi` app (Docker or native).
- **Starting from scratch?** Run `npm init sy@latest`.

## 📚 Documentation

- 📖 [Main App Guide](packages/syngrisi/README.md)
- 🤖 [MCP Server for AI Agents](packages/mcp/README.md)
- 🤖 [AI Features](packages/syngrisi/docs/AI_FEATURES.md) · [Root Cause Analysis](packages/syngrisi/docs/RCA.md)
- 🧩 [Plugins](packages/syngrisi/docs/PLUGINS.md)
- ⚙️ [Environment Variables](packages/syngrisi/docs/environment_variables.md)
- 🌿 [Branch baselines & promotion](packages/syngrisi/docs/BRANCH_BASELINES.md) · [Retention](packages/syngrisi/docs/RETENTION.md)
- 🔁 [CI / GitHub Action](packages/syngrisi/docs/CI.md)
- 🛠️ [Development Guide](packages/syngrisi/docs/DEVELOPMENT.md) · [Release Cycle](docs-src/RELEASE_CYCLE.md)
- 🔗 API reference: Swagger UI at `/swagger/` on a running instance.

<details>
<summary><b>Local development</b></summary>

**Requirements:** Node.js ≥ 22.19, Yarn ≥ 1.22 (npm is blocked in this repo), MongoDB 8.0+ (or zero-DB local SQLite mode via `yarn --cwd packages/syngrisi start:local`).

```bash
yarn install            # install all monorepo workspace dependencies
yarn build              # build all packages
yarn start              # start the main application (MongoDB)
yarn --cwd packages/syngrisi start:local  # zero-DB single-user local SQLite mode
yarn verify             # build + unit + server tests
yarn test:visual-smoke  # fast visual comparison smoke check
yarn test               # run the E2E suite (from packages/syngrisi)
```

See the [Development Guide](packages/syngrisi/docs/DEVELOPMENT.md) for the full workflow.

</details>

## 🤝 Contributing

Contributions are welcome! Please open an issue to discuss substantial changes first.
See [`AGENTS.md`](AGENTS.md) and the [Release Cycle](docs-src/RELEASE_CYCLE.md) for repo
conventions, then send a PR.

## License

[MIT](LICENSE) © Syngrisi contributors
