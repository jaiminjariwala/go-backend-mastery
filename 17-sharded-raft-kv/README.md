# Sharded Distributed Database with Raft Consensus

**If a leader confirms a write and then crashes, can you still read the value?**

This Go key-value store runs six replica processes across two shards. Each shard elects its own leader and can keep accepting writes while two of its three servers can reach each other. The Next.js console lets you stop a leader, isolate a server, and check the result with a verified read.

[Run locally](#run-locally) · [Follow a write](#follow-a-write) · [Reproduce a failure](#failure-tests-and-benchmarks) · [Deploy on Kubernetes](deploy/kubernetes/README.md)

![Failure replay at tick 280. Shard 2 loses its leader, elects Server 1 at tick 295, and brings Server 3 back at tick 298.](docs/screenshots/failure-replay.jpg)

In this [seeded test](experiments/seed-42-1000/summary.json), all 1,000 operations completed despite 8 crashes and 8 network splits. On Shard 2, Server 3 stopped at tick 280. Server 1 won the election at tick 295, three ticks before Server 3 restarted.

## Run locally

With Go 1.25+ and Node.js 22+ installed, start the controller from the repository root.

```sh
go run ./17-sharded-raft-kv
```

Open a second terminal at the repository root for the console.

```sh
cd 17-sharded-raft-kv/web
npm ci
npm run dev
```

Open [the console](http://127.0.0.1:8083/). Next.js forwards API requests to the controller on port `8084`. Replicas use ports `8091–8096`. The default data directory is `17-sharded-raft-kv/data-sharded/`. Restarting with the same directory preserves the data.

<details>
<summary>Use a separate practice database</summary>

Start the controller with a different directory instead of the first command above. The default database stays untouched.

```sh
go run ./17-sharded-raft-kv -data-dir 17-sharded-raft-kv/data-live/name-practice
```

Save `Maya = Seattle` and `Kai = Boston` to put one key on each shard. Stop the controller and run the default command again to return to your original database.

</details>

## Explore the console

| View | What to try | Where the data comes from |
| --- | --- | --- |
| **Live cluster** | Save a row, stop its leader, then read it again. | Six Go processes with separate files on disk. |
| **Concepts** | Step through hashing, agreement, elections, network splits, and snapshots. | Twelve interactive lessons with example rows. Actions stay in the lesson. |
| **Failure tests** | Run a seed, jump to a crash, and inspect the server history. | A repeatable schedule using the Raft engine and temporary log files. |
| **Benchmarks** | Compare throughput, p95 latency, errors, and recovery time. | A bundled measurement or a local `benchmark.json` you open. |

### Try a leader failure

1. In **Live cluster**, save key `101` with value `Maya` and choose **Read row**. The key belongs to Shard 2.
2. Select **Stop** on that shard’s leader. When the remaining pair elects a new leader, read `101` again. It should still return `Maya`.
3. Save `Maya Chen` for the same key. Once the write is confirmed, restart the stopped server and watch it catch up.
4. Open **Network experiments** and choose **Isolate leader**. The isolated server can keep running, but it cannot confirm a write alone. Choose **Heal network** to reconnect it.

The console polls each server separately, so two tables can briefly disagree. Use **Read row** to verify the current value. The replay slows down request events for inspection. Use **Benchmarks** for latency.

### Compare recovery with and without a write

Open **Concepts → Elections** or **Concepts → Network split**. Stop or isolate Server 1, then try both paths with **Reset example** between them.

| Your action while Server 1 is away | Server 1’s last value | Servers 2 and 3 | After restart or network repair |
| --- | --- | --- | --- |
| Skip the save | Maya | Maya | All three show Maya |
| Choose **Save Maya Chen on the pair** | Maya | Maya Chen | All three show Maya Chen |

A restart restores the server’s state from disk. When it reconnects to the leader, it picks up any committed updates it missed.

## Architecture

The controller hashes the UTF-8 bytes of the key using FNV-1a (32-bit) and takes the remainder modulo two. Remainder 0 selects Shard 1 and remainder 1 selects Shard 2. Both `101 = Maya` and `101 = Maya Chen` go to Shard 2.

```mermaid
flowchart LR
    B[Next.js console] -->|HTTP| C[Go controller]
    C --> H{Hash the key}
    H -->|Key 102 via gRPC| A
    H -->|Key 101 via gRPC| D
    subgraph S1[Shard 1]
        A[Leader] <--> A2[Follower]
        A <--> A3[Follower]
    end
    subgraph S2[Shard 2]
        D[Leader] <--> D2[Follower]
        D <--> D3[Follower]
    end
```

Each shard has its own election term, leader, and majority. Losing two replicas in one shard blocks new commits there. The other shard can keep serving its own keys. The controller routes requests and never votes or moves a request to a different shard.

## Follow a write

In **Concepts → Agreement**, change row `101` from `Maya` to `Maya Chen`. At step 2 the leader has saved the instruction on disk. All three tables still show `Maya`.

![Server 1 has logged Maya Chen. One more server must record the change before it can be committed. All three tables still show Maya.](docs/screenshots/agreement.jpg)

1. **Record.** The leader appends the instruction to its write-ahead log (WAL) and sends it to the followers. A follower persists the entry before acknowledging it.
2. **Commit.** For this new entry, the leader’s copy and one follower’s acknowledgment establish a majority. The leader can now commit the update.
3. **Apply.** The leader updates its table and persists the committed state before confirming the write. Followers apply the entry when they learn of the commit. A follower can hold the instruction on disk while its table still shows `Maya`.

```mermaid
sequenceDiagram
    participant C as Client via controller
    participant L as Leader
    participant F as First follower to reply
    C->>L: Save 101 = Maya Chen with a request ID
    L->>L: Persist the new log entry
    L->>F: Replicate the instruction
    F->>F: Persist the entry
    F-->>L: Acknowledge the entry
    Note over L,F: Two copies recorded, enough to commit
    L->>L: Commit, apply and persist
    par Client confirmation
        L-->>C: Return the committed receipt
    and Follower catch-up
        L->>F: Announce the commit index
        F->>F: Apply the committed entry
    end
```

The diagram shows the first follower to respond. The leader can reply without waiting for the third replica to catch up.

| Operation | Rule |
| --- | --- |
| Read | A fresh read barrier must commit before the server returns the applied value. An isolated former leader cannot verify a stale read. |
| Delete | A deletion follows the same commitment rules as a save. |
| Retry | A timeout leaves the outcome unknown. Retry the same mutation with its original request ID, key, and value. Committed receipts survive restarts and snapshots. |
| Restart | The replica loads its checksummed WAL and rebuilds the table from its snapshot and committed entries. An unresolved entry stays unapplied. |
| Snapshot | A checkpoint retains committed rows and retry receipts. The replica can discard the covered log prefix and keep newer entries. A lagging follower can install the checkpoint. |

## Failure tests and benchmarks

### Seeded failure tests

The runner injects crashes, partitions, message loss, delays, lost replies, and retries. [Porcupine](https://github.com/anishathalye/porcupine) checks each shard’s completed history against a sequential model. The runner also restarts the replicas, compares their final rows, and checks verified reads. Unresolved operations or a checker timeout prevent a passing result.

To reproduce the example, run this from the repository root.

```sh
go run ./17-sharded-raft-kv -mode=verify -seed=42 -operations=1000 -verify-shards=2
```

The command prints the output directory for `run.json` and `replay.html`. You can also run the test in the console and open **Test details and downloads**. Compare trace fingerprints using the same code version, seed, operation count, and shard count.

### Live benchmarks

The runner starts disposable Go processes, times requests through HTTP and gRPC with disk sync, then reads back every acknowledged write after recovery. The [sample run](BENCHMARKS.md) used four workers and 120 writes per case.

| Scenario | Confirmed | Unconfirmed | Verified after recovery |
| --- | ---: | ---: | ---: |
| One healthy shard | 120 | 0 | 120 of 120 |
| Two healthy shards | 120 | 0 | 120 of 120 |
| Two shards, leader stopped | 93 | 27 | 93 of 93 |
| Two shards, leader isolated | 116 | 4 | 116 of 116 |

An unconfirmed request may still have committed. These counts describe one short run on one machine.

```sh
go run ./17-sharded-raft-kv -mode=benchmark -operations=120 -workers=4
```

Choose **Benchmarks → Open report** and select the generated `benchmark.json`.

[Experiment guide](EXPERIMENTS.md) · [Sample failure trace](experiments/seed-42-1000/run.json) · [Raw benchmark results](benchmarks/local-validation.json)

## Validation

Run these checks from the repository root. Set `RAFT_API_ORIGIN` at build time to enable the controller proxy in a production frontend build.

```sh
go test -race ./17-sharded-raft-kv/...
cd 17-sharded-raft-kv/web
npm run typecheck
RAFT_API_ORIGIN=http://127.0.0.1:8084 npm run build
```

The [Kubernetes lab](deploy/kubernetes/README.md) runs two StatefulSets with separate persistent volumes. Its [recovery check](experiments/kubernetes-recovery/validation.json) records Pod replacement, volume identity, verified reads, and retained retry receipts.

## Code map

| Area | Implementation |
| --- | --- |
| Routing and replica processes | [sharding.go](sharding.go), [network.go](network.go) |
| Elections, commitment, and client receipts | [cluster.go](cluster.go), [client.go](client.go) |
| WAL and snapshot recovery | [storage.go](storage.go), [snapshot.go](snapshot.go) |
| gRPC | [raft.proto](api/raftv1/raft.proto), [grpc_transport.go](grpc_transport.go) |
| Verification and measurement | [failure_runner.go](failure_runner.go), [history_model.go](history_model.go), [benchmark_runner.go](benchmark_runner.go) |
| Console and lessons | [Components](web/src/components/), [client logic](web/src/lib/) |

## Limits

The cluster uses fixed membership and shard ownership. It does not support shard migration or cross-shard transactions. Snapshots are manual, and the store retains retry receipts indefinitely. Reads append barriers, WAL revisions store full state, and replication sends the retained log. These choices limit throughput.

Local replicas share a machine and its failure risks. The seeded runner simulates time and delivery in one process. Its results cover the tested schedules and do not establish physical power-loss safety. Keep the unauthenticated administrative API and cleartext gRPC traffic on a trusted local network.

[Raft paper](https://raft.github.io/raft.pdf)
