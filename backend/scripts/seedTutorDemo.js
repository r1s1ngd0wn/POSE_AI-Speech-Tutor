// Fills the tutor tables with believable demo data for one parent account, so the UI (progress, calendar,
// words, free talk, report) has something to show without playing for days.
//
//   node scripts/seedTutorDemo.js --parent you@gmail.com            dry run: shows the plan, writes nothing
//   node scripts/seedTutorDemo.js --parent you@gmail.com --yes      writes the demo data
//   node scripts/seedTutorDemo.js --parent you@gmail.com --reset --yes   removes only what this script made
//   --parent also accepts the Supabase Auth user id. With STORE_BACKEND=memory any id works.
//   --pin 4821  also sets a parent PIN, but only if the account has none yet (never replaces a PIN).
//
// What it does and does not do:
//   - Every demo child carries seed: true, so --reset deletes those children and everything stored for them
//     (lessons, progress, conversations, report) and nothing else. Real children are never touched.
//   - It uses the vetted fallback lessons and the rule-based Momo, so it calls no AI model and costs nothing.
//   - It plays the lessons "in the past" with a fake clock (days ago), so streaks, the calendar and the
//     spaced-repetition boxes look like two weeks of practice. The clock is real again when it finishes.
//   - It records the current consent version for the parent (needed to play) but touches no other setting.

require("dotenv").config();
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };

// No model: fallback lessons, template reports and the offline Momo. Set before the services load.
delete process.env.TUTOR_LLM_PROVIDER;

const RealDate = Date;
let offsetMs = 0;
class FakeDate extends RealDate {
  constructor(...a) { if (a.length === 0) super(RealDate.now() + offsetMs); else super(...a); }
  static now() { return RealDate.now() + offsetMs; }
}

const DAY = 24 * 60 * 60 * 1000;

// Two demo children with different patterns: a younger one who is still finding her feet and an older
// one who improves. `plan` is a list of [daysAgo, topic] lessons; `talks` is [daysAgo, [what the child says]].
const CHILDREN = [
  {
    nickname: "Mimi", age: 6, avatar: "bunny", accuracy: [0.55, 0.7, 0.8], pictureTaps: 0.25,
    plan: [[13, "animals"], [12, "colors"], [10, "food"], [9, "animals"], [7, "toys"], [5, "colors"], [4, "fruit"], [2, "animals"], [0, "pets"]],
    talks: [[8, ["I like cats", "my cat is white", "I have a dog"]], [1, ["I like pizza", "red is my color"]]],
  },
  {
    nickname: "Sunny", age: 9, avatar: "lion", accuracy: [0.75, 0.88, 0.97], pictureTaps: 0.1,
    plan: [[11, "space"], [10, "sports"], [8, "music"], [6, "transport"], [5, "jobs"], [3, "sea"], [1, "space"]],
    talks: [[9, ["I like football", "I play with my friends", "my favorite team is red"]], [2, ["space is big", "I want to see the moon"]]],
  },
];

// Small deterministic generator so every run produces the same data.
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

async function resolveParent(who, pool) {
  if (process.env.STORE_BACKEND === "memory") return who;
  const sql = /^[0-9a-f-]{36}$/i.test(who) ? "select id, email from auth.users where id = $1" : "select id, email from auth.users where lower(email) = lower($1)";
  const r = await pool.query(sql, [who]);
  if (!r.rowCount) throw new Error(`No Supabase Auth user matches "${who}". Sign in once with that account first, or pass the user id.`);
  return r.rows[0].id;
}

