# Private Oracle Cloud deployment

For the recruiter link, see the [separate public demo](public/README.md).

One Ubuntu VM runs the Next.js console and the Go controller. The controller starts six replicas in two shards, just like the local demo. Stopping one replica demonstrates a Raft election. Stopping the VM takes the whole demo offline.

## Reconnect from the deployment Mac

Use your own SSH profile and host alias in the examples below. Keep the profile and private key outside this repository. If the link stops working after sleep or a restart, reopen the tunnel.

```sh
ssh -fNT -F ~/.ssh/demo.conf raft-demo
```

Open [the Oracle demo](http://127.0.0.1:18083/). The app on port 8083 is your separate local copy. To close just the tunnel, run `ssh -O exit -F ~/.ssh/demo.conf raft-demo`.

If your public IP changes, replace the old SSH source in the project network's security list with the new IP followed by `/32`. Keep the rule limited to TCP port 22.

## Update the AMD Micro deployment

This VM has 1 GB of RAM. Build on your laptop and send the finished images over SSH. From the repository root, with the tunnel open, run the following in Bash or Zsh.

```sh
cd 17-sharded-raft-kv/deploy/oracle
set -o pipefail
DOCKER_DEFAULT_PLATFORM=linux/amd64 docker compose build &&
  docker image save --platform=linux/amd64 raft-oracle-web:latest raft-oracle-controller:latest |
  gzip -1 | ssh -F ~/.ssh/demo.conf -o ClearAllForwardings=yes raft-demo \
    'cd ~/raft-demo && sudo docker load && sudo docker compose up -d --no-build --pull never --wait'
curl -fsS http://127.0.0.1:18083/api/shards
```

The VM keeps its runtime settings in `~/raft-demo/compose.yaml` and data in the `raft-oracle_raft-data` volume. The command updates the images only. Back up important data separately. [Oracle can reclaim idle free VMs](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).

## Set up a new VM

- In your Oracle home region, check that the chosen Always Free VM and its boot disk fit your remaining [Always Free allowance](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm). Check the cost estimate before creating anything.
- Allow SSH from your IP only. Leave the web, API and replica ports closed. Anyone with access to the console can change rows and stop servers.
- Install [Docker Engine and the Compose plugin](https://docs.docker.com/engine/install/ubuntu/) on the VM. Use Engine 28 or newer for [loopback port publishing](https://docs.docker.com/engine/network/port-publishing/).

## Build directly on a larger VM

On an Ampere A1 VM with enough RAM for the build, run these commands from the root of this repository.

```sh
cd 17-sharded-raft-kv/deploy/oracle
sudo docker compose up --build -d --wait
curl -fsS http://127.0.0.1:8083/api/shards
```

Both shards should report three online servers and a leader. A new volume starts empty. It shares no rows with your laptop.

On your laptop, replace `VM_IP` with the VM’s address. Use the SSH key you selected when creating the VM.

```sh
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18083:127.0.0.1:8083 ubuntu@VM_IP
```

Open [the private demo](http://127.0.0.1:18083/) while the tunnel is running. Your local development server can keep using port 8083. Press Ctrl+C to close the tunnel.

## Stop and resume

From the same directory on the VM, `sudo docker compose down` stops the demo and keeps the database volume. Run `sudo docker compose up -d --wait` to resume. The volume lives on the VM’s disk, so keep a separate backup before deleting the VM or its disk.
