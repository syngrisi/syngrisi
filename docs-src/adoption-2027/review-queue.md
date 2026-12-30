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
