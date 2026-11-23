#!/usr/bin/env bash
set -euo pipefail
repo="$(cd "$(dirname "$0")/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/bin" "$work/bundle"
cat > "$work/bin/docker" <<'EOF'
#!/usr/bin/env bash
touch "$DOCKER_MARKER"
exit 99
EOF
chmod +x "$work/bin/docker"
export PATH="$work/bin:$PATH" DOCKER_MARKER="$work/docker-called"
printf database > "$work/bundle/database.dump"
printf archive > "$work/bundle/vault-storage.tar"
dbsum="$(sha256sum "$work/bundle/database.dump" | cut -d ' ' -f 1)"
vaultsum="$(sha256sum "$work/bundle/vault-storage.tar" | cut -d ' ' -f 1)"
assert_rejected_before_docker() {
  rm -f "$DOCKER_MARKER"
  if bash "$repo/scripts/restore-vault-drill.sh" "$work/bundle" > "$work/output" 2>&1; then
    echo "invalid manifest accepted: $1" >&2; exit 1
  fi
  if [[ -e "$DOCKER_MARKER" ]]; then
    echo "invalid manifest reached Docker: $1" >&2; exit 1
  fi
}
printf '%s  database.dump\n' "$dbsum" > "$work/bundle/MANIFEST"
assert_rejected_before_docker 'missing vault checksum'
printf '%s  vault-storage.tar\n' "$vaultsum" > "$work/bundle/MANIFEST"
assert_rejected_before_docker 'missing database checksum'
printf '%s  database.dump\n%s  database.dump\n%s  vault-storage.tar\n' "$dbsum" "$dbsum" "$vaultsum" > "$work/bundle/MANIFEST"
assert_rejected_before_docker 'duplicate checksum'
printf '%s  database.dump\n%s  vault-storage.tar\n' "$dbsum" "$vaultsum" > "$work/bundle/MANIFEST"
printf changed > "$work/bundle/vault-storage.tar"
assert_rejected_before_docker 'corrupt vault'
printf archive > "$work/bundle/vault-storage.tar"
rm -f "$DOCKER_MARKER"
bash "$repo/scripts/restore-vault-drill.sh" "$work/bundle" > "$work/output" 2>&1 || true
[[ -e "$DOCKER_MARKER" ]] || { echo 'valid manifest was rejected' >&2; exit 1; }
echo 'Manifest rejection tests passed.'
