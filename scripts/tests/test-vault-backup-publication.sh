#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/fixture/storage"
printf 'binary' > "$work/fixture/storage/file"
cat > "$work/bin/docker" <<'EOF'
#!/usr/bin/env bash
case " $* " in
  *psql*)
    trap 'rm -f "$LOCK_MARKER"' EXIT
    while IFS= read -r line; do
      case "$line" in
        *pg_advisory_lock*) touch "$LOCK_MARKER"; echo vault-backup-lock-held ;;
        *vault-backup-lock-still-held*) [[ "${FAULT:-}" != lost_lock ]] || exit 1; echo vault-backup-lock-still-held ;;
      esac
    done ;;
  *pg_dump*) [[ -e "$LOCK_MARKER" ]] || exit 1; printf 'partial dump'; [[ "${FAULT:-}" != dump ]] ;;
  *pg_restore*) cat >/dev/null ;;
  *' tar '*)
    [[ -e "$LOCK_MARKER" ]] || exit 1
    tar -C "$FIXTURE" -cf "$FIXTURE.tar" storage
    if [[ "${FAULT:-}" == truncated_transfer ]]; then head -c 700 "$FIXTURE.tar"; exit 0; fi
    cat "$FIXTURE.tar"
    if [[ "${FAULT:-}" == corrupt_transfer ]]; then printf '%064d' 0
    else sha256sum "$FIXTURE.tar" | cut -c1-64 | tr -d '\n'; fi ;;
  *) exit 1 ;;
esac
EOF
chmod +x "$work/bin/docker"
export PATH="$work/bin:$PATH" FIXTURE="$work/fixture" LOCK_MARKER="$work/lock-held"
out="$work/bundle"
if FAULT=dump bash "$repo/scripts/backup-vault-bundle.sh" "$out" > "$work/log" 2>&1; then
  echo 'failed dump was accepted' >&2; exit 1
fi
[[ ! -e "$out" ]] || { echo 'failed dump published a bundle' >&2; exit 1; }
[[ ! -e "$out.partial" ]] || { echo 'failed dump left a partial bundle' >&2; exit 1; }
if FAULT=lost_lock bash "$repo/scripts/backup-vault-bundle.sh" "$out" > "$work/log" 2>&1; then
  echo 'backup published after losing its lock session' >&2; exit 1
fi
[[ ! -e "$out" && ! -e "$out.partial" ]] || { echo 'lost lock left a published or partial bundle' >&2; exit 1; }
if FAULT=corrupt_transfer bash "$repo/scripts/backup-vault-bundle.sh" "$out" > "$work/log" 2>&1; then
  echo 'backup accepted a vault transfer with a mismatched source checksum' >&2; exit 1
fi
[[ ! -e "$out" && ! -e "$out.partial" ]] || { echo 'corrupt transfer left a published or partial bundle' >&2; exit 1; }
if FAULT=truncated_transfer bash "$repo/scripts/backup-vault-bundle.sh" "$out" > "$work/log" 2>&1; then
  echo 'backup accepted a truncated vault transfer' >&2; exit 1
fi
[[ ! -e "$out" && ! -e "$out.partial" ]] || { echo 'truncated transfer left a published or partial bundle' >&2; exit 1; }
mkdir "$out.partial"
printf preserve > "$out.partial/owner"
if bash "$repo/scripts/backup-vault-bundle.sh" "$out" > "$work/log" 2>&1; then
  echo 'concurrent partial directory was accepted' >&2; exit 1
fi
[[ "$(cat "$out.partial/owner")" == preserve ]] || { echo 'another backup was altered' >&2; exit 1; }
rm -r "$out.partial"
bash "$repo/scripts/backup-vault-bundle.sh" "$out" > "$work/log" 2>&1
(cd "$out" && grep -E '^[0-9a-f]{64}  ' MANIFEST | sha256sum -c --quiet)
echo 'Backup publication regression passed.'
