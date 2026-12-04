const { Pool } = require("pg");
const context = require('../context/requestContext');

let pool;

function basePool() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required; use the connection string from Supabase > Connect");
  }
  if (!pool) pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  return pool;
}

// Runs `operation(client)` in one transaction on one pooled connection.
// asUser (default): when the request carries verified JWT claims, the transaction runs as the
// Supabase `authenticated` role with those claims, so row level security policies apply. Use it only
// for tables that have RLS policies for `authenticated`.
// asUser: false: the transaction keeps the backend's own database role. The backend-only key/value
// tables (tutor_*, interviewai_*) revoke every privilege from anon and authenticated, so the store
// must use this mode; ownership there is checked in code (parentId), not by RLS.
async function withTransaction(operation, { asUser = true } = {}) {
  const client = await basePool().connect();
  const scope = context.getStore();
  try {
    await client.query('BEGIN');
    if (asUser && scope?.claims) {
      await client.query('SET LOCAL ROLE authenticated');
      await client.query("SELECT set_config('request.jwt.claims', $1, true)", [JSON.stringify(scope.claims)]);
    }
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
}

// A query target scoped to the signed-in user (RLS applies). See withTransaction.
function getPool() {
  const pool = basePool();
  const scope = context.getStore();
  if (!scope?.claims) return pool;
  // Scope each pooled query with exactly the verified JWT claims; transaction-local settings never
  // leak to a borrower.
  return {
    query: (sql, values) => withTransaction(client => client.query(sql, values)),
  };
}

// The backend's own connection, never switched to the `authenticated` role. Used by the store.
function getServicePool() {
  return basePool();
}

async function checkConnection() {
  await getServicePool().query("SELECT 1");
}

module.exports = { getPool, getServicePool, withTransaction, checkConnection };
