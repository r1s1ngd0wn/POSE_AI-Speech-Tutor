// Stored Free talk conversations.
//
// Why these are stored at all: a conversation is where lesson vocabulary either does or does not come
// back in the child's own speech, and that is the one thing a lesson score cannot show. The parent can
// read a conversation back and delete it (FR-17), the consent text says so, and deleting the child
// profile deletes the conversations with it.
//
// What is NOT stored: audio (the recording is held for the one request that transcribes it), and the
// wording of a turn the word filter blocked — a blocked turn keeps its reason only, so a rude word or a
// phone number the child typed does not end up in the parent's view or in the database.
//
// Every number in `metrics` is computed by tutorChatMetrics from the stored turns, never by the model.

const store = require("../store");
const { newId } = require("../utils/id");
const { httpError } = require("../utils/httpError");
const metrics = require("./tutorChatMetrics");
const progressService = require("./tutorProgressService");

const LIMITS = metrics.rubric.limits;
const MAX_OPEN_MS = 2 * 60 * 60 * 1000; // a conversation left open is closed at this age, not kept growing
const KNOWN_WORDS_FROM = 20; // earlier conversations read when working out which words are new

const trim = (text) => String(text ?? "").replace(/\s+/g, " ").trim();

async function chatsOf(childId) {
  return (await store.tutorChats.valuesWhere("childId", childId)).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}

// Words this child has used in earlier conversations, for the "new words" measure.
async function knownWordsFor(childId, exceptChatId) {
  const past = (await chatsOf(childId)).filter((c) => c.id !== exceptChatId).slice(-KNOWN_WORDS_FROM);
  const seen = new Set();
  for (const chat of past) {
    for (const turn of chat.turns) {
      if (turn.role !== "child" || turn.blocked) continue;
      for (const word of metrics.splitWords(turn.text)) seen.add(word);
    }
  }
  return [...seen];
}

async function getOwnedChat(parentId, chatId) {
  const chat = await store.tutorChats.get(chatId);
  // Same answer for "missing" and "someone else's", so ids cannot be probed.
  if (!chat || chat.parentId !== parentId) throw httpError(404, "conversation not found");
  return chat;
}

// --- writing -----------------------------------------------------------------------------------

async function start(child, now = new Date().toISOString()) {
  const chat = {
    id: newId("tchat"),
    childId: child.id,
    parentId: child.parentId,
    ageBand: child.ageBand,
    startedAt: now,
    endedAt: null,
    status: "active",
    turns: [],
    metrics: null,
  };
  await store.tutorChats.set(chat.id, chat);
  return { id: chat.id, startedAt: chat.startedAt };
}

// The open conversation a turn belongs to. A chatId that is missing, finished, too old or someone
// else's is refused rather than silently starting a new one, so turns never land in the wrong record.
async function openChat(parentId, child, chatId) {
  const chat = await getOwnedChat(parentId, chatId);
  if (chat.childId !== child.id) throw httpError(404, "conversation not found");
  if (chat.status !== "active") throw httpError(409, "This conversation has finished.", "CHAT_FINISHED");
  if (Date.now() - new Date(chat.startedAt).getTime() > MAX_OPEN_MS) throw httpError(409, "This conversation has finished.", "CHAT_FINISHED");
  return chat;
}

// One exchange: what the child said (or why it was blocked) and what Momo answered.
// childTurn: { text, source, speakingMs?, thinkMs?, words?, blocked? }
async function appendTurns(chatId, { childTurn, momoReply }, now = new Date().toISOString()) {
  return store.transaction(async () => {
    await store.lock(`tutor_chat:${chatId}`);
    const chat = await store.tutorChats.get(chatId);
    if (!chat || chat.status !== "active") return null;

    const turns = [...chat.turns];
    if (childTurn) {
      const text = trim(childTurn.text);
      turns.push({
        role: "child",
        // A blocked turn keeps its reason, never its wording.
        text: childTurn.blocked ? "" : metrics.splitWords(text).length > LIMITS.maxWordsPerTurn ? text.split(/\s+/).slice(0, LIMITS.maxWordsPerTurn).join(" ") : text,
        at: now,
        source: childTurn.source === "voice" ? "voice" : "text",
        ...(childTurn.blocked ? { blocked: childTurn.blocked } : {}),
        ...(Number.isFinite(childTurn.speakingMs) ? { speakingMs: Math.min(childTurn.speakingMs, 120000) } : {}),
        ...(Number.isFinite(childTurn.thinkMs) && childTurn.thinkMs >= 0 ? { thinkMs: Math.min(childTurn.thinkMs, 300000) } : {}),
        ...(Array.isArray(childTurn.words) && childTurn.words.length ? { words: childTurn.words.slice(0, LIMITS.maxWordsPerTurn) } : {}),
      });
    }
    if (momoReply) turns.push({ role: "momo", text: trim(momoReply), at: new Date().toISOString() });

    chat.turns = turns.slice(-LIMITS.maxTurnsStored);
    await store.tutorChats.set(chat.id, chat);
    return chat;
  });
}

