# Live benchmark validation

Measured on November 7, 2026. This short run validates the tooling, not sustained
capacity. Background development and tests were active. Four closed-loop workers
made 120 unique-key writes per case. Warmup and read-back checks were not timed.
The runner used real HTTP routing, separate Go replica processes, gRPC, and WAL
sync. Both normal scenarios started with all three replicas responding per shard.

| Scenario | Shards | Successful ops/s | p50 ms | p95 ms | p99 ms | Errors / attempts | Acknowledged writes verified |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Normal | 1 | 21.44 | 195.44 | 216.46 | 220.47 | 0 / 120 | 120 / 120 |
| Normal | 2 | 29.12 | 116.37 | 208.00 | 217.82 | 0 / 120 | 120 / 120 |
| Leader killed | 2 | 21.13 | 198.19 | 219.02 | 223.65 | 27 / 120 | 93 / 93 |
| Network split | 2 | 18.13 | 108.54 | 203.35 | 215.63 | 4 / 120 | 116 / 116 |

Latency percentiles cover successful requests. Successful throughput includes
wall time spent on errors. A timed-out request may still commit and is not
counted as a lost acknowledged write. Each fault targets Shard 1's leader at
one third of started requests. Errors, HTTP statuses, fault timing, machine
metadata, and the first affected-shard success after the fault are in
[the raw report](benchmarks/local-validation.json).

Reproduce the same workload:

```sh
go run ./17-sharded-raft-kv -mode=benchmark -operations=120 -workers=4 -output=/tmp/raft-benchmark-validation
```

For larger measurements, increase the operation count, repeat on an idle
machine, and retain each report. Do not average away errors or present these
small samples as a throughput ceiling. See [experiment details](EXPERIMENTS.md).
