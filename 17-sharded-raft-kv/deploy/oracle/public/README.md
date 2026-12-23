# Public Raft demo

[Open the demo](https://raft.193-122-230-228.sslip.io/) · [Request flow](../../../web/public/raft-flow.svg) · [Private deployment](../README.md)

The [portfolio](https://jaiminjariwala.netlify.app/sharded-raft-kv) and [Concepts](https://jaiminjariwala.netlify.app/raft-concepts) are static pages on Netlify. The live demo runs on one Oracle Cloud VM. Opening a lesson makes no API calls to the cluster.

[View the full Oracle screenshots](https://jaiminjariwala.netlify.app/sharded-raft-kv#oracle)

Caddy serves the live Next.js console as static files. Only HTTPS is public. An API request goes to the session gateway in a separate Docker network. The gateway cannot mount the private database or manage Docker.

## Visitor limits

Each browser gets a random, secure, HTTP-only cookie. Tabs in one browser profile share a controller, two shards and six replica processes. A second profile gets a different cluster. Each controller owns its own ports, temporary files and test results.

* The [gateway](../guest/main.go) limits the demo to three active sessions. A fourth gets a retry screen. Three controllers and 18 replicas share the [guest container](compose.yaml), with a 360 MiB memory limit, a 0.75 CPU ceiling and up to 100 MiB of temporary files. I chose this cap to leave room for the other services on the 1 GB VM. The [local Docker test](#local-visitor-test) checks this workload on my Mac. The Oracle VM’s maximum remains untested.
* A session expires after ten minutes so another visitor can take a turn. Visible tabs poll once a second even if nobody clicks. Two minutes without API traffic ends a session early. The gateway stops the processes and removes their files before it reuses the slot.
* Each session allows 120 API actions. Leave 30 seconds between starting a failure test or benchmark. Avoid personal data.
* Stopping one replica triggers an election if it led its shard. Stopping the VM interrupts every visitor.

## Interactive benchmarks

**Run benchmark** uses a spare slot for a disposable database. One benchmark can run at a time. While it runs, up to two live visitors share the machine. With all slots busy, visitors can still use **View example** to explore the recorded local run. The benchmark has its own ports, files and Raft processes. CPU and memory are shared, so timing can vary with traffic.

The gateway accepts 24 or 48 writes per scenario and 1, 2 or 4 workers. It stops the job after 105 seconds and removes temporary files. The latest report stays in the visitor’s session. The same guest container and limits apply. The test measures requests from the runner inside the container and uses temporary storage, so these times exclude the trip from a visitor’s browser and do not measure persistent disk performance.

## Local visitor test

I tested one to five simultaneous visitors on an Apple M1 Pro using Docker Desktop, Linux ARM64 and Go 1.27.0. A new offline container ran the gateway, database and HTTP clients for each trial. I changed the session count in a temporary build so the test could admit five. The public gateway still admits three.

<p align="center">
  <img src="../../../docs/screenshots/docker-flow.jpg" width="640" alt="Oracle routes HTTPS through Caddy. Inside Docker Desktop, a test client talks to a local gateway that starts a separate cluster for each cookie." />
</p>

Each visitor checked both shards once a second, wrote a distinct value to the same key and read it back. Each group ran twice for 30 seconds after startup.

| Visitors | Reads verified | Peak RAM | Runs within targets |
| ---: | ---: | ---: | ---: |
| 1 | 60/60 | 79.6 MiB | 2/2 |
| 2 | 120/120 | 137.3 MiB | 2/2 |
| 3 | 180/180 | 191.6 MiB | 2/2 |
| 4 | 240/240 | 240.2 MiB | 2/2 |
| 5 | 258/300 | 294.3 MiB | 0/2 |

The fifth visitor brought the group to its Linux task limit in a follow-up test. Docker counted 240 tasks and 20 refusals. With a temporary limit of 320, all 150 reads finished but memory peaked at 305.1 MiB. That left less than my 20% reserve. I’d test a full session with restarts on the shared VM before changing the live cap.

[Full Docker screenshots](https://jaiminjariwala.netlify.app/sharded-raft-kv#docker) · [Recorded results](../../../docs/visitor-test.json) · [Test code](../guest/capacity_test.go)

<details>
<summary>Repeat the local test</summary>

From `17-sharded-raft-kv`, use Go and a local Docker engine with cgroup v2. The [runner](../guest/capacity.sh) builds a temporary image and writes one JSON record per trial.

```sh
bash deploy/oracle/guest/capacity.sh > /tmp/raft-trials.jsonl
bash deploy/oracle/guest/capacity.sh --diagnose > /tmp/raft-diagnostics.jsonl
```

Check `Passed` for the outcome. I required every round to verify the right value within one second, p95 below 500 ms, peak memory at most 288 MiB, no swap and no out-of-memory kills. Latency includes successful read and write requests after startup. The client connects over loopback, so these times exclude the public network, HTTPS, Caddy and browser rendering.

</details>

## Publish the lessons separately

From `web/`, run `npm ci` and `npm run build:concepts`. Copy the contents of `.next/raft-concepts/` to the portfolio’s `v3/public/raft-concepts/` and build the portfolio. Its Next.js rewrite maps `/raft-concepts` to the exported HTML. The static bundle includes the same lessons used by the development console, including [Request flow](https://jaiminjariwala.netlify.app/raft-concepts#request-flow).

The public console links to the lessons from Concepts and the retry screen. When someone leaves the live console for a lesson, their cluster can expire under the normal idle rule. The private and local consoles keep the lessons available inline.

## Deploy on the existing AMD VM

Build the private controller image first. The public service reuses its executable from `raft-oracle-controller:latest`. It has no access to the private volume. Build from a clean checkout in `17-sharded-raft-kv` on your laptop.

```sh
out=$(mktemp -d)
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags='-s -w' -o "$out/guest" ./deploy/oracle/guest
docker build --platform linux/amd64 --target public-site --output "type=local,dest=$out/site" ./web
chmod 755 "$out/site"
cp deploy/oracle/public/{Caddyfile,compose.yaml} "$out/"
```

Point a DNS name at the VM. Allow TCP 443 from the internet and restrict SSH to your own address. Keep all app, controller and replica ports private. Caddy requests and renews its certificate over port 443. No load balancer is needed.

Transfer the contents of the build directory to `~/raft-public` on the VM. For a running deployment, stop the public stack before replacing its mounted binary. This ends active demos. Keep the certificate volume.

In that directory on the VM, put `DEMO_HOST=your.dns.name` in `.env` and run the following.

```sh
sudo docker compose up -d
sudo docker compose logs --tail 10 https
```

Check the HTTPS link in two browser profiles. Delete Maya in one and read Maya in the other. The second should still return Seattle. The private console should be unchanged.

To take the demo offline, run `sudo docker compose down` from `~/raft-public` and remove only the public HTTPS rule.
