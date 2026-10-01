#!/bin/sh
set -eu
export API_INTERNAL_URL=http://127.0.0.1:8080
export SHL_PUBLIC_ORIGIN="https://${RENDER_EXTERNAL_HOSTNAME:?Missing Render hostname}"
export SERVER_ADDRESS=127.0.0.1
export SERVER_PORT=8080
export MFA_ENCRYPTION_KEY="$(printf '%s' "${MFA_ENCRYPTION_SEED:?Missing encryption seed}" | sha256sum | cut -d ' ' -f 1)"
export JAVA_TOOL_OPTIONS="-Xms64m -Xmx192m -XX:MaxMetaspaceSize=128m -XX:MaxDirectMemorySize=32m -XX:+UseSerialGC"
java -Dloader.main=com.shl.operations.security.ProvisionInitialAdmin -cp /app/app.jar org.springframework.boot.loader.launch.PropertiesLauncher
java -jar /app/app.jar &
api_pid=$!
web_pid=
cleanup() { kill "$api_pid" ${web_pid:+"$web_pid"} 2>/dev/null || true; }
trap cleanup EXIT
trap 'exit 143' TERM INT
attempt=0
until curl --fail --silent http://127.0.0.1:8080/actuator/health >/dev/null; do
  kill -0 "$api_pid" 2>/dev/null || { wait "$api_pid"; exit 1; }
  attempt=$((attempt + 1))
  [ "$attempt" -lt 600 ] || { echo 'API readiness timed out'; exit 1; }
  sleep 1
done
cd /app/web
node node_modules/next/dist/bin/next start -H 0.0.0.0 -p "${PORT:-10000}" &
web_pid=$!
while kill -0 "$api_pid" 2>/dev/null && kill -0 "$web_pid" 2>/dev/null; do sleep 2; done
echo 'A required application process stopped'
exit 1
