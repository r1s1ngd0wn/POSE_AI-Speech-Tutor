process.env.STORE_BACKEND = "memory";
delete process.env.TUTOR_LLM_PROVIDER;

const test = require("node:test");
const assert = require("node:assert/strict");

const store = require("../src/store");
const auth = require("../src/services/authService");
const tutor = require("../src/services/tutorSessionService");
const chats = require("../src/services/tutorChatSessionService");
const metrics = require("../src/services/tutorChatMetrics");
const progress = require("../src/services/tutorProgressService");

let counter = 0;
const newParent = async () => (await auth.register({ email: `chat${++counter}@test.dev`, password: "secret1", name: `Parent ${counter}` })).user;
const newChild = async (parentId) => tutor.createChild(parentId, { nickname: "Mimi", ageBand: "A" });

const turn = (role, text, at, extra = {}) => ({ role, text, at, ...extra });

test("measures: words, curriculum words, new words and talking speed come from the stored turns", () => {
  const out = metrics.measure([
    turn("momo", "Hello! What do you like?", "2026-12-04T09:00:00.000Z"),
    // The turn reaches the server when the child stops speaking, so ten seconds here is four seconds of
    // thinking and six of talking.
    turn("child", "I like the cat and the dog", "2026-12-04T09:00:10.000Z", { source: "voice", speakingMs: 6000 }),
    turn("momo", "Lovely! Tell me more.", "2026-12-04T09:00:14.000Z"),
    turn("child", "my cat is purple zebra", "2026-12-04T09:00:24.000Z", { source: "voice", speakingMs: 6000 }),
  ], { knownWords: ["i", "like", "cat", "dog", "the", "and", "my", "is"] });

  assert.equal(out.vocabulary.childTurns, 2);
  assert.equal(out.vocabulary.totalWords, 12);
  assert.equal(out.vocabulary.uniqueWords, 10); // "the" and "cat" repeat
  assert.equal(out.vocabulary.longestTurnWords, 7);
  // "purple" and "zebra" are new to this child; the rest were already known.
  assert.deepEqual(out.vocabulary.newWords.sort(), ["purple", "zebra"]);
  // "cat", "dog" and the base words are the tutor's own vocabulary; "purple" and "zebra" are not in it.
  assert.ok(out.vocabulary.curriculumWords >= 6 && out.vocabulary.curriculumWords < 10);
  assert.equal(out.fluency.wordsPerMinute, 60); // 12 words in 12 seconds
  assert.equal(out.fluency.medianThinkSeconds, 4);
  assert.equal(out.participation.momoTurns, 2);
  assert.equal(out.version, metrics.rubric.version);
  assert.equal(out.descriptiveOnly, true);
});

test("measures: a rate is not reported from a snippet, and pauses need word timings", () => {
  const tooShort = metrics.measure([turn("child", "yes", "2026-12-04T09:00:00.000Z", { source: "voice", speakingMs: 900 })]);
  assert.equal(tooShort.fluency.speakingSeconds, 0.9);
  assert.equal(tooShort.fluency.wordsPerMinute, null, "a rate from under ten seconds would be noise");
  assert.equal(tooShort.fluency.longPauses, null);

  // Six seconds of speech is enough for a rate to mean something; under five it is not reported.
  const short = metrics.measure([turn("child", "I like big cats and small dogs too", "2026-12-04T09:00:00.000Z", { source: "voice", speakingMs: 6000 })]);
  assert.equal(short.fluency.wordsPerMinute, 80); // 8 words in 6 seconds

  const timed = metrics.measure([turn("child", "I like big cats", "2026-12-04T09:00:00.000Z", {
    source: "voice",
    speakingMs: 12000,
    words: [{ word: "I", start: 0, end: 0.2 }, { word: "like", start: 0.3, end: 0.6 }, { word: "big", start: 5.0, end: 5.3 }, { word: "cats", start: 5.4, end: 5.9 }],
  })]);
  assert.equal(timed.fluency.longPauses, 1); // one gap over two seconds
  // With word timings the speaking time is first word to last, not the whole open microphone.
  assert.equal(timed.fluency.speakingSeconds, 5.9);
});

