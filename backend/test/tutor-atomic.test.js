// Atomic writes and retry-safe attempts for the tutor (deleteChild in one transaction, idempotent submitAttempt).
process.env.STORE_BACKEND = "memory";
delete process.env.TUTOR_LLM_PROVIDER;

const test = require("node:test");
const assert = require("node:assert/strict");

const store = require("../src/store");
const auth = require("../src/services/authService");
const tutor = require("../src/services/tutorSessionService");
const reportService = require("../src/services/tutorReportService");

let counter = 0;
const newParent = async () => (await auth.register({ email: `atomic${++counter}@test.dev`, password: "secret1", name: `Parent ${counter}` })).user;
const spoken = (transcript) => ({ mode: "speech", transcript, confidence: 0.9, firstAttemptMs: 3000 });
const seen = (progress) => Object.values(progress?.words ?? {}).reduce((sum, w) => sum + w.seen, 0);

async function startAnimals(parentId) {
  const child = await tutor.createChild(parentId, { nickname: "Mimi", ageBand: "B" });
  const session = await tutor.startSession(parentId, { childId: child.id, topicId: "animals" }, { llm: null });
  return { child, session };
}

test("a retry with the same attemptId returns the stored outcome and counts nothing twice", async () => {
  const parent = await newParent();
  const { child, session } = await startAnimals(parent.id);
  const first = await tutor.submitAttempt(parent.id, session.id, { itemId: "i1", response: spoken("I see a cat"), attemptId: "att-0001-abc" });
  const progressAfterFirst = await store.tutorProgress.get(child.id);

  const retry = await tutor.submitAttempt(parent.id, session.id, { itemId: "i1", response: spoken("I see a cat"), attemptId: "att-0001-abc" });
  assert.equal(retry.replayed, true);
  assert.deepEqual(retry.result, first.result);
  assert.equal(retry.feedback, first.feedback);
  assert.equal(retry.session.current.id, "i2");
  const stored = await store.tutorSessions.get(session.id);
  assert.equal(stored.attempts.length, 1);
  assert.deepEqual(await store.tutorProgress.get(child.id), progressAfterFirst);

  // Without an id the old behaviour stays: the activity was answered, so 409.
  await assert.rejects(tutor.submitAttempt(parent.id, session.id, { itemId: "i1", response: spoken("x") }), (e) => e.status === 409);
  // An id cannot be reused for another activity, and a malformed id is refused.
  await assert.rejects(tutor.submitAttempt(parent.id, session.id, { itemId: "i2", response: spoken("a cat"), attemptId: "att-0001-abc" }), (e) => e.status === 409);
  await assert.rejects(tutor.submitAttempt(parent.id, session.id, { itemId: "i2", response: spoken("a cat"), attemptId: "bad id!" }), (e) => e.status === 400);
});

test("the last attempt's rewards come back the same on a retry", async () => {
  const parent = await newParent();
  const { session } = await startAnimals(parent.id);
  const answers = ["I see a cat", "a cat", null, "yes", "I like tigers"];
  let last;
  for (const [i, text] of answers.entries()) {
    const response = text === null ? { mode: "picture", choiceId: "dog", firstAttemptMs: 2000 } : spoken(text);
    last = await tutor.submitAttempt(parent.id, session.id, { itemId: `i${i + 1}`, response, attemptId: `lesson-step-${i + 1}` });
  }
  assert.equal(last.done, true);
  assert.ok(last.rewards);
  const retry = await tutor.submitAttempt(parent.id, session.id, { itemId: "i5", response: spoken("I like tigers"), attemptId: "lesson-step-5" });
  assert.equal(retry.done, true);
  assert.deepEqual(retry.rewards, last.rewards);
});

test("two requests for the same activity at once: one is scored, the other gets 409", async () => {
  const parent = await newParent();
  const { child, session } = await startAnimals(parent.id);
  const results = await Promise.allSettled([
    tutor.submitAttempt(parent.id, session.id, { itemId: "i1", response: spoken("I see a cat") }),
    tutor.submitAttempt(parent.id, session.id, { itemId: "i1", response: spoken("I see a cat") }),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.status, 409);
  assert.equal((await store.tutorSessions.get(session.id)).attempts.length, 1);
  const once = seen(await store.tutorProgress.get(child.id));

  // The same with one attemptId (a double tap that sent the same id twice): both get the one outcome.
  const both = await Promise.all([
    tutor.submitAttempt(parent.id, session.id, { itemId: "i2", response: spoken("a cat"), attemptId: "double-tap-1" }),
    tutor.submitAttempt(parent.id, session.id, { itemId: "i2", response: spoken("a cat"), attemptId: "double-tap-1" }),
  ]);
  assert.deepEqual(both[0].result, both[1].result);
  assert.equal(both.filter((r) => r.replayed).length, 1);
  assert.equal((await store.tutorSessions.get(session.id)).attempts.length, 2);
  assert.ok(seen(await store.tutorProgress.get(child.id)) > once);
});

test("a spoken retry with the same attemptId is not sent to the speech service again", async () => {
  const parent = await newParent();
  const { session } = await startAnimals(parent.id);
  let calls = 0;
  const transcribe = async () => { calls += 1; return { transcript: "I see a cat", confidence: 0.9 }; };
  const args = { itemId: "i1", audio: Buffer.from("x"), mime: "audio/webm", firstAttemptMs: 1000, attemptId: "voice-0001" };
  const first = await tutor.submitSpeechAttempt(parent.id, session.id, args, { transcribe });
  const retry = await tutor.submitSpeechAttempt(parent.id, session.id, args, { transcribe });
  assert.equal(calls, 1);
  assert.equal(retry.replayed, true);
  assert.equal(retry.heard, first.heard);
  assert.deepEqual(retry.result, first.result);
});

test("deleting a child is all or nothing: a failure half way keeps every row", async (t) => {
  const parent = await newParent();
  const { child, session } = await startAnimals(parent.id);
  await tutor.submitAttempt(parent.id, session.id, { itemId: "i1", response: spoken("I see a cat") });
  const before = { child: await store.tutorChildren.get(child.id), session: await store.tutorSessions.get(session.id), progress: await store.tutorProgress.get(child.id) };

  t.mock.method(reportService, "deleteReport", async () => { throw new Error("database went away"); });
  await assert.rejects(tutor.deleteChild(parent.id, child.id), /database went away/);
  assert.deepEqual(await store.tutorChildren.get(child.id), before.child);
  assert.deepEqual(await store.tutorSessions.get(session.id), before.session);
  assert.deepEqual(await store.tutorProgress.get(child.id), before.progress);

  t.mock.restoreAll();
  assert.deepEqual(await tutor.deleteChild(parent.id, child.id), { deleted: true, sessionsDeleted: 1, chatsDeleted: 0 });
  assert.equal(await store.tutorChildren.get(child.id), undefined);
  assert.equal(await store.tutorProgress.get(child.id), undefined);
});
