#!/bin/bash
set -euo pipefail
umask 022

data=/srv/shl-cms
source=/srv/shl-cms-source
site=/srv/shl-global-site
releases=/srv/shl-releases
cms_dir=/opt/shl-cms

export PATH=/opt/node24/bin:/usr/local/bin:/usr/bin:/bin

mkdir -p "$data" "$releases"
exec 9>"$data/build.lock"
flock -x 9

candidate=${1:-}
if [[ -z "$candidate" ]]; then
  candidate=$(mktemp "$data/current.XXXXXXXX.json")
  trap 'rm -f "$candidate"' EXIT
  /opt/node24/bin/node "$cms_dir/dist/server.js" export "$candidate"
fi
[[ -f "$candidate" ]] || { echo 'Content file missing' >&2; exit 1; }

if [[ -f /etc/shl-cms-build.env ]]; then
  set -a
  . /etc/shl-cms-build.env
  set +a
fi

# Source layout. Defaults keep the original behaviour (shl-global repository, website at its root).
# After the approved monorepo cutover, point /srv/shl-cms-source at shl-operations and set in
# /etc/shl-cms-build.env:  SHL_WEBSITE_SUBDIR=apps/website  (and optionally SHL_SOURCE_BRANCH).
branch=${SHL_SOURCE_BRANCH:-main}
subdir=${SHL_WEBSITE_SUBDIR:-}
[[ "$subdir" =~ ^[A-Za-z0-9._/-]*$ && "$subdir" != *..* ]] || { echo 'Invalid SHL_WEBSITE_SUBDIR' >&2; exit 1; }
[[ "$branch" =~ ^[A-Za-z0-9._/-]+$ ]] || { echo 'Invalid SHL_SOURCE_BRANCH' >&2; exit 1; }
website="$source${subdir:+/$subdir}"

/usr/bin/git -C "$source" fetch --depth=1 origin "$branch"
/usr/bin/git -C "$source" reset --hard FETCH_HEAD
[[ -f "$website/package.json" ]] || { echo "Website not found at $website" >&2; exit 1; }
/usr/bin/cp "$candidate" "$website/content/site-content.json"
export NEXT_PUBLIC_BASE_PATH=''
export NEXT_PUBLIC_SITE_URL='https://shlshl.com/'

cd "$website"
/opt/node24/bin/npm ci --prefer-offline
/opt/node24/bin/npm run build

# Verify static export output
[[ -f out/index.html && -f out/admin/index.html ]] || { echo 'Static export incomplete' >&2; exit 1; }

# Sync updated CMS server artifacts to /opt/shl-cms if it is an independent directory
if [[ -d "$cms_dir" && ! -L "$cms_dir" ]]; then
  mkdir -p "$cms_dir/dist"
  /usr/bin/cp -a ops/vps-cms/dist/* "$cms_dir/dist/" 2>/dev/null || true
  /usr/bin/cp -a ops/vps-cms/package.json "$cms_dir/" 2>/dev/null || true
fi

# Prepare atomic release
release_id="$(date -u +%Y%m%d%H%M%S)-$(/usr/bin/git -C "$source" rev-parse --short HEAD 2>/dev/null || echo 'manual')"
target_release="$releases/release-$release_id"

mkdir -p "$target_release"
/usr/bin/cp -a out/* "$target_release/"

# Validate release files before switching production
[[ -f "$target_release/index.html" && -s "$target_release/index.html" ]] || {
  echo "Validation failed: $target_release/index.html is missing or empty" >&2
  rm -rf "$target_release"
  exit 1
}
[[ -f "$target_release/admin/index.html" && -s "$target_release/admin/index.html" ]] || {
  echo "Validation failed: $target_release/admin/index.html is missing or empty" >&2
  rm -rf "$target_release"
  exit 1
}

# If live site is currently a physical directory (from legacy rsync), migrate it safely
if [[ -d "$site" && ! -L "$site" ]]; then
  legacy_backup="$releases/legacy-$(date -u +%Y%m%d%H%M%S)"
  echo "Backing up legacy site directory to $legacy_backup"
  /usr/bin/mv "$site" "$legacy_backup"
fi

# Switch production atomically via symlink
ln -sfn "$target_release" "$site.tmp"
/usr/bin/mv -T "$site.tmp" "$site"

# Prune older releases, keeping the 5 most recent for instant rollback
find "$releases" -maxdepth 1 -mindepth 1 -name 'release-*' | sort -r | tail -n +6 | xargs -r rm -rf

/usr/bin/git -C "$source" rev-parse HEAD > "$data/code-revision"
echo "$target_release" > "$data/current-release"
echo "SHL CMS build published: $target_release"