test("measures: the browser's own timing of the pause before answering wins over the server clock", () => {
  const out = metrics.measure([
    turn("momo", "What do you like?", "2026-12-04T09:00:00.000Z"),
    // Twelve seconds on the server clock, but the child sat for three before tapping the mic.
    turn("child", "I like cats", "2026-12-04T09:00:12.000Z", { source: "voice", speakingMs: 4000, thinkMs: 3000 }),
  ]);
  assert.equal(out.fluency.medianThinkSeconds, 3);
});

test("measures: typed turns give no speaking time, and silence is counted not scored", () => {
  const out = metrics.measure([
    turn("child", "hello momo", "2026-12-04T09:00:00.000Z", { source: "text" }),
    turn("child", "", "2026-12-04T09:00:10.000Z", { source: "voice", speakingMs: 3000 }),
  ]);
  assert.equal(out.fluency.speakingSeconds, 3);
  assert.equal(out.fluency.silentTurns, 1);
  assert.equal(out.vocabulary.totalWords, 2);
});

test("a blocked turn is stored as a reason only, never as words", async () => {
  const parent = await newParent();
  const child = await newChild(parent.id);
  const open = await chats.start(child);

  await chats.appendTurns(open.id, { childTurn: { text: "I like cats", source: "text" }, momoReply: "Cats are soft!" });
  await chats.appendTurns(open.id, { childTurn: { text: "my phone is 0912 345 678", source: "text", blocked: "personal" }, momoReply: "Let's talk about something else!" });

  const stored = await store.tutorChats.get(open.id);
  assert.equal(stored.turns[2].blocked, "personal");
  assert.equal(stored.turns[2].text, "");
  assert.ok(!JSON.stringify(stored).includes("0912"), "the blocked wording must not be anywhere in the record");

  const read = await chats.getChat(parent.id, open.id);
  assert.equal(read.turns[2].text, null);
  assert.equal(read.turns[2].blocked, "personal");
});

test("finishing: measures are worked out, the streak moves, and an empty conversation is discarded", async () => {
  const parent = await newParent();
  const child = await newChild(parent.id);

  const empty = await chats.start(child);
  const discarded = await chats.finish(parent.id, empty.id);
  assert.equal(discarded.status, "discarded");
  assert.equal(await store.tutorChats.get(empty.id), undefined);

  const open = await chats.start(child);
  await chats.appendTurns(open.id, { childTurn: { text: "I like cats and dogs", source: "voice", speakingMs: 11000 }, momoReply: "Lovely!" });
  const done = await chats.finish(parent.id, open.id);
  assert.equal(done.status, "finished");
  assert.equal(done.metrics.vocabulary.totalWords, 5);
  assert.equal(done.metrics.descriptiveOnly, true);

  // Free talk keeps the streak alive, but earns no stars and changes no level.
  const after = await progress.getProgress(child.id);
  assert.equal(after.streak.current, 1);
  assert.equal(after.chatsCompleted, 1);
  assert.equal(after.starsTotal, 0);
  assert.equal(after.level, 2);

  // A finished conversation takes no more turns.
  await assert.rejects(chats.openChat(parent.id, child, open.id), (e) => e.code === "CHAT_FINISHED");
});

test("new words are counted against this child's earlier conversations only", async () => {
  const parent = await newParent();
  const child = await newChild(parent.id);

  const first = await chats.start(child);
  await chats.appendTurns(first.id, { childTurn: { text: "I like cats", source: "text" }, momoReply: "Nice!" });
  await chats.finish(parent.id, first.id);

  const second = await chats.start(child);
  await chats.appendTurns(second.id, { childTurn: { text: "I like cats and rabbits", source: "text" }, momoReply: "Nice!" });
  const done = await chats.finish(parent.id, second.id);
  assert.deepEqual(done.metrics.vocabulary.newWords.sort(), ["and", "rabbits"]);
});

test("a conversation belongs to its parent: another parent cannot read, delete or add to it", async () => {
  const mine = await newParent();
  const child = await newChild(mine.id);
  const other = await newParent();
  const open = await chats.start(child);
  await chats.appendTurns(open.id, { childTurn: { text: "hello", source: "text" }, momoReply: "Hi!" });

  await assert.rejects(chats.getChat(other.id, open.id), (e) => e.status === 404);
  await assert.rejects(chats.deleteChat(other.id, open.id), (e) => e.status === 404);
  await assert.rejects(chats.openChat(other.id, child, open.id), (e) => e.status === 404);
  assert.equal((await chats.getChat(mine.id, open.id)).id, open.id);
});

