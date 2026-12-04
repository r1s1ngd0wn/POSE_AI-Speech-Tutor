// The tutor store against real Postgres (PGlite) with every Supabase migration applied: the backend's
// connection keeps its own role during a signed-in request (the tutor tables revoke everything from
// `authenticated`), deleteChild rolls back as one transaction, and concurrent attempts count once.
delete process.env.STORE_BACKEND;
delete process.env.TUTOR_LLM_PROVIDER;
process.env.DATABASE_URL = "postgres://pglite-unit-test";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, readdirSync } = require("node:fs");
const path = require("node:path");
const { Pool } = require("pg");
const { PGlite } = require("@electric-sql/pglite");
const { vector } = require("@electric-sql/pglite-pgvector");
const context = require("../src/context/requestContext");

// PGlite is one session, so pooled connections are handed out one at a time (like a pool of size 1).
function fakePool(db) {
  let queue = Promise.resolve();
  const acquire = () => { let release; const held = new Promise((r) => { release = r; }); const ready = queue.then(() => release); queue = queue.then(() => held); return ready; };
  const run = async (sql, values) => { const r = await db.query(sql, values); return { rows: r.rows, rowCount: r.affectedRows || r.rows.length }; };
  return {
    async connect() { const release = await acquire(); return { query: run, release }; },
    async query(sql, values) { const release = await acquire(); try { return await run(sql, values); } finally { release(); } },
  };
}

async function setup(t) {
  const db = new PGlite({ extensions: { vector } });
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
    create table auth.sessions(id uuid primary key, user_id uuid references auth.users(id), created_at timestamptz not null default now());
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    grant usage on schema auth to authenticated,service_role;
    grant execute on function auth.uid(),auth.jwt() to authenticated,service_role;
    create table storage.buckets(id text primary key,name text,public boolean);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
  `);
  const dir = path.resolve(__dirname, "../../supabase/migrations");
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) await db.exec(readFileSync(path.join(dir, file), "utf8"));
  const pool = fakePool(db);
  t.mock.method(Pool.prototype, "connect", () => pool.connect());
  t.mock.method(Pool.prototype, "query", (sql, values) => pool.query(sql, values));
  return db;
}

const PARENT = "00000000-0000-4000-8000-0000000000aa";
// What requireAuth puts in the request context for a signed-in Supabase user.
const signedIn = (fn) => context.run({ userId: PARENT, claims: { sub: PARENT, role: "authenticated" } }, fn);
const spoken = (transcript) => ({ mode: "speech", transcript, confidence: 0.9, firstAttemptMs: 3000 });

test("tutor store on real Postgres: role, transactions and retries", async (t) => {
  const db = await setup(t);
  const postgres = require("../src/db/postgres");
  const store = require("../src/store");
  const tutor = require("../src/services/tutorSessionService");
  const reportService = require("../src/services/tutorReportService");

  // The bug this fixes: the user-scoped path (SET LOCAL ROLE authenticated) cannot touch tutor tables.
  await assert.rejects(signedIn(() => postgres.withTransaction((c) => c.query("SELECT value FROM tutor_children"))), /permission denied/);

  await signedIn(async () => {
    const child = await tutor.createChild(PARENT, { nickname: "Mimi", ageBand: "B" });
    const session = await tutor.startSession(PARENT, { childId: child.id, topicId: "animals" }, { llm: null });

    // Same attemptId sent twice at once, then a retry: one stored attempt, one progress update.
    const [a, b] = await Promise.all([
      tutor.submitAttempt(PARENT, session.id, { itemId: "i1", response: spoken("I see a cat"), attemptId: "sql-attempt-1" }),
      tutor.submitAttempt(PARENT, session.id, { itemId: "i1", response: spoken("I see a cat"), attemptId: "sql-attempt-1" }),
    ]);
    assert.deepEqual(a.result, b.result);
    const progress = await store.tutorProgress.get(child.id);
    const retry = await tutor.submitAttempt(PARENT, session.id, { itemId: "i1", response: spoken("I see a cat"), attemptId: "sql-attempt-1" });
    assert.equal(retry.replayed, true);
    assert.equal((await store.tutorSessions.get(session.id)).attempts.length, 1);
    assert.deepEqual(await store.tutorProgress.get(child.id), progress);

    // Two different requests for the same activity at once: the second sees the first and gets 409.
    const both = await Promise.allSettled([
      tutor.submitAttempt(PARENT, session.id, { itemId: "i2", response: spoken("a cat") }),
      tutor.submitAttempt(PARENT, session.id, { itemId: "i2", response: spoken("a cat") }),
    ]);
    assert.deepEqual(both.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
    assert.equal((await store.tutorSessions.get(session.id)).attempts.length, 2);

    // deleteChild rolls back as a whole when one step fails.
    const original = reportService.deleteReport;
    reportService.deleteReport = async () => { throw new Error("boom"); };
    try {
      await assert.rejects(tutor.deleteChild(PARENT, child.id), /boom/);
    } finally { reportService.deleteReport = original; }
    assert.ok(await store.tutorChildren.get(child.id));
    assert.ok(await store.tutorSessions.get(session.id));
    assert.ok(await store.tutorProgress.get(child.id));

    assert.deepEqual(await tutor.deleteChild(PARENT, child.id), { deleted: true, sessionsDeleted: 1, chatsDeleted: 0 });
  });
  for (const table of ["tutor_children", "tutor_sessions", "tutor_progress"]) {
    assert.equal((await db.query(`select count(*)::int as n from ${table}`)).rows[0].n, 0, table);
  }
});
