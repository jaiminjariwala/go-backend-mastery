# Reproducible failure tests and live benchmarks

The live database is six independent Go processes. The failure runner tests its
Raft engine with a repeatable logical-clock scheduler and real private WAL files.
The benchmark measures actual HTTP routing and gRPC replication between child
processes. These two tools measure different things.

## Seeded failure runner

From the repository root:

```sh
go run ./17-sharded-raft-kv -mode=verify -seed=42 -operations=1000 -verify-shards=2 -output=/tmp/raft-seed-42
```

This creates `run.json` and a standalone `replay.html`. Open the HTML file to
play, pause, step, and inspect the recorded event timeline. In the local UI,
open **Failure tests** to run up to 2,000 operations and download the evidence.
The CLI accepts up to 10,000 operations. Reports include a SHA-256 fingerprint.
Repeat the same seed, operation count, shard count, and code version to compare
logical histories and event order. Wall-clock runtime and filesystem paths are
excluded from that fingerprint.

The test creates its own temporary directory. It never reads or changes your
live database directories. Stop/restart discards volatile state and reloads
WAL files. Faults include leader crashes, temporary isolation, message drops,
message delays, lost client responses, snapshots, and old request-ID retries.
Two clients per shard have overlapping outstanding operations. Keys are routed
with the same FNV rule as the live router.

A client timeout does not prove failure. The runner retains that operation's
original invocation time and retries its original mutation ID. After generation
ends, it heals the network and resolves outstanding operations. If operations
remain unresolved, the run is **inconclusive**, never a passing check. Completed
logical histories are checked separately per shard against the KV and retry-ID
model using Porcupine. A checker timeout is not a pass. Final states are compared
on all replicas after a full restart, followed by read-barrier checks.

Limits: this scheduler does not execute the gRPC or OS networking stack. It does
not test physical power loss, faulty filesystem sync, disk corruption, arbitrary
membership changes, or cross-shard transactions. Stable storage transitions are
atomic at the protocol boundary. The live integration tests exercise sockets,
separate address spaces, SIGKILL, typed RPCs, and WAL recovery separately.

## Live benchmarks

```sh
go run ./17-sharded-raft-kv -mode=benchmark -operations=500 -workers=8 -output=/tmp/raft-benchmark
```

This launches disposable replica processes on private loopback ports and writes
`benchmark.json`. All groups must have three responding replicas and an elected
leader before warmup. It runs these cases in order:

1. One shard, no injected fault.
2. Two shards, no injected fault.
3. Two shards, kill Shard 1's current leader after one third of requests start.
4. Two shards, isolate Shard 1's current leader at the same workload point.

The workload is closed-loop concurrent saves to unique keys, without retries.
Warmup and post-run verification are outside the timed phase. Each case reports
successful operations per second, successful-request p50/p95/p99 latency, request
errors and status counts, error p95 latency, and time to the first successful
post-fault request in the affected shard. A value of -1 means that success was
not observed during the timed phase. Error responses may represent writes that
later commit; they are never counted as acknowledged or lost writes.

After healing, the runner performs a verified read of **every acknowledged
write**. A missing or incorrect value fails the run. Data directories and child
processes belong only to the benchmark and are cleaned up afterward.

These numbers describe this implementation, workload, concurrency, and machine.
Do not extrapolate a short smoke run to sustained capacity or claim two shards
must double throughput. Repeat larger runs on an otherwise idle machine and
retain every JSON report, including errors. The WAL writes full state revisions
and calls fsync; replication transfers full retained logs. Those choices are
intentional current performance limits, not production storage-engine design.

## Kubernetes recovery display

The Kubernetes deployment reports each responding Pod's name, UID, and declared
volume-claim name. Keep the live UI open while replacing one Pod with kubectl.
The UI records a replacement only when the same Pod name reports a different
UID. A timeout alone is not a replacement. It shows the old and new UIDs and
whether the reported claim name stayed the same. Read a saved row to verify it.

The UI does not query the Kubernetes API, grant service-account privileges, or
claim a matching name proves PVC/PV identity. The recovery script in
`deploy/kubernetes/smoke.py` checks the actual PVC identity and saved retry
receipt. The dashboard must be connected to the Kubernetes router; local
processes are not presented as Pods.
