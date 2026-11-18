#!/bin/bash
set -euo pipefail

source=/srv/shl-cms-source
data=/srv/shl-cms
remote=$(/usr/bin/git -C "$source" ls-remote origin refs/heads/main | /usr/bin/cut -f1)
[[ -n "$remote" ]] || { echo 'Could not read source revision' >&2; exit 1; }
published=$(/usr/bin/cat "$data/code-revision" 2>/dev/null || true)
if [[ "$remote" != "$published" ]]; then
  /usr/local/bin/shl-cms-build
  echo "$(date -u +%FT%TZ) deployed $remote"
else
  echo "$(date -u +%FT%TZ) current $published"
fi
