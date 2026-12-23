# Sharded Distributed Database with Raft Consensus

Imagine I order headphones on Amazon. A second after I get the confirmation, the server that saved my order crashes. **Will my order still be there when I refresh?**

I built a key-value database in Go to try that experiment. An order number could be the key and `Confirmed` the value. In my demo I saved `Maya` with the value `Seattle`, stopped the server that handled the write, and asked another server for the same row. It returned `Seattle`.

[Try the live demo](https://raft.193-122-230-228.sslip.io/) · [Explore Concepts](https://jaiminjariwala.netlify.app/raft-concepts/) · [Interactive walkthrough](https://jaiminjariwala.netlify.app/sharded-raft-kv) · [Run locally](#run-locally)

<a id="architecture"></a>

## System architecture

I put the lessons on Netlify so you can step through an election in your browser. The live demo runs on Oracle Cloud. When you open it, my Go gateway starts a temporary database for your browser session.

<p align="center">
  <img src="docs/screenshots/system-architecture.jpg" width="560" alt="Netlify serves the lessons. On Oracle, Caddy forwards requests to a gateway that selects a visitor’s database. Visitor B has one controller and two groups of three servers." />
</p>

I split the rows into two groups called **shards**. In the diagram, Kai’s row belongs to Shard 1 and Maya’s belongs to Shard 2. Each shard keeps three copies of its rows. One server leads the group and the other two follow it.

<details>
<summary>Where can I see the six server folders?</summary>

Each visitor has six server processes, three per shard. A single row has **three copies**, all in the same shard. In [my Docker walkthrough](https://jaiminjariwala.netlify.app/sharded-raft-kv#docker), select screenshot 4 to see the two shard folders and their three server directories.

</details>

<a id="stop-a-leader"></a>

## What happened when I stopped the leader?

Server 1 led Shard 2 when I read Maya’s row. I stopped that process. Servers 2 and 3 elected Server 2, which returned the same city. When I restarted Server 1, it joined as a follower.

<p align="center">
  <img src="docs/screenshots/leader-recovery.jpg" width="560" alt="Three screenshots from my session. Server 1 returns Seattle, Server 2 takes over and returns Seattle, then Server 1 rejoins." />
</p>

**Try it in your session**

1. In [Live cluster](https://raft.193-122-230-228.sslip.io/), save `Maya` as the key and `Seattle` as the value. Wait for confirmation.
2. On Shard 2, click **Stop** beside the current leader. Your server numbers may differ from mine.
3. Once the other two servers elect a leader, click **Read row**. You should get `Seattle`.
4. Change the value to `Portland` and save it. Click **Restart** on the stopped server and watch its copy catch up.

The tables show the last observation from each server. They can briefly disagree. **Read row** asks the leader to confirm the value with a majority of the shard.

<details>
<summary>What if the leader is still running but loses its connection?</summary>

Under **Network experiments**, choose **Isolate leader**. A server on its own can’t confirm a read or commit a new write. The other two can elect a leader. Choose **Heal network** to reconnect them.

If two servers in Shard 2 go offline, the remaining server can’t reach a majority. Maya’s row becomes unavailable, but Shard 1 can still serve Kai’s row. I built a [two-failure simulation](https://jaiminjariwala.netlify.app/sharded-raft-kv#flow) so you can try both failures without using a demo session.

</details>

## Request flow

In the lessons I use student IDs as keys. The controller hashes each key to pick a shard. Changing the student’s name leaves the ID unchanged, so requests for `101` still go to Shard 2.

<p align="center">
  <img src="web/public/raft-flow.svg" width="520" alt="The Go controller sends each write to one shard over gRPC. Key 102 goes left, key 101 goes right. The leader needs one follower to confirm the write." />
</p>

[Replay the request](https://jaiminjariwala.netlify.app/raft-concepts/#request-flow) · [Key routing](sharding.go) · [Leader elections](cluster.go) · [gRPC transport](grpc_transport.go)

<a id="follow-a-write"></a>

### When do I return “saved”?

In [Agreement](https://jaiminjariwala.netlify.app/raft-concepts/#agreement), pause at step 2. The leader has written `Maya Chen` to its log. **Why do all three tables still show `Maya`?**

<p align="center">
  <img src="docs/screenshots/agreement.jpg" width="560" alt="Only the leader has recorded the new name. None of the three servers has applied it to the table yet." />
</p>

The log records a proposed change. Once one follower also saves that entry, the leader has two of the three copies. It can commit the change, update its table and return a receipt. The third server can catch up later. Deleting a key needs the same majority.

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

### Lost replies and restarts

If the leader saves a write but the reply gets lost, the client can’t tell whether it succeeded. I give each write a request ID. Retrying with the original ID, key and value returns the original receipt if the write already committed.

When I take a snapshot, I save rows and receipts together. A restarting server loads its snapshot and replays newer committed entries from its log. A follower that has fallen too far behind can install a snapshot from the leader.

<details>
<summary>How I route keys and check for stale reads</summary>

I use a 32-bit FNV-1a hash of the key’s UTF-8 bytes. With two shards, even hashes go to Shard 1 and odd hashes go to Shard 2. The controller forwards the request over gRPC. Only the three replicas in the selected shard vote.

For each read, the leader commits a fresh log entry called a read barrier before returning the applied value. An isolated former leader can’t commit that entry, so it can’t return an outdated value as verified.

[Client requests](client.go) · [Write-ahead log](storage.go) · [Snapshots](snapshot.go)

</details>

<a id="validation"></a>

## Failure tests and benchmarks

### Replaying a failure

I used a fixed seed so I could replay the same crashes and network splits. In the run below, Server 3 stopped at tick 280. Server 1 became leader at tick 295, three ticks before Server 3 came back.

<p align="center">
  <img src="docs/screenshots/failure-replay.jpg" width="560" alt="The server history shows the change in leadership on Shard 2 during the seed 42 simulation." />
</p>

The [seed 42 simulation](experiments/seed-42-1000/summary.json) included eight crashes and eight network splits. **All 1,000 operations completed.** I checked that each shard’s overlapping operations could be explained by a valid sequence and verified the rows on all six replicas after a full restart.

### How failures affected writes

Imagine thousands of viewers pausing Netflix at once. How many playback positions can the database save each second? What happens if a server fails while those saves are in progress?

In the demo, **Benchmarks → Run benchmark** starts real Go processes in a spare session slot. The test uses temporary data and leaves live rows alone. **View example** opens my recorded run without starting a benchmark.

I recorded the example on my Mac. With four workers sending 120 writes per scenario, two healthy shards handled **29.12 successful writes per second**. During a network split, that fell to **18.13**.

<p align="center">
  <img src="docs/screenshots/measurements.jpg" width="560" alt="Measured throughput for one healthy shard, two healthy shards, a stopped leader and a network split." />
</p>

When I stopped a leader, the client received 93 confirmations. I read back all 93 values after recovery. The other 27 requests had uncertain outcomes because a write can commit before the client times out.

[Benchmark results](BENCHMARKS.md) · [Failure trace](experiments/seed-42-1000/run.json) · [Raw benchmark data](benchmarks/local-validation.json)

<details>
<summary>Reproduce both runs</summary>

Run the seeded failure test from the root of `go-backend-mastery`.

```sh
go run ./17-sharded-raft-kv -mode=verify -seed=42 -operations=1000 -verify-shards=2
```

The command prints the directory containing `run.json` and `replay.html`. [Porcupine](https://github.com/anishathalye/porcupine) checks each shard’s operation history for linearizability. The runner then restarts the replicas and verifies their rows.

To measure the live database with four workers and 120 writes per scenario, run the benchmark.

```sh
go run ./17-sharded-raft-kv -mode=benchmark -operations=120 -workers=4
```

Use **Benchmarks → Run locally or open a report → Open report** to inspect `benchmark.json` for throughput and latency. The replay in the console slows down events so you can follow them.

[Experiment guide](EXPERIMENTS.md)

</details>

## The public demo

### Three visitors, three databases

If we both open the demo and I delete Maya, your copy still says Seattle. A cookie tells the gateway which database belongs to each visitor. Tabs in the same browser profile share a session.

I allow **three simultaneous sessions**. With all three spots taken, one machine runs three controllers and 18 database servers. A fourth visitor can [explore the lessons](https://jaiminjariwala.netlify.app/raft-concepts/) while waiting for a spot. Please use sample data only.

<details>
<summary>Why ten minutes?</summary>

If I start at 2:00, my session ends at 2:10 even if I refresh. If I close my last tab at 2:03, the gateway usually frees the spot around 2:05, after two minutes without a request.

A visible tab checks for updates every second. The ten-minute deadline gives another visitor a turn even when someone leaves the tab open. The gateway finishes outstanding requests, stops the processes and removes their files. The next visitor starts with five fresh rows.

[Session lifecycle](deploy/oracle/guest/main.go) · [Resource limits](deploy/oracle/public/compose.yaml)

</details>

### How I tested the visitor limit

I ran the gateway and database in Docker Desktop on an Apple M1 Pro. I started a fresh container for each run. Every second, each simulated visitor checked both shards, saved a different value under the same key and read it back. That let me check whether anyone saw another visitor’s data.

<p align="center">
  <img src="docs/screenshots/docker-flow.jpg" width="560" alt="The live demo goes through Caddy on Oracle. The local test sends requests directly to a gateway inside an offline Docker container on my Mac." />
</p>

| Visitors | Reads verified | Peak RAM | Runs within targets |
| ---: | ---: | ---: | ---: |
| 1 | 60/60 | 79.6 MiB | 2/2 |
| 2 | 120/120 | 137.3 MiB | 2/2 |
| 3 | 180/180 | 191.6 MiB | 2/2 |
| 4 | 240/240 | 240.2 MiB | 2/2 |
| 5 | 258/300 | 294.3 MiB | 0/2 |

I ran each visitor count twice for 30 seconds. The table combines verified reads across both runs and shows the higher peak memory reading. Four visitors passed both short runs. With five, the container hit its Linux task limit in a follow-up test.

I kept the public limit at three to leave room for longer sessions and restarts on the shared machine. These local runs don’t establish Oracle’s maximum capacity.

[Seven Docker screenshots](https://jaiminjariwala.netlify.app/sharded-raft-kv#docker) · [Recorded measurements](docs/visitor-test.json) · [Repeat the test](deploy/oracle/public/README.md#local-visitor-test)

### How I set up Oracle Cloud

I run the live console on one Ubuntu virtual machine in Ashburn with 1 GB of memory. Caddy accepts HTTPS requests on port 443 and forwards API calls to the session gateway. I keep the database ports private and restrict SSH to one address.

<p align="center">
  <img src="docs/screenshots/oracle-network.jpg" width="560" alt="Oracle console screenshots showing the VM, the network route, the subnet and the access rules for HTTPS and SSH. Account details and addresses are covered." />
</p>

This setup lets me demonstrate a server process failing. **If the whole VM goes down, every live session goes down with it.** The lessons on Netlify remain available.

[Eleven Oracle setup screenshots](https://jaiminjariwala.netlify.app/sharded-raft-kv#oracle) · [Public deployment](deploy/oracle/public/README.md) · [Private deployment](deploy/oracle/README.md)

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

Start at the repository root. If you skipped local setup, run `npm ci` in the web directory first.

```sh
go test -race ./17-sharded-raft-kv/...
cd 17-sharded-raft-kv/web
npm run typecheck
RAFT_API_ORIGIN=http://127.0.0.1:8084 npm run build
npm run build:concepts
```

Set `RAFT_API_ORIGIN` at build time so the production console forwards requests to the controller. The separate Concepts export goes to `.next/raft-concepts/` and runs without the controller.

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
