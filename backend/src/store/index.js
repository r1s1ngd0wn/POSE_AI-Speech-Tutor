// Production data lives in Supabase Postgres. Tests use isolated memory tables.
// users, usersByEmail and tokens only back the temporary memory-preview sign-in; Supabase Auth is used otherwise.
const { table, MemoryTable } = require("./table");
const { getServicePool } = require("../db/postgres");
const context = require("../context/requestContext");

const tables = {
  users: table("interviewai_users", "id"),
  usersByEmail: table("interviewai_users_by_email", "email"),
  tokens: table("interviewai_tokens", "token"),
  // AI Speaking Tutor
  tutorChildren: table("tutor_children", "id"),
  tutorSessions: table("tutor_sessions", "id"),
  tutorChats: table("tutor_chats", "id"),
  tutorProgress: table("tutor_progress", "child_id"),
  tutorReports: table("tutor_reports", "child_id"),
  tutorParents: table("tutor_parents", "parent_id"),
  tutorJudgments: table("tutor_judgments", "id"),
};

const memory = process.env.STORE_BACKEND === "memory";
let memoryQueue = Promise.resolve();

// Runs `operation` atomically: every store read and write inside it (including in nested service calls)
// commits together or not at all. A transaction started inside another one joins it.
// Postgres: one connection, BEGIN/COMMIT, the backend's own role. Memory (tests and preview): transactions
// run one at a time and the tables are restored if the operation throws.
async function transaction(operation) {
  const scope = context.getStore() ?? {};
  if (scope.storeTx || scope.memoryTx) return operation();

  if (memory) {
    const run = memoryQueue.then(async () => {
      const memoryTables = Object.values(tables).filter((t) => t instanceof MemoryTable);
      const snapshot = memoryTables.map((t) => new Map(t.data));
      try {
        return await context.run({ ...scope, memoryTx: true }, operation);
      } catch (error) {
        memoryTables.forEach((t, i) => { t.data = snapshot[i]; });
        throw error;
      }
    });
    memoryQueue = run.catch(() => {});
    return run;
  }

  const client = await getServicePool().connect();
  try {
    await client.query("BEGIN");
    const result = await context.run({ ...scope, storeTx: client }, operation);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Inside a transaction: waits until no other transaction holds the same key, and holds it until this
// transaction ends. Used so two requests cannot read-modify-write the same session or child at once.
async function lock(key) {
  const scope = context.getStore() ?? {};
  if (scope.memoryTx) return; // memory transactions already run one at a time
  if (!scope.storeTx) throw new Error("store.lock() must be called inside store.transaction()");
  await scope.storeTx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [String(key)]);
}

module.exports = { ...tables, transaction, lock };
