# Review Queue browser benchmark

## Protocol

The task is to open the same 12 unmarked failed comparisons from the seeded Demo Web App and wait for each current diff to render. Start both routes from an already rendered Test Results page. Each timed sample includes status filtering, opening the first comparison, and moving through the entire set.

- Vary the navigation route. The Test Results control uses the failed-status filter and the viewer's built-in **Next Test** arrow for consecutive tests. Review Queue uses its **Failed** filter, **Start review**, and **J**. Both routes use the same viewer.
- Require both routes to visit the same 12 check IDs in the same order. At each stop check the URL, loaded actual, baseline and diff images, and the current diff in the rendered canvas. Any page exception or attempted server write invalidates the run. Run serially in fresh headless Chromium contexts at 1440 × 950 on the same local server and seeded database.
- Require at least a 20% median paired reduction in elapsed time across five measured pairs to claim a meaningful navigation-speed result on this fixture. Run an untimed warm-up pair and reverse the order in every other measured pair.

The browser drive is automated. The interval ends with the last rendered diff. It measures comparison navigation and rendering without reviewer dwell time or decision saves.

## Before the router change

On 30 December 2026, headless Chromium 161.0.8219.4 (Playwright 1.66.1, Node 22.23.1) ran against the local demo on an Apple M5. The build used `c68e57b0` plus the Review Queue filter update for failed checks that inherit baseline approval. Every route reached all 12 expected diffs and passed the background gate.

| # | Ran first | Test Results | Review Queue | Paired reduction |
|---:|---|---:|---:|---:|
| 1 | Test Results | 19.199 s | 2.513 s | 86.9% |
| 2 | Review Queue | 12.518 s | 2.349 s | 81.2% |
| 3 | Test Results | 7.565 s | 1.990 s | 73.7% |
| 4 | Review Queue | 23.317 s | 2.000 s | 91.4% |
| 5 | Test Results | 8.143 s | 2.001 s | 75.4% |
| | Median | 12.518 s | 2.001 s | 81.2% |

**Verdict — keep for this fixture.** The median paired reduction exceeded the 20% threshold. Test Results had eleven transitions with waits of 5.1–5.9 seconds after the click. Review Queue had no such waits. That accounts for most of the observed difference. Each transition wait includes data requests, image loading and canvas rendering.

An exploratory comparison of the 44 matching transitions with waits under one second on both routes put the median time from navigation action to rendered diff at 134 ms for Test Results and 67 ms for Review Queue. The first open and the 11 slower transitions are outside this secondary comparison.

An extra diagnostic pair reproduced four waits of about five seconds on Test Results. No individual completed HTTP request in that pair took over one second. This pair alone could not isolate the cause. This diagnostic pair is outside the five measured pairs.

The result covers one local fixture under browser automation. Fresh contexts and request interception affect caching. The large variation in Test Results makes the exact percentage sensitive to multi-second stalls. Human review time, accuracy and decisions remain unmeasured.

## After the router change

The diagnostic trace showed the URL changing after both navigation requests completed. On slow steps the next viewer mounted about five seconds later. We changed only the index application's BrowserRouter to use synchronous route updates (`useTransitions={false}`). Admin and authentication routes retain their previous settings. We required zero post-action waits above one second across 55 Test Results transitions, excluding the initial open, plus the same rendering and identity checks.

| # | Test Results | Review Queue | Longest Test Results transition wait |
|---:|---:|---:|---:|
| 1 | 3.526 s | 1.985 s | 737 ms |
| 2 | 2.734 s | 1.923 s | 148 ms |
| 3 | 2.534 s | 1.974 s | 148 ms |
| 4 | 3.092 s | 1.918 s | 351 ms |
| 5 | 2.207 s | 1.900 s | 98 ms |

**Verdict — keep.** The five paired runs yielded medians of 2.734 s and 1.923 s. Review Queue's median paired reduction was 29.7%. None of the 55 Test Results waits exceeded one second. The benchmark now fails on such a stall. For a control we removed the single router option in the served bundle for three additional Test Results runs. Three waits of 5.136–5.148 s returned across 33 transitions. This isolates the router scheduling change on this fixture. It does not identify the precise component causing React to defer the update.

A second series with the regression assertion enabled produced another 55 transitions with no waits over one second (maximum 751 ms). Median times were 2.504 s and 1.968 s, a 22.7% median paired reduction. The two independent series show variation even after the five-second pauses disappeared.

## Reproduce

Use an isolated local seeded instance with the same failed comparisons. The fixture needs a contiguous sequence in the filtered Test Results list with one target check per test row. The script checks that both routes reach the expected IDs in order and blocks writes and external requests. Playwright request interception disables the browser HTTP cache for both routes.

Run the benchmark from the repository root with Playwright and Chromium available.

```sh
node docs-src/adoption-2027/queue-benchmark.cjs http://127.0.0.1:3000 12
```

The arguments are the local server URL and the expected failed queue count. The output includes each unrounded pair and per-check times for the UI interaction and its subsequent render wait.
