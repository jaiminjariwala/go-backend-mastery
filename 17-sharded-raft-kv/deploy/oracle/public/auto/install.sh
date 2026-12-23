#!/usr/bin/env bash
# Run once as root on the existing public demo VM, from a reviewed checkout.
set -euo pipefail
test "$(id -u)" = 0
src=$(cd "$(dirname "$0")" && pwd)
app=/home/ubuntu/raft-public
lib=/usr/local/lib/raft-updater
cd "$app"
meta() {
  curl -fsS --noproxy '*' --max-time 5 -H 'Authorization: Bearer Oracle' \
    "http://169.254.169.254/opc/v2/instance/$1"
}
test "$(meta shape)" = VM.Standard.E2.1.Micro
case "$(meta region)" in
  iad|us-ashburn-1) ;;
  *) echo "Expected the Ashburn VM" >&2; exit 1 ;;
esac
test "$(uname -m)" = x86_64
test "$(docker compose config --format json | python3 -c 'import json, sys;print(json.load(sys.stdin)["services"]["https"]["environment"]["DEMO_HOST"])')" = raft.193-122-230-228.sslip.io
test -s site/index.html
test -x guest
docker compose config --quiet
session=$(docker compose ps -q sessions)
test -n "$session"
test -n "$(docker compose ps -q https)"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
curl -fsSL --proto '=https' --max-time 120 \
  https://github.com/cli/cli/releases/download/v2.108.0/gh_2.108.0_linux_amd64.tar.gz -o "$tmp/gh.tar.gz"
echo "09e70fd99387e52be0194131aafbac111d3404970ccc0a936f77654bba5f691e  $tmp/gh.tar.gz" | sha256sum -c -
tar -C "$tmp" -xzf "$tmp/gh.tar.gz" gh_2.108.0_linux_amd64/bin/gh
"$tmp/gh_2.108.0_linux_amd64/bin/gh" --version

# Refuse to overwrite local changes. The old stack uses /raft from the image.
check_config() {
  cmp -s "$1" "$src/../$1" || echo "$2  $1" | sha256sum -c -
}
check_config compose.yaml a95df177e39625846d51d40a09b8ca6434b09e7844326852335f6ea88304c57e
check_config Caddyfile c368ab9723528c43eacccde5be419416f48cd96f60298d1a0afae5644d9ac492
if systemctl is-active --quiet raft-updater.service; then
  echo "An update is running. Retry when it finishes." >&2
  exit 1
fi
if [[ ! -e raft ]]; then
  docker cp "$session:/raft" "$tmp/raft"
  install -m 0755 "$tmp/raft" raft
fi
test -x raft
install -d -m 0755 "$lib"
install -m 0755 "$tmp/gh_2.108.0_linux_amd64/bin/gh" "$lib/gh"
install -m 0644 "$src/update.py" "$lib/update.py"
install -m 0644 "$src"/raft-updater.{service,timer} /etc/systemd/system/
for config in compose.yaml Caddyfile; do
  if ! cmp -s "$config" "$src/../$config"; then
    cp -p "$config" "$lib/$config.before"
    install -m 0644 "$src/../$config" "$config"
  fi
done
docker compose config --quiet
systemctl daemon-reload
systemctl enable --now raft-updater.timer
systemctl start raft-updater.service
systemctl is-active raft-updater.timer
systemctl list-timers raft-updater.timer --no-pager