// Closing works out the measures and counts the conversation towards the child's streak. A conversation
// with nothing in it is deleted instead: an empty record would only clutter the parent's list.
async function finish(parentId, chatId, now = new Date().toISOString()) {
  return store.transaction(async () => {
    await store.lock(`tutor_chat:${chatId}`);
    const chat = await getOwnedChat(parentId, chatId);
    if (chat.status === "finished") return publicChat(chat);

    const spoke = chat.turns.some((t) => t.role === "child" && !t.blocked && metrics.splitWords(t.text).length);
    if (!spoke) {
      await store.tutorChats.delete(chat.id);
      return { id: chat.id, status: "discarded", metrics: null };
    }

    chat.status = "finished";
    chat.endedAt = chat.turns[chat.turns.length - 1]?.at ?? now;
    chat.metrics = metrics.measure(chat.turns, { knownWords: await knownWordsFor(chat.childId, chat.id) });
    await store.tutorChats.set(chat.id, chat);
    // Free talk counts as practice: it keeps the streak alive like a lesson does.
    await progressService.recordChatPractice(chat.childId, chat.endedAt);
    return publicChat(chat);
  });
}

// --- reading -----------------------------------------------------------------------------------

function publicChat(chat, { withTurns = false } = {}) {
  return {
    id: chat.id,
    childId: chat.childId,
    startedAt: chat.startedAt,
    endedAt: chat.endedAt,
    status: chat.status,
    metrics: chat.metrics,
    ...(withTurns
      ? { turns: chat.turns.map((t) => ({ role: t.role, text: t.blocked ? null : t.text, at: t.at, source: t.source ?? null, blocked: t.blocked ?? null })) }
      : { turnCount: chat.turns.filter((t) => t.role === "child" && !t.blocked).length }),
  };
}

async function listChats(parentId, childId, { limit = 30 } = {}) {
  const chats = (await chatsOf(childId)).filter((c) => c.parentId === parentId && c.status === "finished");
  return { chats: chats.slice(-limit).reverse().map((c) => publicChat(c)) };
}

async function getChat(parentId, chatId) {
  return publicChat(await getOwnedChat(parentId, chatId), { withTurns: true });
}

async function deleteChat(parentId, chatId) {
  await getOwnedChat(parentId, chatId);
  await store.tutorChats.delete(chatId);
  return { deleted: true };
}

async function deleteForChild(childId) {
  const chats = await chatsOf(childId);
  for (const chat of chats) await store.tutorChats.delete(chat.id);
  return chats.length;
}

// Minutes spent in Free talk today, so it counts towards the parent's daily limit like a lesson.
async function minutesToday(childId, now = new Date().toISOString()) {
  const today = progressService.dayNumber(now);
  const ms = (await chatsOf(childId))
    .filter((c) => progressService.dayNumber(c.startedAt) === today)
    .reduce((sum, c) => {
      const end = c.endedAt ?? c.turns[c.turns.length - 1]?.at ?? c.startedAt;
      return sum + Math.max(0, new Date(end).getTime() - new Date(c.startedAt).getTime());
    }, 0);
  return ms / 60000;
}

// The parent's export: the conversations in full, with blocked turns shown as blocked.
async function exportForChild(childId) {
  return (await chatsOf(childId)).map((c) => ({
    id: c.id,
    startedAt: c.startedAt,
    endedAt: c.endedAt,
    metrics: c.metrics,
    turns: c.turns.map((t) => ({ role: t.role, at: t.at, text: t.blocked ? null : t.text, blocked: t.blocked ?? null })),
  }));
}

module.exports = {
  start, openChat, appendTurns, finish, listChats, getChat, deleteChat, deleteForChild,
  minutesToday, exportForChild, getOwnedChat, knownWordsFor, publicChat, rubric: metrics.rubric,
};
