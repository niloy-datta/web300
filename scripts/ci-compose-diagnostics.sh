#!/usr/bin/env bash
# Collects Docker Compose failure diagnostics for CI without exposing secrets.
#
# Usage: scripts/ci-compose-diagnostics.sh <output-dir> [docker compose args...]
#
# Deliberately avoids `docker compose config` and unfiltered `docker inspect`, both of
# which print container environment variables (database and MFA secrets). Only state,
# health-check probe output, exit codes and service logs are captured.
set -uo pipefail

out="${1:?output directory required}"
shift
mkdir -p "$out"
compose=(docker compose "$@")

"${compose[@]}" ps --all > "$out/compose-ps.txt" 2>&1 || true

{
  for id in $("${compose[@]}" ps --all --quiet 2>/dev/null); do
    docker inspect --format \
      '{{.Name}} status={{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}} restarts={{.RestartCount}} started={{.State.StartedAt}} finished={{.State.FinishedAt}}{{if .State.Health}} health={{.State.Health.Status}} failing_streak={{.State.Health.FailingStreak}}{{range .State.Health.Log}}
    probe exit={{.ExitCode}} at={{.End}} output={{printf "%q" .Output}}{{end}}{{end}}' "$id" 2>&1 || true
  done
} > "$out/container-state.txt"

for service in $("${compose[@]}" config --services 2>/dev/null); do
  "${compose[@]}" logs --no-color --timestamps "$service" > "$out/$service.log" 2>&1 || true
done

echo "::group::Container state and health checks"
cat "$out/compose-ps.txt" "$out/container-state.txt"
echo "::endgroup::"
for log in "$out"/*.log; do
  [[ -f "$log" ]] || continue
  name="$(basename "$log" .log)"
  echo "::group::Last 200 log lines: $name"
  tail -n 200 "$log"
  echo "::endgroup::"
done
if [[ -f "$out/api.log" ]]; then
  echo "::group::API startup failure signatures"
  grep -nE 'APPLICATION FAILED TO START|Application run failed|Caused by:|FlywayException|Exception|ERROR' "$out/api.log" | head -n 60 || true
  echo "::endgroup::"
fi
