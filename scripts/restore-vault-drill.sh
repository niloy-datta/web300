#!/usr/bin/env bash
# Offline restore drill for a backup-vault-bundle.sh bundle. Restores PostgreSQL into a disposable,
# network-isolated container and the binaries into a temporary directory, then proves that every
# document version's binary exists and matches its recorded SHA-256. Never touches a live system.
#
# Usage: bash scripts/restore-vault-drill.sh <bundle-directory>
#   VAULT_DRILL_MIN_VERSIONS (default 1): fail when fewer document versions are restored.
set -euo pipefail
die() { echo "RESTORE DRILL FAILED: $*" >&2; exit 1; }
bundle="${1:?bundle directory required}"
min_versions="${VAULT_DRILL_MIN_VERSIONS:-1}"
for command_name in docker sha256sum python3 openssl; do
  command -v "$command_name" > /dev/null || die "$command_name is required"
done
[[ -f "$bundle/MANIFEST" && -f "$bundle/database.dump" && -f "$bundle/vault-storage.tar" ]] || die "incomplete bundle: $bundle"
# Verify exactly one digest for each fixed payload. Never pass manifest-supplied paths
# to sha256sum: a missing entry must not silently leave a payload unchecked.
db_checksum=""; vault_checksum=""
while IFS= read -r line || [[ -n "$line" ]]; do
  if [[ "$line" =~ ^([0-9a-f]{64})\ \ (database\.dump|vault-storage\.tar)$ ]]; then
    digest="${BASH_REMATCH[1]}"; name="${BASH_REMATCH[2]}"
    if [[ "$name" == database.dump ]]; then
      [[ -z "$db_checksum" ]] || die "duplicate database checksum"
      db_checksum="$digest"
    else
      [[ -z "$vault_checksum" ]] || die "duplicate vault checksum"
      vault_checksum="$digest"
    fi
  elif [[ "$line" != *=* ]]; then
    die "invalid manifest entry"
  fi
done < "$bundle/MANIFEST"
[[ -n "$db_checksum" && -n "$vault_checksum" ]] || die "manifest must include both payload checksums"
[[ "$(sha256sum "$bundle/database.dump" | cut -d' ' -f1)" == "$db_checksum" && \
   "$(sha256sum "$bundle/vault-storage.tar" | cut -d' ' -f1)" == "$vault_checksum" ]] || die "bundle checksum mismatch"

work="$(mktemp -d)"
container="shl-vault-drill-$RANDOM-$$"
cleanup() { docker rm -f "$container" > /dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT

docker run -d --name "$container" --network none -e POSTGRES_PASSWORD="$(openssl rand -hex 24)" \
  --tmpfs /var/lib/postgresql/data postgres:17.6 > /dev/null
for _ in $(seq 1 60); do
  docker exec "$container" pg_isready -U postgres > /dev/null 2>&1 && break
  sleep 1
done
docker exec "$container" pg_isready -U postgres > /dev/null 2>&1 || die "disposable PostgreSQL did not start"
docker exec -i "$container" pg_restore -U postgres -d postgres --no-owner --no-acl --exit-on-error < "$bundle/database.dump" \
  || die "database restore failed"

python3 "$(dirname "$0")/lib/safe_vault_extract.py" "$bundle/vault-storage.tar" "$work" || die "unsafe vault archive"
root="$work/storage"
[[ -d "$root" ]] || die "vault archive does not contain storage/"

docker exec "$container" psql -U postgres -d postgres -At -F '|' -c "
  SELECT v.storage_path, v.checksum_sha256, r.status
  FROM document_versions v JOIN document_records r ON r.id = v.document_id
  ORDER BY v.storage_path" > "$work/versions.txt"

total=0; ok=0; required_missing=0; lifecycle_missing=0; mismatched=0
while IFS='|' read -r path checksum status; do
  [[ -n "$path" ]] || continue
  total=$((total + 1))
  case "$path" in /*|*..*) die "unsafe storage path in metadata: $path" ;; esac
  case "$status" in
    ACTIVE|DELETED|QUARANTINED|PURGING|PURGE_FAILED) ;;
    *) die "UNKNOWN lifecycle status '$status' for $path" ;;
  esac
  file="$root/$path"
  if [[ ! -f "$file" ]]; then
    if [[ "$status" == "ACTIVE" || "$status" == "DELETED" || "$status" == "QUARANTINED" ]]; then
      required_missing=$((required_missing + 1)); echo "MISSING ($status): $path" >&2
    else
      lifecycle_missing=$((lifecycle_missing + 1)); echo "missing, document in $status: $path"
    fi
    continue
  fi
  actual="$(sha256sum "$file" | cut -d' ' -f1)"
  if [[ "$actual" == "$checksum" ]]; then ok=$((ok + 1)); else mismatched=$((mismatched + 1)); echo "CHECKSUM MISMATCH: $path" >&2; fi
done < "$work/versions.txt"

orphans=$(comm -13 <(cut -d'|' -f1 "$work/versions.txt" | sort) <(cd "$root" && find . -type f ! -name '.*' | sed 's|^\./||' | sort) | wc -l)
echo "Restored document versions: $total; verified binaries: $ok; missing for readable documents: $required_missing;"
echo "missing for deleted/purging documents: $lifecycle_missing; checksum mismatches: $mismatched; unreferenced binaries: $orphans"
[[ "$total" -ge "$min_versions" ]] || die "expected at least $min_versions document versions, restored $total"
[[ "$required_missing" -eq 0 && "$mismatched" -eq 0 ]] || die "restored vault is inconsistent"
echo "Vault restore drill passed: database and binaries restored and cross-verified in isolation."