async function main() {
  const who = value("parent");
  if (!who) { console.error("Pass --parent <email or user id>. See the header of this file."); process.exitCode = 1; return; }
  const write = flag("yes");
  const reset = flag("reset");

  let pool = null;
  if (process.env.STORE_BACKEND !== "memory") {
    const { getServicePool } = require("../src/db/postgres");
    pool = getServicePool();
    console.log("Database:", new URL(process.env.DATABASE_URL).hostname, "| Supabase project:", new URL(process.env.SUPABASE_URL).hostname.split(".")[0]);
  } else console.log("Database: in-memory store (nothing is kept after this process ends)");

  const parentId = await resolveParent(who, pool);
  const store = require("../src/store");
  const tutor = require("../src/services/tutorSessionService");
  const privacy = require("../src/services/tutorPrivacyService");
  const chatSessions = require("../src/services/tutorChatSessionService");
  const chat = require("../src/services/tutorChatService");
  const reports = require("../src/services/tutorReportService");

  const existing = (await tutor.listChildren(parentId)).filter((c) => c.seed === true);
  console.log(`Parent ${parentId}: ${existing.length} demo child profile(s) already there.`);

  if (reset) {
    console.log(`Reset: would remove ${existing.length} demo profile(s): ${existing.map((c) => c.nickname).join(", ") || "(none)"}`);
    if (!write) { console.log("Dry run. Add --yes to do it."); return; }
    for (const c of existing) console.log(" removed", c.nickname, JSON.stringify(await tutor.deleteChild(parentId, c.id)));
    return;
  }

  const real = (await tutor.listChildren(parentId)).length - existing.length;
  if (real + CHILDREN.length - existing.length > tutor.MAX_CHILDREN) throw new Error(`The account would exceed ${tutor.MAX_CHILDREN} child profiles. Remove one first.`);
  const lessons = CHILDREN.reduce((n, c) => n + c.plan.length, 0), talks = CHILDREN.reduce((n, c) => n + c.talks.length, 0);
  console.log(`Plan: ${CHILDREN.length} children (${CHILDREN.map((c) => c.nickname).join(", ")}), ${lessons} lessons over 2 weeks, ${talks} free-talk conversations, 1 report each.`);
  if (existing.length) { console.log("Demo data is already present. Run with --reset --yes first to start over."); return; }
  if (!write) { console.log("Dry run, nothing written. Add --yes to write."); return; }

  global.Date = FakeDate;
  try {
    offsetMs = -14 * DAY;
    await privacy.recordConsent(parentId, privacy.CONSENT_VERSION);
    if (value("pin")) {
      const parent = await privacy.getParent(parentId);
      if (parent.pin) console.log("PIN: the account already has one, left unchanged.");
      else { await privacy.setPin(parentId, { pin: value("pin") }); console.log("PIN: set to the one you passed.");}
    }

    for (const [ci, spec] of CHILDREN.entries()) {
      const rand = rng(1000 + ci);
      offsetMs = -14 * DAY;
      const made = await tutor.createChild(parentId, { nickname: spec.nickname, age: spec.age, avatar: spec.avatar });
      const child = { ...made, seed: true };
      await store.tutorChildren.set(child.id, child);

      // lessons, oldest first so the learner model builds up in order
      const events = [
        ...spec.plan.map(([d, topic]) => ({ d, kind: "lesson", topic })),
        ...spec.talks.map(([d, lines]) => ({ d, kind: "talk", lines })),
      ].sort((a, b) => b.d - a.d);
      let lessonNo = 0;
      for (const ev of events) {
        offsetMs = -ev.d * DAY + (9 + ci * 2) * 60 * 60 * 1000 - (RealDate.now() % DAY); // a daytime hour, in the past
        if (ev.kind === "lesson") {
          const s = await tutor.startSession(parentId, { childId: child.id, topicId: ev.topic }, { llm: null });
          const stored = await store.tutorSessions.get(s.id);
          const p = spec.accuracy[Math.min(2, Math.floor((lessonNo / spec.plan.length) * 3))];
          for (const item of stored.items) {
            offsetMs += 25 * 1000;
            const right = rand() < p;
            const correct = item.activityType === "listen_repeat" ? item.say : item.activityType === "name_picture" ? item.pictureKey : item.acceptedAnswers[0].text;
            let response;
            if (item.choices && rand() < spec.pictureTaps) response = { mode: "picture", choiceId: right ? [].concat(item.correctChoiceId)[0] : item.choices.find((c) => !([].concat(item.correctChoiceId)).includes(c.id))?.id ?? item.choices[0].id, firstAttemptMs: 3000 + Math.round(rand() * 4000) };
            else response = { mode: "speech", transcript: right ? correct : "banana", confidence: right ? 0.8 + rand() * 0.15 : 0.25 + rand() * 0.15, firstAttemptMs: 2000 + Math.round(rand() * 5000) };
            await tutor.submitAttempt(parentId, s.id, { itemId: item.id, response });
          }
          lessonNo += 1;
        } else {
          const cs = await chatSessions.start(child);
          const history = [];
          for (const line of ev.lines) {
            offsetMs += 40 * 1000;
            const a = await chat.reply({ child, message: line, history });
            history.push({ role: "child", text: line }, { role: "momo", text: a.reply });
            await chatSessions.appendTurns(cs.id, { childTurn: { text: line, source: "text", blocked: a.flagged ?? null, thinkMs: 2000 + Math.round(rand() * 4000) }, momoReply: a.reply });
          }
          await chatSessions.finish(parentId, cs.id);
        }
      }
      offsetMs = 0;
      const report = await reports.generateReport(parentId, child.id);
      const prog = await tutor.getChildProgress(parentId, child.id);
      console.log(` ${spec.nickname}: ${prog.progress.sessionsCompleted} lessons, ${prog.progress.chatsCompleted} talks, ${prog.progress.starsTotal} stars, level ${prog.progress.level}, ${prog.progress.words.length} words, streak ${prog.progress.streak.current}, ${prog.progress.stickers.length} stickers, report enoughData=${report.enoughData}`);
    }
  } finally {
    global.Date = RealDate;
    offsetMs = 0;
  }
  console.log("Done. Open the app signed in as that account (parent PIN needed for progress and reports).");
}

main().then(() => process.exit(process.exitCode || 0)).catch((e) => { console.error("Seed failed:", e.message); process.exit(1); });
