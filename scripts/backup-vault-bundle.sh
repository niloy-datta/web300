#!/usr/bin/env bash
# Coordinated local backup of Document Vault state: PostgreSQL metadata AND vault binaries.
# A PostgreSQL dump alone cannot restore documents; their bytes live in the vault_storage volume.
#
# Usage: bash scripts/backup-vault-bundle.sh <output-directory> [docker compose args...]
#
# Hold the same PostgreSQL advisory lock used by permanent purges from before the dump until
# after the archive. Immutable uploads precede their database commit; purge cannot remove a
# referenced binary while the database snapshot and archive are captured.
set -euo pipefail
die() { echo "$*" >&2; exit 1; }
out="${1:?output directory required}"; shift
out="${out%/}"
compose=(docker compose "$@")
umask 077
[[ ! -e "$out" ]] || die "Refusing to overwrite existing path: $out"
partial="$out.partial"
mkdir -p "$(dirname "$out")"
mkdir "$partial" || die "Another backup or an unfinished partial bundle exists: $partial"
lock_pid=""; lock_write=""; lock_read=""
cleanup() {
  if [[ -n "$lock_pid" ]]; then
    exec {lock_write}>&- 2>/dev/null || true
    exec {lock_read}<&- 2>/dev/null || true
    kill "$lock_pid" 2>/dev/null || true
    wait "$lock_pid" 2>/dev/null || true
  fi
  [[ ! -d "$partial" ]] || rm -rf -- "$partial"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

coproc VAULT_LOCK { exec "${compose[@]}" exec -T db sh -c 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -qAt -v ON_ERROR_STOP=1'; }
lock_pid=$VAULT_LOCK_PID; lock_read=${VAULT_LOCK[0]}; lock_write=${VAULT_LOCK[1]}
printf "%s\n" "SET lock_timeout = '120s'; SELECT pg_advisory_lock(1397247062); SELECT 'vault-backup-lock-held';" >&"$lock_write"
held=no
while IFS= read -r -t 150 -u "$lock_read" line; do
  [[ "$line" == vault-backup-lock-held ]] && { held=yes; break; }
done
[[ "$held" == yes ]] || die "Could not acquire the vault backup lock"

"${compose[@]}" exec -T db sh -c 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc --no-owner --no-acl' > "$partial/database.dump"
"${compose[@]}" exec -T db pg_restore --list < "$partial/database.dump" > /dev/null || die "Database archive is unreadable"
# Append a fixed-width source digest to the streamed tar. The FIFO lets the API container
# checksum the same bytes it sends without leaving a plaintext archive in its temporary area.
"${compose[@]}" exec -T api bash -c '
  set -euo pipefail
  hash_dir=$(mktemp -d)
  trap "rm -rf -- \"$hash_dir\"" EXIT
  mkfifo "$hash_dir/input"
  sha256sum < "$hash_dir/input" > "$hash_dir/hash" &
  hash_pid=$!
  tar -C /app/data -cf - storage | tee "$hash_dir/input"
  wait "$hash_pid"
  cut -c1-64 "$hash_dir/hash" | tr -d "\n"
' > "$partial/vault-storage.tar" || die "Vault archive transfer failed"
[[ "$(wc -c < "$partial/vault-storage.tar")" -gt 64 ]] || die "Vault archive transfer is incomplete"
source_hash="$(tail -c 64 "$partial/vault-storage.tar")"
[[ "$source_hash" =~ ^[0-9a-f]{64}$ ]] || die "Vault source checksum is missing"
truncate -s -64 "$partial/vault-storage.tar"
[[ "$(sha256sum "$partial/vault-storage.tar" | cut -d' ' -f1)" == "$source_hash" ]] || die "Vault archive transfer checksum mismatch"
tar -tf "$partial/vault-storage.tar" > /dev/null || die "Vault archive is unreadable"

printf "%s\n" "SELECT 'vault-backup-lock-still-held';" >&"$lock_write"
held=no
while IFS= read -r -t 30 -u "$lock_read" line; do
  [[ "$line" == vault-backup-lock-still-held ]] && { held=yes; break; }
done
[[ "$held" == yes ]] || die "Backup lock session was lost during the snapshot"

{
  echo "created_utc=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "source_commit=$(git rev-parse HEAD 2>/dev/null || echo unknown)"
  (cd "$partial" && sha256sum database.dump vault-storage.tar)
} > "$partial/MANIFEST"
# -T prevents nesting in an existing directory; -n preserves any competing output.
mv -T -n -- "$partial" "$out"
[[ ! -e "$partial" ]] || die "Output appeared while backup was running: $out"
echo "Vault backup bundle written to $out (database + binaries + manifest)."
echo "Encrypt before it leaves this host; prove it with scripts/restore-vault-drill.sh."
