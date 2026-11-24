#!/usr/bin/env bash
# Docker integration smoke test for the corporate website + CMS (compose profile "website").
# Uses only the committed public content; publishes locally with the no-op build stand-in.
set -euo pipefail
port=${WEBSITE_PORT:-8081}
base="http://127.0.0.1:$port"
origin="$base"
compose=(docker compose --profile website)

wait_for() { for _ in $(seq 1 60); do curl -fsS "$1" >/dev/null 2>&1 && return 0; sleep 2; done; echo "Timed out: $1" >&2; return 1; }
state() { curl -fsS "$base/admin/api/state"; }
field() { python3 -c 'import json,sys; print(json.load(sys.stdin)[sys.argv[1]])' "$1"; }

"${compose[@]}" up -d --build website website-cms
wait_for "$base/"
wait_for "$base/admin/api/state"

curl -fsS "$base/" | grep -q 'Staff Login' || { echo 'Staff Login link missing from homepage' >&2; exit 1; }
curl -fsS "$base/" | grep -q "127.0.0.1:${WEB_PORT:-3000}/login" || { echo 'Staff Login does not target the workspace' >&2; exit 1; }

before=$(state)
rev=$(field revision <<<"$before")
content=$(python3 -c 'import json,sys; print(json.dumps(json.load(sys.stdin)["content"]))' <<<"$before")

# Origin and admin header are enforced.
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$base/admin/api/publish" -H 'content-type: application/json' \
  -H 'origin: https://evil.example' -H 'x-shl-admin: 1' --data "{\"content\":$content,\"baseRevision\":\"$rev\"}")
[[ "$code" == 403 ]] || { echo "Cross-origin publish returned $code" >&2; exit 1; }

# Publish an edited copy (tagline change) through the real CMS API.
edited=$(python3 -c 'import json,sys; c=json.loads(sys.argv[1]); c["settings"]["tagline"]=c["settings"]["tagline"]+" (smoke)"; print(json.dumps(c))' "$content")
published=$(curl -fsS -X POST "$base/admin/api/publish" -H 'content-type: application/json' -H "origin: $origin" -H 'x-shl-admin: 1' \
  --data "{\"content\":$edited,\"baseRevision\":\"$rev\"}")
newrev=$(field revision <<<"$published")
[[ "$newrev" != "$rev" ]] || { echo 'Publish did not create a new revision' >&2; exit 1; }

# Stale base revision is rejected (no lost updates).
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$base/admin/api/publish" -H 'content-type: application/json' -H "origin: $origin" -H 'x-shl-admin: 1' \
  --data "{\"content\":$content,\"baseRevision\":\"$rev\"}")
[[ "$code" == 409 ]] || { echo "Stale publish returned $code" >&2; exit 1; }

# Content and history survive a container restart (SQLite in the named volume).
"${compose[@]}" restart website-cms
wait_for "$base/admin/api/state"
[[ "$(state | field revision)" == "$newrev" ]] || { echo 'Published revision lost after restart' >&2; exit 1; }
count=$(curl -fsS "$base/admin/api/history" | python3 -c 'import json,sys; print(len(json.load(sys.stdin)))')
(( count >= 2 )) || { echo "Expected version history, got $count" >&2; exit 1; }

echo "Website Docker smoke passed (revision $newrev, $count versions)."
