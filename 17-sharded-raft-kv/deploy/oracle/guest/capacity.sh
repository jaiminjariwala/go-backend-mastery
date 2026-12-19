#!/usr/bin/env bash
# Run from a checkout of 17-sharded-raft-kv. Stdout is one JSON record per trial.
set -euo pipefail
cd "$(dirname "$0")/../../.."
tmp=$(mktemp -d)
tag="raft-capacity:local-$$"
trap 'docker image rm "$tag" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
case "$(docker info --format '{{.Architecture}}')" in
  aarch64|arm64) arch=arm64 ;;
  x86_64|amd64) arch=amd64 ;;
  *) echo "Unsupported Docker architecture" >&2; exit 1 ;;
esac
export GOOS=linux GOARCH=$arch CGO_ENABLED=0
go build -trimpath -o "$tmp/raft" .
# Only the test build can admit more than the three public sessions.
sed 's/slots \[3\]\*session/slots [5]*session/' deploy/oracle/guest/main.go > "$tmp/main.go"
grep -Fq 'slots [5]*session' "$tmp/main.go"
cp deploy/oracle/guest/capacity_test.go "$tmp/"
go test -c -trimpath -o "$tmp/probe" "$tmp/main.go" "$tmp/capacity_test.go"
printf 'FROM scratch\nCOPY raft probe /\nUSER 10001:10001\nENTRYPOINT ["/probe","-test.run=^TestGuestCapacity$","-test.timeout=100s","-test.v"]\n' > "$tmp/Dockerfile"
docker build --network none -q -t "$tag" "$tmp" >&2
revision=$(git rev-parse HEAD)
run_trial() {
    local trial=$1 n=$2 tasks=$3 diagnostic=$4
    echo "Trial $trial with $n visitors and a $tasks task limit" >&2
    docker run --rm --init --name "raft-capacity-$n-visitors-run-$trial" --network none \
      --read-only --cap-drop ALL --security-opt no-new-privileges \
      --tmpfs /tmp:size=100m,mode=1777,nosuid,nodev,noexec \
      --memory 360m --memory-swap 480m --cpus .75 --pids-limit "$tasks" \
      -e CAPACITY_DIAGNOSTIC="$diagnostic" -e GOMAXPROCS=1 -e REVISION="$revision" -e CAPACITY_VISITORS="$n" -e CAPACITY_SECONDS=30 \
      "$tag" > "$tmp/log" || { cat "$tmp/log" >&2; exit 1; }
    grep -Ev '^(CAPACITY |=== RUN|--- PASS|PASS$)' "$tmp/log" >&2
    grep '^CAPACITY ' "$tmp/log" | cut -c10-
}

case "${1:-}" in
  "")
    for trial in 1 2; do
      for n in 1 2 3 4 5; do
        run_trial "$trial" "$n" 240 no
      done
    done ;;
  --diagnose)
    # Compare Linux task counters. The larger ceiling applies only to the final local container.
    for n in 3 4 5; do run_trial diagnostic "$n" 240 yes; done
    run_trial diagnostic 5 320 yes ;;
  *) echo "Use no arguments or --diagnose" >&2; exit 2 ;;
esac
