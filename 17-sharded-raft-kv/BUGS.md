# Bug ledger

Only record reproducible defects here. A passing seed is a test case, not a bug.
Never invent a failing seed or a bug count for the dashboard.

## Election starvation from rejected vote requests

**Found before the seeded runner.** A stale candidate with the shortest timeout
repeatedly sent higher-term vote requests. Rejected requests reset fresher peers'
election timers, preventing them from electing a leader.

**Fix:** learning a higher term steps a server down without postponing its timer.
Valid leader traffic and granted votes still reset the election timer.

**Evidence:** the deterministic election-starvation regression in
`TestRejectedStaleVotesDoNotPostponeElection` in `cluster_test.go`. There is no historical seeded replay artifact for this defect.

## Seeded-run failures

No confirmed seeded-run defect is recorded yet. When one is found, retain:

- Seed, operation count, shard count, runner version, and code revision.
- `run.json`, replay HTML, and trace fingerprint from the failing run.
- Expected behavior, observed violation, and the smallest reproducing workload.
- Fix commit and a regression that fails before the fix and passes afterward.
