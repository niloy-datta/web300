#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/bundle" "$work/archive/storage"
cat > "$work/bin/docker" <<'EOF'
#!/usr/bin/env bash
case " $* " in
  *' psql '*) printf 'missing.bin|%064d|%s\n' 0 "${TEST_STATUS:-DELETED}" ;;
  *' run '*) echo synthetic-container ;;
esac
exit 0
EOF
chmod +x "$work/bin/docker"
export PATH="$work/bin:$PATH"
printf database > "$work/bundle/database.dump"
tar -C "$work/archive" -cf "$work/bundle/vault-storage.tar" storage
(cd "$work/bundle" && sha256sum database.dump vault-storage.tar > MANIFEST)
if bash "$repo/scripts/restore-vault-drill.sh" "$work/bundle" > "$work/output" 2>&1; then
  echo 'restore accepted a missing binary for a recoverable deleted document' >&2
  exit 1
fi
grep -q 'MISSING (DELETED)' "$work/output" || { cat "$work/output" >&2; exit 1; }
if TEST_STATUS=UNKNOWN bash "$repo/scripts/restore-vault-drill.sh" "$work/bundle" > "$work/output" 2>&1; then
  echo 'restore accepted an unknown lifecycle state' >&2; exit 1
fi
grep -q 'UNKNOWN lifecycle status' "$work/output" || { cat "$work/output" >&2; exit 1; }
echo 'Deleted-document restore regression passed.'
