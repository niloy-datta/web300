#!/bin/sh
# Local Docker stand-in for /usr/local/bin/shl-cms-build. Publishing on a developer machine
# validates the candidate content file but never builds or deploys the public website.
set -eu
candidate="${1:-}"
[ -f "$candidate" ] || { echo "Content file missing" >&2; exit 1; }
node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$candidate"
echo "Local CMS publish validated $(wc -c < "$candidate") bytes; no deployment performed."
