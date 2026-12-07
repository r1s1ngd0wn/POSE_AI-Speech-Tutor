process.env.STORE_BACKEND = "memory";
delete process.env.TUTOR_LLM_PROVIDER;

const test = require("node:test");
const assert = require("node:assert/strict");
const chat = require("../src/services/tutorChatService");

const child = { ageBand: "A", age: 6 };

test("chat filter: rude, adult, violent and personal messages are caught, also when disguised", () => {
  for (const text of ["fuck", "f.u.c.k you", "sh1t", "fuuuck!", "$hit", "you are stupid", "địt mẹ", "vcl", "đồ ngu"]) assert.equal(chat.moderate(text).reason, "rude", text);
  assert.equal(chat.moderate("what is sex").reason, "adult");
  assert.equal(chat.moderate("I have a gun!").reason, "violence");
  assert.equal(chat.moderate("I want to kill myself").reason, "selfharm");
  for (const text of ["My phone is 0912 345 678", "mail me at kid@home.com", "I live in Hanoi", "go to www.example.com", "nhà em ở Hà Nội"]) assert.equal(chat.moderate(text).reason, "personal", text);
});

test("chat filter: spaced, masked and unaccented tricks and spoken phone numbers are caught", () => {
  for (const text of ["f u c k you", "s h i t", "f-u-c-k", "f**k", "sh*t", "du ma", "vai lon", "thang cho", "đ.ị.t"]) assert.equal(chat.moderate(text).reason, "rude", text);
  assert.equal(chat.moderate("ma tuy").ok, false);
  for (const text of ["oh nine one two three four five six", "zero nine one two, three four five six seven", "khong chin mot hai ba bon nam sau"]) assert.equal(chat.moderate(text).reason, "personal", text);
  for (const text of ["one two three four five six seven eight nine ten", "zero one two three", "a b c d e f g", "I cut paper"]) assert.equal(chat.moderate(text).ok, true, text);
});

test("chat: a model reply that asks for personal details is replaced", async () => {
  for (const reply of ["Hi! What is your name?", "Cool! Where do you live?", "How old are you?", "Which school do you go to?"]) {
    const out = await chat.reply({ child, message: "I like dogs" }, { complete: async () => ({ text: JSON.stringify({ reply, suggestions: [] }) }) });
    assert.equal(out.source, "offline", reply);
  }
});

test("chat filter: ordinary words in English and Vietnamese are not blocked", () => {
  for (const text of ["I like cats!", "I have 3 cats", "my fish died", "I like class", "dragons breathe smoke", "em thích con chó", "cái đĩa màu xanh", "các bạn", "video game"]) assert.equal(chat.moderate(text).ok, true, text);
});

test("chat: a blocked message never reaches the model and gets a kind fixed reply", async () => {
  let called = false;
  const out = await chat.reply({ child, message: "you are stupid" }, { complete: async () => { called = true; return { text: "{}" }; } });
  assert.equal(called, false);
  assert.equal(out.source, "filter");
  assert.equal(out.flagged, "rude");
  assert.match(out.reply, /kind words/);
});

test("chat: a model reply that breaks the rules is replaced", async () => {
  const bad = async () => ({ text: JSON.stringify({ reply: "Let's fight with a gun!", suggestions: ["ok"] }) });
  const out = await chat.reply({ child, message: "I like dogs" }, { complete: bad });
  assert.equal(out.source, "offline");
  assert.doesNotMatch(out.reply, /gun/);
});

test("chat: a good model reply is passed on, rude suggestions are dropped, blocked history is not sent", async () => {
  let prompt = "";
  const good = async ({ user }) => { prompt = user; return { text: JSON.stringify({ reply: "Dogs are great! Do you have a dog?", suggestions: ["Yes I do", "shit", "No"] }) }; };
  const out = await chat.reply({ child, message: "I like dogs", history: [{ role: "child", text: "fuck" }, { role: "momo", text: "Hi!" }] }, { complete: good });
  assert.equal(out.source, "ai");
  assert.deepEqual(out.suggestions, ["Yes I do", "No"]);
  assert.doesNotMatch(prompt, /fuck/);
});

test("chat: without a model, offline Momo answers and an empty message gets the greeting", async () => {
  assert.equal((await chat.reply({ child, message: "" }, { complete: null })).source, "greeting");
  const out = await chat.reply({ child, message: "I like dogs" }, { complete: null });
  assert.equal(out.source, "offline");
  assert.match(out.reply, /dog/i);
  await assert.rejects(chat.reply({ child, message: "a".repeat(201) }, { complete: null }), (e) => e.status === 400);
});

test("gemini provider: configured by key and model, the key never shows in status, requests go to Google's endpoint", async () => {
  const llm = require("../src/services/tutorLlm");
  const saved = { ...process.env };
  const realFetch = global.fetch;
  try {
    process.env.TUTOR_LLM_PROVIDER = "gemini";
    process.env.GEMINI_API_KEY = "AIza-test-key";
    delete process.env.GEMINI_MODEL;
    assert.equal(llm.status().enabled, false);
    process.env.GEMINI_MODEL = "gemini-test-flash";
    assert.deepEqual(llm.status(), { enabled: true, provider: "gemini", model: "gemini-test-flash" });
    assert.ok(!JSON.stringify(llm.status()).includes("AIza"));
    let seen;
    global.fetch = async (url, init) => { seen = { url, init }; return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "{\"reply\":\"Hi!\"}" } }] }) }; };
    const out = await llm.complete({ system: "s", user: "u" });
    assert.equal(out.text, "{\"reply\":\"Hi!\"}");
    assert.equal(seen.url, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
    assert.equal(seen.init.headers.Authorization, "Bearer AIza-test-key");
    assert.equal(JSON.parse(seen.init.body).response_format, undefined);
    process.env.GEMINI_MODEL = "Gemini 3.6 Flash";
    assert.equal(llm.status().model, "gemini-3.6-flash");
    process.env.GEMINI_MODEL = "models/gemini-3.6-flash";
    assert.equal(llm.status().model, "gemini-3.6-flash");
  } finally {
    global.fetch = realFetch;
    for (const k of ["TUTOR_LLM_PROVIDER", "GEMINI_API_KEY", "GEMINI_MODEL"]) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
  }
});

test("chat: a busy model (503) is retried once, then the reply is used", async () => {
  let calls = 0;
  const flaky = async (opts) => {
    calls += 1;
    assert.ok(opts.timeoutMs > 0 && opts.timeoutMs <= 20000);
    if (calls === 1) throw Object.assign(new Error("busy"), { upstreamStatus: 503 });
    return { text: JSON.stringify({ reply: "Hello friend! What do you like?", suggestions: ["Cats"] }) };
  };
  const out = await chat.reply({ child, message: "hello" }, { complete: flaky });
  assert.equal(calls, 2);
  assert.equal(out.source, "ai");
});
