set -eu
initdb -D /tmp/pgdata --no-locale --encoding=UTF8 --auth=trust >/dev/null
pg_ctl -D /tmp/pgdata -o "-c listen_addresses= -k /tmp" -w start >/dev/null
createdb -h /tmp synthetic_migration_check
count=0
for migration in $(find /migrations -maxdepth 1 -type f -name 'V*.sql' | sort -V); do
  psql -h /tmp -d synthetic_migration_check -v ON_ERROR_STOP=1 --single-transaction -q -f "$migration"
  count=$((count + 1))
done
expected=$(find /migrations -maxdepth 1 -type f -name 'V*.sql' | wc -l)
test "$count" -ge 27
test "$count" -eq "$expected"
tables=$(psql -h /tmp -d synthetic_migration_check -At -c "select count(*) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")
test "$tables" -gt 0
echo "Applied $count migrations to isolated temporary PostgreSQL; $tables tables created."
pg_ctl -D /tmp/pgdata -m fast -w stop >/dev/null
