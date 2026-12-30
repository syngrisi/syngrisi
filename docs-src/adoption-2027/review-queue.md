# Review Queue

Open **Review Queue** in the Test Results header or use the command palette. The page at `/review-queue` lists failed comparisons and unreviewed new checks, newest first, in batches of 50. The header carries over the selected project and a single selected run. Click a project, branch or run on a row to narrow the list. Remove the corresponding filter above the list to widen it.

**Start review** opens the first comparison on the page. **Review** opens a specific one. Use **J** to skip forward and **K** to go back within the page. Both leave the check open for later. Use the viewer's **Hints** when available. **Escape** closes the viewer after any open popover has been dismissed.

- **Mark as bug** records `markedAs: bug` and keeps the current baseline.
- **Accept baseline** approves the actual image as the reference. This changes future comparisons.
- A successful save refreshes the queue and opens the next remaining comparison. At the end of the list the viewer returns to an earlier unresolved item if one remains. A failed write leaves the comparison open.

A failed comparison can inherit the accepted mark from its reference. It stays in the queue until someone approves the actual image or marks the comparison as a bug. The queue uses the existing check APIs. It does not reserve checks for individual reviewers. Coordinate if several people review the same run.

## Local browser check

Use a seeded local instance with at least three open failed comparisons and one new check. With Playwright and Chromium available, run the following command from the repository root, adjusting the port if needed.

```sh
node docs-src/adoption-2027/queue-smoke.cjs http://127.0.0.1:3000
```

The script reads the real queue and images. It intercepts decisions in the browser to verify a failed save, both successful actions, navigation and the new-check view without modifying the fixture.

## End-to-end decision, share isolation, and bulk-accept guard check

To measure the full real-write workflow (opening the first failed diff, saving a decision, and generating a share link) and verify share-token isolation plus scoped bulk acceptance against a compiled server (`SYNGRISI_AUTH=true`), run:

```sh
node docs-src/adoption-2027/review-workflow-verify.cjs [path/to/dist/server/server.js]
```

On build `90d8567ae0a1` (headless Chromium at `1440×950`, 1 warm-up pair + 5 alternating timed pairs over 12 seeded failed comparisons):

| # | Route | First diff rendered (median) | Decision saved (median) | Share link ready (median) | Total path (median) |
|---|---|---:|---:|---:|---:|
| 1 | Test Results (`/` → status filter → unfold → Accept → Share) | 911 ms | 101 ms | 189 ms | 1 214 ms |
| 2 | Review Queue (`/` → Review Queue → Failed → Start review → Mark as bug → auto-advance → Share) | 1 502 ms | 57 ms | 353 ms | 1 924 ms |

The same automated verification confirms:

- **Colleague share-link isolation (`SYNGRISI_AUTH=true`):** an unauthenticated browser context opening `/?checkId=<id>&modalIsOpen=true&share=<token>` loads the shared baseline, actual, and diff PNGs (`200 OK`, 0 page errors) while `GET /v1/checks` scopes strictly to the single shared check (`totalResults = 1`), unshared sibling PNGs return `404`, all mutating endpoints (`PUT /v1/checks/:id/accept`, `PUT /v1/checks/:id`, `PUT /v1/tests/accept/:id`, `DELETE /v1/checks/:id`) are rejected (`401`/`302`), and revoking the token (`DELETE /v1/share/:id`) immediately invalidates access (`valid: false`, `401`).
- **Protection against accidental bulk acceptance:** `PUT /v1/tests/accept/:id` with `checkIds` accepts only the explicitly selected subset (`isCurrentlyAccepted = true`), leaving unselected checks in the same test — including a seeded missing-Pay-button regression — and foreign checks in other tests failed and unaccepted (`followUpCriticalStatus = failed`). In [review.html](review.html), `#accept` requires `#confirm-accept` and updates one check at a time (`12 of 12` → `11 of 12`).
