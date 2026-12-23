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

## Automatic releases on the existing AMD VM

A push to `main` that changes `17-sharded-raft-kv/`, the root Go module files or the [workflow](../../../../.github/workflows/raft-oracle.yml) runs [Raft public demo](https://github.com/jaiminjariwala/go-backend-mastery/actions/workflows/raft-oracle.yml). The workflow runs the Go race tests, vet and the updater tests. A standard GitHub-hosted Linux runner builds the gateway, Raft binary and static UI, signs their archive with GitHub artifact attestations and updates one [rolling prerelease](https://github.com/jaiminjariwala/go-backend-mastery/releases/tag/raft-oracle). The tag stays at its original commit. Compare the release's `version.json` with the [live version](https://raft.193-122-230-228.sslip.io/version.json) to check rollout.

The [timer](auto/raft-updater.timer) checks the public version file over outbound HTTPS every three minutes. A busy demo defers the update. The [updater](auto/update.py) verifies the artifact against this repository, workflow, main ref and exact commit, then checks the signed version inside. It rejects stale builds, invalid paths and links. A short public restart switches the three mounts together. The check loads the site over HTTPS, creates a sample session and checks both leaders and all six replicas. On failure it restores the previous files and skips that build until a newer run or attempt. A health-check session expires after two idle minutes.

The updater uses the existing Always Free Micro VM, boot disk, Docker images and certificate volume. It has no Oracle API credentials, GitHub token or inbound listener. The public workflow uses standard runners with build caching disabled. It cannot provision Oracle resources. Keep the repository public and monitor the tenancy's storage and outbound traffic against [Oracle's limits](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).

### Install once on the existing public VM

The installer expects the running `raft-public` Compose project in `/home/ubuntu/raft-public` with the existing DNS name and certificate. It checks the shape, region and current configuration, copies the old Raft executable from the image as a fallback and pins the GitHub CLI by checksum. From a reviewed checkout in `17-sharded-raft-kv`, use your own SSH host alias.

```sh
set -o pipefail
git -C "$(git rev-parse --show-toplevel)" archive HEAD:17-sharded-raft-kv/deploy/oracle/public | ssh raft-demo '
  set -eu
  dir=$(mktemp -d)
  tar -xf - -C "$dir"
  sudo -n bash "$dir/auto/install.sh"
'
```

After setup the public app needs only TCP 443 inbound. Keep administrative SSH restricted. Host configuration, updater code, the private console and the separate portfolio lessons stay outside automatic app updates.

### Check or recover a release

* A green workflow means the build is published. Allow a polling interval and any active demos to finish. On the VM, inspect `systemctl list-timers raft-updater.timer` and `sudo journalctl -u raft-updater.service -n 40`.
* To retry a rejected version, rerun the workflow on the latest main revision. For a code regression, revert it on main and push. The previous files live in `~/raft-public/.previous`.
* To pause releases, run `sudo systemctl disable --now raft-updater.timer` and let any active update finish. To resume, use `sudo systemctl enable --now raft-updater.timer`. Stop the timer before deliberately taking the demo offline. From the public project directory, `sudo docker compose down` preserves the certificate volume.
