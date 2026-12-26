#!/usr/bin/env bash
# Runs on the server every 2 minutes: puts a newly published image on the air.
# If the new one does not come up healthy, the previous one returns and the bad image is
# not tried again.
set -euo pipefail
cd "$(dirname "$0")"

image=ghcr.io/carlosandre147/proxy-mat:latest
refused=state/refused
mkdir -p state

docker compose pull --quiet site
new=$(docker image inspect -f '{{.Id}}' "$image")
id=$(docker compose ps -aq site)
current=$([ -z "$id" ] || docker inspect -f '{{.Image}}' "$id")

if [ "$new" = "$current" ] || [ "$new" = "$(cat "$refused" 2>/dev/null)" ]; then exit 0; fi

if docker compose up -d --wait --wait-timeout 90 site; then
    rm -f "$refused"
    echo "live: $new"
    if [ -n "$current" ]; then docker rmi "$current" > /dev/null || true; fi
    exit 0
fi

echo "image $new did not come up" >&2
echo "$new" > "$refused"
if [ -n "$current" ]; then
    docker tag "$current" "$image"
    docker compose up -d --wait --wait-timeout 90 site
fi
exit 1
