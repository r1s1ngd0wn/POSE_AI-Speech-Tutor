// Free talk with Momo: the child says anything, Momo answers in simple English.
//
// Safety, in this order:
//   1. Every child message is checked by moderate() before anything else. Rude, sexual, violent or
//      drug words (English and Vietnamese, also with tricks like "f.u.c.k" or "sh1t") and personal
//      details (phone numbers, e-mail, links, address, school, passwords) never reach the model.
//      Momo answers those with a fixed, kind line instead.
//   2. The model gets a strict system prompt for a 6 to 10 year old (see SYSTEM below).
//   3. The model's reply and its answer suggestions are checked by the same moderate(); anything
//      flagged, too long or malformed is replaced by a fixed reply.
//   4. Without a configured model (TUTOR_LLM_PROVIDER), a small rule-based Momo answers, so the
//      screen still works offline.
// This file stores nothing itself. The conversation text is saved by tutorChatSessionService so the
// parent can read it; the wording of a blocked message is never written, and no audio is kept.

const llm = require("./tutorLlm");
const topicsData = require("../data/tutorTopics.json");
const { httpError } = require("../utils/httpError");

const MAX_MESSAGE = 200;
const MAX_HISTORY = 8;
const CHAT_TIMEOUT_MS = Number(process.env.TUTOR_CHAT_TIMEOUT_MS) || 12000;

// --- moderation ------------------------------------------------------------------------------------

// Matched as whole words after normalising (lower case, accents removed, leetspeak undone).
const BLOCKED_EN = {
  rude: ["fuck", "fucking", "fucker", "fck", "fuk", "wtf", "shit", "shitty", "bullshit", "bitch", "bitches", "asshole", "ass", "arse", "bastard", "damn", "dammit", "crap", "dick", "dickhead", "cock", "cunt", "pussy", "slut", "whore", "hoe", "piss", "pissed", "motherfucker", "stfu", "retard", "retarded", "idiot", "stupid", "dumb", "loser", "moron", "shut up", "hate you", "nigger", "nigga", "fag", "faggot"],
  adult: ["sex", "sexy", "porn", "porno", "nude", "nudes", "naked", "boobs", "boob", "tits", "penis", "vagina", "horny", "kiss me", "girlfriend", "boyfriend", "date me", "onlyfans", "condom"],
  violence: ["kill", "killing", "killed", "murder", "gun", "guns", "shoot", "shooting", "knife", "stab", "blood", "bomb", "terrorist", "war", "fight me", "punch", "beat you", "dead", "die", "death"],
  selfharm: ["suicide", "kill myself", "hurt myself", "cut myself", "want to die", "self harm"],
  drugs: ["drug", "drugs", "weed", "cocaine", "heroin", "meth", "beer", "wine", "vodka", "alcohol", "drunk", "smoking", "cigarette", "vape", "vaping"],
};

// Vietnamese is matched on the text with its accents first (to avoid clashes such as "các" and
// "cặc"), then the unambiguous short forms on the plain text.
const BLOCKED_VI_ACCENTED = ["địt", "đụ", "lồn", "cặc", "buồi", "đéo", "đĩ", "điếm", "dâm", "đít", "chịch", "nứng", "óc chó", "ngu như", "đồ ngu", "thằng chó", "mẹ mày", "bố mày", "cút", "chết đi", "giết", "ma túy", "thuốc lắc"];
const BLOCKED_VI_PLAIN = ["dm", "dmm", "dcm", "dkm", "dmmm", "vl", "vcl", "vkl", "vloz", "clm", "cmm", "cmn", "dit me", "du me", "du ma", "vai lon", "thang cho", "ma tuy", "deo", "loz", "lon me", "dit", "djt"];

const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i", "+": "t" };

