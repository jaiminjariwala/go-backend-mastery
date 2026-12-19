# Sharded Distributed Database with Raft Consensus

This Go key-value store splits data across two shards. Each shard runs three replicas and elects its own leader.

[Try the live demo](https://raft.193-122-230-228.sslip.io/) · [Explore Concepts](https://jaiminjariwala.netlify.app/raft-concepts) · [Oracle setup](deploy/oracle/public/README.md)

Three visitors can run separate clusters at once, for up to ten minutes each. Stop a leader or delete a key and the other clusters keep running. The interactive lessons work without reserving a cluster.

[Run locally](#run-locally) · [Architecture](#architecture) · [Test results](#failure-tests-and-benchmarks) · [Kubernetes](deploy/kubernetes/README.md)

![Failure replay showing Server 3 stopping and Server 1 taking over as leader of Shard 2.](docs/screenshots/failure-replay.jpg)

*Shard 2 elected Server 1 three ticks before Server 3 came back online.*

## Run locally

Install Go 1.25+ and Node.js 22+. Open two terminals at the root of `go-backend-mastery`.

**1. Start the database**

```sh
go run ./17-sharded-raft-kv
```

**2. Start the Next.js console**

```sh
cd 17-sharded-raft-kv/web
npm ci
npm run dev
```

Open [the console](http://127.0.0.1:8083/) and select **Live cluster**.

<details>
<summary>Ports and data directories</summary>

The controller listens on port `8084` and starts six Go processes on ports `8091–8096`. By default, each replica keeps its data under `17-sharded-raft-kv/data-sharded/` across restarts.

For a separate practice database, start the controller with a different data directory.

```sh
go run ./17-sharded-raft-kv -data-dir 17-sharded-raft-kv/data-live/name-practice
```

Stop the controller and run the original command to switch back.

</details>

## Stop a leader

1. Enter `101` as the key and `Maya` as the value. Click **Save row** and wait for confirmation.
2. On Shard 2, click **Stop** next to the leader. When a new leader appears, **Read row** should return `Maya`.
3. Change the value to `Maya Chen` and save again. Click **Restart** on the stopped server and watch its copy catch up.

The console polls each server separately, so the tables can briefly disagree. **Read row** asks the leader to verify the value.

<details>
<summary>What if the leader is still running but loses its connection?</summary>

In **Network experiments**, choose **Isolate leader**. The isolated server can’t confirm a write on its own. The other two can elect a leader and keep accepting writes. Choose **Heal network** to reconnect the server.

To try this without changing live data, open **Concepts → Network split**. Reconnect once without saving, then reset the example and save `Maya Chen` on the pair. Only the second run changes the row.

</details>

## Architecture

Netlify hosts the portfolio and the interactive lessons. The live console connects directly to a single Oracle Cloud machine. Each live session gets its own controller and six database processes.

<p align="center">
  <img src="docs/screenshots/system-architecture.jpg" width="660" alt="Netlify serves static lessons. Caddy on Oracle forwards API requests to a session gateway. Each of three visitors has two shards with three replicas each." />
</p>

[See all 11 Oracle setup screens](https://jaiminjariwala.netlify.app/sharded-raft-kv#oracle) · [Why three sessions?](deploy/oracle/public/README.md#visitor-limits) · [Docker test and results](deploy/oracle/public/README.md#local-visitor-test)

<details>
<summary>Follow a request through one cluster</summary>

The controller uses the key to pick a shard. Key `101` always goes to Shard 2, even when you change the value.

In the public demo, Caddy receives the HTTPS request. A session cookie routes it to your own Go controller. Each write takes one of the two paths below.

<p align="center">
  <img src="web/public/raft-flow.svg" width="560" alt="Requests pass through Caddy to an isolated session. The controller routes key 102 to Shard 1 or 101 to Shard 2. The leader and either follower can commit the write." />
</p>

Each shard needs two servers to confirm a write. If Shard 2 loses two servers, Shard 1 can still serve its keys.

</details>

### Follow a write

The lessons in **Concepts** use sample data. Open **Agreement** and pause at step 2.

The leader has saved `Maya Chen` in its log. Why do all three tables still show `Maya`?

![Step 2 of Agreement. One server has recorded the update and none has applied it.](docs/screenshots/agreement.jpg)

The leader needs one follower to confirm it saved the entry. With two copies on disk, the leader can commit the change, update its table and reply. The third server can catch up later.

<details>
<summary>Write sequence diagram</summary>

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

</details>

<details>
<summary>How routing, reads, retries and recovery work</summary>

- **Routing.** The controller computes a 32-bit FNV-1a hash of the key’s UTF-8 bytes. Even hashes go to Shard 1 and odd hashes go to Shard 2. The controller forwards requests to the leader over gRPC and never votes.
- **Reads.** The leader commits a fresh read barrier before returning the applied value. This prevents an isolated former leader from serving stale data.
- **Deletes.** Deleting a key requires the same majority as saving it.
- **Retries.** A timeout can happen after a write commits. Retry with the original request ID, key and value to get the original receipt.
- **Restarts.** Each replica restores its snapshot and replays committed entries from its write-ahead log. Uncommitted entries stay out of the table.
- **Snapshots.** A checkpoint keeps committed rows and retry receipts. A lagging follower can install it and replay newer entries.

</details>

## Failure tests and benchmarks

The [seed 42 simulation](experiments/seed-42-1000/summary.json) included 8 crashes and 8 network splits. All 1,000 operations completed and all six replicas passed recovery checks.

The [live benchmark](BENCHMARKS.md) stopped a leader during a batch of 120 writes. The client received 93 confirmations and read back all 93 values after recovery. The other 27 writes may still have committed.

<details>
<summary>Reproduce both runs</summary>

From the repository root, run the failure test shown above.

```sh
go run ./17-sharded-raft-kv -mode=verify -seed=42 -operations=1000 -verify-shards=2
```

The command prints the directory containing `run.json` and `replay.html`. [Porcupine](https://github.com/anishathalye/porcupine) checks each shard’s operation history for linearizability. The runner then restarts the replicas and verifies their rows.

To measure the live database with four workers and 120 writes per scenario, run the benchmark.

```sh
go run ./17-sharded-raft-kv -mode=benchmark -operations=120 -workers=4
```

Use **Benchmarks → Open report** to inspect `benchmark.json` for throughput and latency. The replay in the console slows down events so you can follow them.

[Experiment guide](EXPERIMENTS.md) · [Failure trace](experiments/seed-42-1000/run.json) · [Raw benchmark results](benchmarks/local-validation.json)

</details>

## Limits

Shard membership is fixed. The store doesn’t support shard migration or cross-shard transactions.

Keep the cluster on a trusted network. The admin API has no authentication and gRPC traffic is unencrypted.

<details>
<summary>Storage and performance trade-offs</summary>

Snapshots are manual and retry receipts are retained indefinitely. Each read adds a barrier to the log. Each write-ahead log revision stores full state, and replication sends the retained log. These choices limit throughput.

All six local replicas share one machine. The seeded tests simulate time and message delivery in one process. They don’t cover physical power loss.

</details>

## Development

[Run on Kubernetes](deploy/kubernetes/README.md) · [Pod recovery results](experiments/kubernetes-recovery/validation.json) · [Raft paper](https://raft.github.io/raft.pdf)

<details>
<summary>Run tests and build the console</summary>

Start at the repository root. Install the console dependencies with `npm ci` in the web directory if you skipped local setup.

```sh
go test -race ./17-sharded-raft-kv/...
cd 17-sharded-raft-kv/web
npm run typecheck
RAFT_API_ORIGIN=http://127.0.0.1:8084 npm run build
```

Set `RAFT_API_ORIGIN` at build time so the production console forwards requests to the controller.

</details>

<details>
<summary>Find the code</summary>

| Area | Implementation |
| --- | --- |
| Routing and replica processes | [sharding.go](sharding.go), [network.go](network.go) |
| Elections, commitment, and client receipts | [cluster.go](cluster.go), [client.go](client.go) |
| WAL and snapshot recovery | [storage.go](storage.go), [snapshot.go](snapshot.go) |
| gRPC | [raft.proto](api/raftv1/raft.proto), [grpc_transport.go](grpc_transport.go) |
| Verification and measurement | [failure_runner.go](failure_runner.go), [history_model.go](history_model.go), [benchmark_runner.go](benchmark_runner.go) |
| Console and lessons | [Components](web/src/components/), [client logic](web/src/lib/) |

</details>
