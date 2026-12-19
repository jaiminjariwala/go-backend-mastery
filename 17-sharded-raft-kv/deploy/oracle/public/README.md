# Public Raft demo

[Open the demo](https://raft.193-122-230-228.sslip.io/) · [Request flow](../../../web/public/raft-flow.svg) · [Private deployment](../README.md)

Caddy serves a static version of the same Next.js console. Only HTTPS is public. An API request goes to the session gateway in a separate Docker network. The gateway cannot mount the private database or manage Docker.

Each browser gets a random, secure, HTTP-only cookie. Tabs in one browser profile share a controller, two shards and six replica processes. A second profile gets a different cluster. Each controller owns its own ports, temporary files and test results.

* Three sessions fit on the single VM. A fourth gets a retry screen.
* Sessions last up to ten minutes. Two minutes without API traffic also releases a slot. Visible tabs poll once a second.
* Each session allows 120 API actions and one failure test every 30 seconds. Avoid personal data.
* Stopping one replica triggers an election if it led its shard. Stopping the VM interrupts every visitor.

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