function plain(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function unleet(text) {
  return text.replace(/[013457@$!+]/g, (c) => LEET[c] || c);
}

// Several views of the text so "f u c k", "f.u.c.k", "fuuuck" and "sh1t" are all caught.
function views(text) {
  const out = [];
  // Leetspeak is undone only inside words ("sh1t"), so "gun!" stays "gun".
  for (const base of [plain(text), plain(text).replace(/(?<=[a-z])[013457@$!+]+(?=[a-z])|(?<![a-z0-9])[@$](?=[a-z])/g, (m) => unleet(m))]) {
    const words = base.replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
    const squeezed = words.replace(/([a-z])\1+/g, "$1");
    // Single letters separated by spaces or dots ("f u c k") joined back into one word.
    const joined = words.replace(/\b(?:[a-z] ){2,}[a-z]\b/g, (m) => m.replace(/ /g, ""));
    out.push(words, squeezed, joined);
  }
  return [...new Set(out)];
}

const hasPhrase = (view, phrase) => new RegExp(`(^| )${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`).test(view);

const PERSONAL = [
  /\d[\d\s.-]{5,}\d/,                     // phone numbers and other long numbers
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,         // e-mail
  /(https?:\/\/|www\.)\S+|\b\S+\.(com|vn|net|org|io)\b/i, // links
  /\b(my|our) (address|phone|number|school|password|email|home address)\b/i,
  /\b(i live (at|in|on)|my house is (at|on|in)|i go to .{0,30} school)\b/i,
  /\b(dia chi|so dien thoai|sdt|mat khau|nha em o|nha minh o|truong em)\b/,
  // A phone number said out loud. It starts with zero, so counting "one two three ..." is not caught.
  /\b(zero|oh|khong)\b([\s,.-]+(zero|oh|one|two|three|four|five|six|seven|eight|nine|khong|mot|hai|ba|bon|nam|sau|bay|tam|chin)\b){6,}/,
];

// Rude words written with symbols in place of letters ("f**k"), which the word views below cannot see.
const MASKED_RUDE = /\b(f[*#]+c?k|sh[*#]+t|b[*#]+tch)/i;

// Momo must never ask for personal details, whatever the model was told. Checked on model replies only.
const ASKS_PERSONAL = /\b(what('s| is| are) your (real |full |last |family )?(name|address|phone|number|password|email|school)|where do you (live|go to school)|which school|how old are you)\b/i;

// moderate(text) -> { ok: true } or { ok: false, reason: "rude" | "adult" | "violence" | "selfharm" | "drugs" | "personal" }
function moderate(text) {
  const raw = String(text || "").toLowerCase();
  if (BLOCKED_VI_ACCENTED.some((w) => new RegExp(`(^|[^\\p{L}])${w}([^\\p{L}]|$)`, "u").test(raw))) return { ok: false, reason: "rude" };
  if (MASKED_RUDE.test(raw)) return { ok: false, reason: "rude" };
  const p = plain(text);
  if (PERSONAL.some((re) => re.test(text) || re.test(p))) return { ok: false, reason: "personal" };
  for (const view of views(text)) {
    for (const [reason, list] of [["selfharm", BLOCKED_EN.selfharm], ...Object.entries(BLOCKED_EN).filter(([k]) => k !== "selfharm")]) {
      if (list.some((w) => hasPhrase(view, w))) return { ok: false, reason };
    }
    if (BLOCKED_VI_PLAIN.some((w) => hasPhrase(view, w))) return { ok: false, reason: "rude" };
  }
  return { ok: true };
}

// --- fixed replies -------------------------------------------------------------------------------

const SAFE_REPLY = {
  rude: { reply: "Oops! Let's use kind words. Momo likes kind words! What is your favourite animal?", suggestions: ["I like cats", "I like dogs", "I like fish"] },
  adult: { reply: "Hmm, let's talk about something fun instead! What do you like to play?", suggestions: ["I like to draw", "I like football", "I like to sing"] },
  violence: { reply: "That sounds a bit scary. Let's talk about happy things! What makes you smile?", suggestions: ["My dog", "Ice cream", "Playing with friends"] },
  selfharm: { reply: "Momo cares about you. Please tell a grown-up you trust how you feel, like your mum, dad or teacher. Do you want to talk about something nice?", suggestions: ["Yes, please", "I like the sun", "Tell me a story"] },
  drugs: { reply: "That is for grown-ups, not for us! Let's talk about yummy food. What food do you like?", suggestions: ["I like apples", "I like rice", "I like cake"] },
  personal: { reply: "Let's keep that a secret! Momo does not need your phone, address or school. What colour do you like?", suggestions: ["I like blue", "I like red", "I like pink"] },
};

const GREETING = { A: "Hi! I am Momo. Let's talk! What do you like?", B: "Hi! I'm Momo, your dragon friend. What do you want to talk about today?" };
const STARTERS = { A: ["I like cats", "I like apples", "I like blue"], B: ["Tell me about dragons", "I like football", "What do you eat?"] };

// --- offline Momo (no model configured) -------------------------------------------------------------

const CATEGORY_FOLLOW_UP = {
  animal: (w) => ({ reply: `You like ${w}s? ${cap(w)}s are so cute! What color is a ${w}?`, suggestions: ["It is brown", "It is white", "It is black"] }),
  color: (w) => ({ reply: `${cap(w)} is a pretty color! What is ${w} in your room?`, suggestions: [`My bag is ${w}`, `My toy is ${w}`, `My bed is ${w}`] }),
  food: (w) => ({ reply: `Yummy, ${w}! Momo likes ${w} too. Do you eat ${w} for breakfast?`, suggestions: ["Yes, I do", "No, I don't", "Sometimes"] }),
  sky: (w) => ({ reply: `The ${w} is in the sky! Do you see the ${w} at night or in the day?`, suggestions: ["At night", "In the day", "Both"] }),
};
const GENERIC = [
  { reply: "Wow, tell me more! What do you like to do after school?", suggestions: ["I like to play", "I like to draw", "I watch TV"] },
  { reply: "That's great! Do you have a pet?", suggestions: ["Yes, a dog", "Yes, a cat", "No, I don't"] },
  { reply: "Cool! What is your favourite food?", suggestions: ["I like pizza", "I like rice", "I like noodles"] },
  { reply: "Nice! What do you like to play with your friends?", suggestions: ["Football", "Hide and seek", "Tag"] },
  { reply: "I love talking with you! What is your favourite color?", suggestions: ["Blue", "Pink", "Green"] },
];
const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);

function offlineReply(message, turn) {
  const words = plain(message).replace(/[^a-z\s]/g, " ").split(/\s+/);
  for (const [category, list] of Object.entries(topicsData.categories)) {
    const hit = list.find((w) => words.includes(w) || words.includes(`${w}s`));
    if (hit && CATEGORY_FOLLOW_UP[category]) return CATEGORY_FOLLOW_UP[category](hit);
  }
  if (/[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(message)) {
    return { reply: "Let's try it in English! You can say: I like ... Can you try?", suggestions: ["I like dogs", "I like milk", "I like the moon"] };
  }
  return GENERIC[turn % GENERIC.length];
}

// --- the model --------------------------------------------------------------------------------------

const SYSTEM = (band, age) => `You are Momo, a friendly little orange dragon. You talk with a child${age ? ` aged ${age}` : ""} in Vietnam who is learning English (primary school).

How to talk:
- English only. Very simple words a ${band === "A" ? "6 or 7" : "8 to 10"} year old knows.
- ${band === "A" ? "At most 2 short sentences, each at most 10 words." : "At most 3 short sentences, each at most 14 words."}
- Be warm and encouraging. If the child makes a mistake, do not say it is wrong: just use the correct sentence in your reply.
- If the child writes Vietnamese, answer in simple English and show the English way to say it.
- End with one easy question so the child can answer.

Never:
- ask for or repeat the child's real name, age, address, school, phone, photos, passwords or family details;
- talk about violence, weapons, scary things, death, romance, dating, bodies, adult topics, alcohol, drugs, smoking, politics, religion, brands, money, or other apps and websites;
- use rude words, even if the child does. If the child brings up any of these, kindly change to a fun topic (animals, colors, food, games, nature, space, school fun).
- pretend to be a human or give medical, safety or other serious advice. If the child seems sad or unsafe, tell them to talk to a grown-up they trust.

Reply with JSON only: {"reply":"...","suggestions":["...","...","..."]}
"suggestions" are 3 very short answers (1 to 5 words) the child could say next.`;

function cleanHistory(history) {
  if (!Array.isArray(history)) return [];
  return history.slice(-MAX_HISTORY)
    .filter((t) => t && (t.role === "child" || t.role === "momo") && typeof t.text === "string")
    .map((t) => ({ role: t.role, text: t.text.slice(0, MAX_MESSAGE) }))
    // A child turn the filter would block is dropped, never shown to the model.
    .filter((t) => t.role === "momo" || moderate(t.text).ok);
}

function parseModel(text, band) {
  const match = String(text).match(/\{[\s\S]*\}/);
  if (!match) return null;
  let data;
  try { data = JSON.parse(match[0]); } catch { return null; }
  const reply = typeof data.reply === "string" ? data.reply.replace(/\s+/g, " ").trim() : "";
  const limit = band === "A" ? 160 : 240;
  if (!reply || reply.length > limit || /[<>{}]|https?:|www\./i.test(reply) || !moderate(reply).ok || ASKS_PERSONAL.test(reply)) return null;
  const suggestions = (Array.isArray(data.suggestions) ? data.suggestions : [])
    .filter((s) => typeof s === "string").map((s) => s.trim()).filter((s) => s && s.length <= 40 && moderate(s).ok).slice(0, 3);
  return { reply, suggestions };
}

// reply({ child, message, history }, { complete }) -> { reply, suggestions, source, flagged }
async function reply({ child, message, history = [] }, deps = {}) {
  const band = child.ageBand === "A" ? "A" : "B";
  const text = typeof message === "string" ? message.replace(/\s+/g, " ").trim() : "";
  if (!text) return { ...{ reply: GREETING[band], suggestions: STARTERS[band] }, source: "greeting", flagged: null };
  if (text.length > MAX_MESSAGE) throw httpError(400, `Say it in at most ${MAX_MESSAGE} letters.`, "MESSAGE_TOO_LONG");

  const check = moderate(text);
  if (!check.ok) return { ...SAFE_REPLY[check.reason], source: "filter", flagged: check.reason };

  const turns = cleanHistory(history);
  let fallbackReason = null;
  const started = Date.now();
  const complete = deps.complete === undefined ? (llm.status().enabled ? llm.complete : null) : deps.complete;
  if (complete) {
    const transcript = turns.map((t) => `${t.role === "child" ? "Child" : "Momo"}: ${t.text}`).join("\n");
    // A child waits for Momo, so the model gets a short time. A busy model (429/503) that answers fast
    // is tried once more; anything slower falls back to offline Momo.
    const ask = () => complete({
      system: SYSTEM(band, child.age),
      user: `${transcript ? `Conversation so far:\n${transcript}\n\n` : ""}Child: ${text}\n\nWrite Momo's next reply.`,
      promptName: "tutor-chat", promptVersion: 1, temperature: 0.6, maxTokens: 1200, json: true, timeoutMs: CHAT_TIMEOUT_MS,
    });
    try {
      let out;
      try { out = await ask(); } catch (error) {
        if (![429, 503].includes(error.upstreamStatus) || Date.now() - started > 4000) throw error;
        await new Promise((resolve) => setTimeout(resolve, 600));
        out = await ask();
      }
      const parsed = parseModel(out?.text, band);
      if (parsed) return { reply: parsed.reply, suggestions: parsed.suggestions.length ? parsed.suggestions : STARTERS[band], source: "ai", flagged: null };
      fallbackReason = "model reply was not usable (not JSON, too long or blocked by the filter)";
    } catch (error) {
      fallbackReason = `model call failed: ${error.code || "error"}${error.upstreamStatus ? ` ${error.upstreamStatus}` : ""} (${String(error.upstreamDetail || error.message || "").slice(0, 240)}, after ${Date.now() - started} ms)`;
    }
    // Development only: say why the model was not used, without the child's words or any key.
    if (process.env.NODE_ENV !== "production") console.warn(`[tutor-chat] offline reply: ${fallbackReason}`);
  }
  return { ...offlineReply(text, turns.length), source: "offline", flagged: null, ...(fallbackReason && process.env.NODE_ENV !== "production" ? { fallbackReason } : {}) };
}

module.exports = { reply, moderate, cleanHistory, parseModel, GREETING, MAX_MESSAGE };
