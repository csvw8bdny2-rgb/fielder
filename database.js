const fs = require('node:fs');
const path = require('node:path');

const requirePostgres = process.env.FIELDER_REQUIRE_POSTGRES === 'true';
const databaseUrl = process.env.DATABASE_URL?.trim();
if (requirePostgres && !databaseUrl) {
  throw new Error('FIELDER_REQUIRE_POSTGRES requires DATABASE_URL.');
}

if (databaseUrl) {
  const connection = new URL(databaseUrl);
  if (requirePostgres) {
    if (!['postgres:', 'postgresql:'].includes(connection.protocol)) {
      throw new Error('DATABASE_URL must use PostgreSQL.');
    }
    connection.searchParams.set('sslmode', 'verify-full');
    connection.searchParams.delete('uselibpqcompat');
  }
  process.env.DATABASE_URL = connection.toString();
  const { types } = require('pg');
  // COUNT(*) returns int8 in PostgreSQL and a number in SQLite.
  types.setTypeParser(20, value => {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : value;
  });
}

const legacy = require('./db.js');
const { db } = legacy;

// Store dates in the same ISO UTC format as dates created by JavaScript.
function postgresDateSql(sql) {
  return sql.replace(/datetime\(\s*'now'\s*(?:,\s*'([+-]?\d+\s+(?:minutes?|hours?|days?))'\s*)?\)/gi, (_, offset) => {
    const time = offset ? `(CURRENT_TIMESTAMP + INTERVAL '${offset}')` : 'CURRENT_TIMESTAMP';
    return `to_char((${time} AT TIME ZONE 'UTC'), 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
  });
}

if (db.isPg) {
  function wrap(adapter) {
    const prepare = adapter.prepare.bind(adapter);
    adapter.prepare = sql => prepare(postgresDateSql(sql));
    const exec = adapter.exec.bind(adapter);
    adapter.exec = sql => exec(postgresDateSql(sql));
    return adapter;
  }
  wrap(db);
  const transaction = db.transaction.bind(db);
  db.transaction = fn => transaction(tx => fn(wrap(tx)));
}

async function initDatabase() {
  if (!db.isPg) return legacy.initDatabase();
  const schema = fs.readFileSync(path.join(__dirname, 'postgres-schema.sql'), 'utf8');
  // Serialize schema initialization across overlapping Render deploys.
  await db.transaction(async tx => {
    await tx.prepare('SELECT pg_advisory_xact_lock(?)').get(93152841);
    await tx.exec(schema);
  });
  console.log('PostgreSQL schema ready.');
}

module.exports = { ...legacy, initDatabase };
