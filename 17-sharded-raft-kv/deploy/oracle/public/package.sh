#!/usr/bin/env bash
# Run from 17-sharded-raft-kv in a clean checkout on a Linux x86-64 runner.
set -euo pipefail
out=${1:?supply an empty output directory outside the checkout}
mkdir -p "$out/release"
export GOOS=linux GOARCH=amd64 CGO_ENABLED=0
go build -trimpath -ldflags='-s -w' -o "$out/release/guest" ./deploy/oracle/guest
go build -trimpath -ldflags='-s -w' -o "$out/release/raft" .
docker build --platform linux/amd64 --target public-site --output "type=local,dest=$out/release/site" ./web

cd "$out"
test -s release/site/index.html
test -d release/site/_next/static
printf '{"commit":"%s","run":%d,"attempt":%d}\n' "${GITHUB_SHA:?}" "${GITHUB_RUN_NUMBER:?}" "${GITHUB_RUN_ATTEMPT:?}" > version.json
cp version.json release/site/
tar -C release -czf raft.tar.gz guest raft site
test "$(wc -c < raft.tar.gz)" -le 50331648