test("deleting: one conversation, and all of them with the child profile; the export carries them", async () => {
  const parent = await newParent();
  const child = await newChild(parent.id);
  for (const text of ["I like cats", "I like dogs"]) {
    const open = await chats.start(child);
    await chats.appendTurns(open.id, { childTurn: { text, source: "text" }, momoReply: "Nice!" });
    await chats.finish(parent.id, open.id);
  }

  const { chats: listed } = await chats.listChats(parent.id, child.id);
  assert.equal(listed.length, 2);
  assert.equal(listed[0].turnCount, 1);

  const exported = await tutor.exportChildData(parent.id, child.id);
  assert.equal(exported.freeTalk.length, 2);
  assert.ok(exported.freeTalk[0].turns.some((t) => t.text === "I like cats"));

  await chats.deleteChat(parent.id, listed[0].id);
  assert.equal((await chats.listChats(parent.id, child.id)).chats.length, 1);

  const result = await tutor.deleteChild(parent.id, child.id);
  assert.equal(result.chatsDeleted, 1);
  assert.equal((await store.tutorChats.valuesWhere("childId", child.id)).length, 0);
});

test("free talk time counts towards the parent's daily limit", async () => {
  const parent = await newParent();
  const child = await newChild(parent.id);
  const privacy = require("../src/services/tutorPrivacyService");
  await privacy.setDailyLimit(parent.id, 10);

  const open = await chats.start(child);
  await chats.appendTurns(open.id, { childTurn: { text: "hello", source: "text" }, momoReply: "Hi!" });
  const stored = await store.tutorChats.get(open.id);
  // Pretend the conversation ran for a quarter of an hour.
  stored.startedAt = new Date(Date.now() - 15 * 60000).toISOString();
  stored.turns = stored.turns.map((t) => ({ ...t, at: new Date().toISOString() }));
  await store.tutorChats.set(stored.id, stored);

  assert.ok((await chats.minutesToday(child.id)) >= 14);
  await assert.rejects(
    tutor.startSession(parent.id, { childId: child.id, topicId: "animals" }, { llm: null }),
    (e) => e.code === "DAILY_LIMIT_REACHED",
  );
});

// --- costumes -----------------------------------------------------------------------------------

test("costumes unlock from the counters the app already keeps, and change nothing that is scored", async () => {
  const parent = await newParent();
  const child = await newChild(parent.id);

  // Three conversations unlock the sunglasses; a lesson is not needed for that one.
  for (let i = 0; i < 3; i += 1) {
    const open = await chats.start(child);
    await chats.appendTurns(open.id, { childTurn: { text: "I like cats", source: "text" }, momoReply: "Nice!" });
    await chats.finish(parent.id, open.id);
  }
  const after = await progress.getProgress(child.id);
  assert.ok(after.costumes.some((c) => c.id === "sunglasses"), "three free talks earn the sunglasses");
  assert.ok(!after.costumes.some((c) => c.id === "cape"), "30 stars have not been earned");
  assert.equal(after.starsTotal, 0, "a costume earns no stars");
  assert.equal(after.level, 2, "a costume changes no level");

  // The first costume is put on by itself; a locked one cannot be worn.
  assert.equal(after.costume, "sunglasses");
  await assert.rejects(tutor.wearCostume(parent.id, child.id, "crown"), (e) => e.code === "COSTUME_LOCKED");
  assert.deepEqual(await tutor.wearCostume(parent.id, child.id, null), { costume: null });
  assert.deepEqual(await tutor.wearCostume(parent.id, child.id, "sunglasses"), { costume: "sunglasses" });

  const wardrobe = await tutor.getWardrobe(child.id);
  assert.equal(wardrobe.costume, "sunglasses");
  assert.ok(wardrobe.locked.every((c) => c.hint), "a locked costume says how to earn it");
  assert.ok(wardrobe.locked.some((c) => c.id === "crown"));
});
