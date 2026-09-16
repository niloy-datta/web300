const { test } = require('node:test');
const assert = require('node:assert/strict');
const { getTableConfig } = require('drizzle-orm/pg-core');
const { customers, suppliers } = require('../dist');

test('contact mappings match the reviewed Flyway V1 columns and nullability', () =>
{
  for (const [table, name] of [[customers, "customers"], [suppliers, "suppliers"]])
  {
    const config = getTableConfig(table);
    assert.equal(config.name, name);
    const columns = Object.fromEntries(config.columns.map(column => [column.name, column]));
    assert.deepEqual(Object.keys(columns), ["id", "name", "email", "phone", "country", "created_at"]);
    assert.equal(columns.id.getSQLType(), "uuid");
    assert.equal(columns.id.primary, true);
    assert.equal(columns.name.getSQLType(), "varchar(160)");
    assert.equal(columns.name.notNull, true);
    for (const [column, width] of [["email", 254], ["phone", 60], ["country", 100]])
    {
      assert.equal(columns[column].getSQLType(), "varchar(" + width + ")");
      assert.equal(columns[column].notNull, false);
    }
    assert.equal(columns.created_at.getSQLType(), "timestamp with time zone");
    assert.equal(columns.created_at.notNull, true);
    assert.equal(columns.created_at.hasDefault, true);
  }
});
