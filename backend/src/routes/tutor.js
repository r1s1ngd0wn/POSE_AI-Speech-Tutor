const express = require("express");
const requireAuth = require("../middleware/requireAuth");
const requireRole = require("../middleware/requireRole");
const { rateLimit } = require("../middleware/security");
const tutor = require("../services/tutorSessionService");
const lessons = require("../services/tutorLessonService");
const reportService = require("../services/tutorReportService");
const privacy = require("../services/tutorPrivacyService");
const review = require("../services/tutorReviewService");
const speech = require("../services/tutorSpeechService");
const chat = require("../services/tutorChatService");
const chatSessions = require("../services/tutorChatSessionService");
const { httpError } = require("../utils/httpError");
const topics = require("../data/tutorTopics.json").topics;
const topicGroups = require("../data/tutorTopics.json").groups ?? {};

const router = express.Router();
router.use(requireAuth);

// The spoken-turn route carries the few recent turns as JSON in the query, because its body is audio.
function parseHistory(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const handle = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (error) {
    if (error.retryAfterSeconds) res.setHeader("Retry-After", error.retryAfterSeconds);
    next(error);
  }
};

// Consent must be on record (current version) before a profile is created or a lesson is started (FR-02).
const consented = async (req, res, next) => {
  try {
    if (!privacy.hasConsent(await privacy.getParent(req.user.id))) throw httpError(403, "Parent consent is required first.", "CONSENT_REQUIRED");
    next();
  } catch (error) {
    next(error);
  }
};

// Routes that change profiles, show progress or change privacy need the parent PIN token (FR-04).
const pinned = async (req, res, next) => {
  try {
    await privacy.assertPinToken(req.user.id, req.headers["x-parent-pin-token"]);
    next();
  } catch (error) {
    next(error);
  }
};
const teacherOnly = requireRole("teacher", "admin");

// Starting a session or a report calls the language model, and PIN checks guard a short secret.
const startLimit = rateLimit({ windowMs: 60 * 1000, max: 10 });
const reportLimit = rateLimit({ windowMs: 60 * 1000, max: 5 });
const pinLimit = rateLimit({ windowMs: 60 * 1000, max: 20 });
const audioLimit = rateLimit({ windowMs: 60 * 1000, max: 60 });
const voiceLimit = rateLimit({ windowMs: 60 * 1000, max: 120 });
const chatLimit = rateLimit({ windowMs: 60 * 1000, max: 30 });

// The topics, and the groups the child's screen shows them in. A topic missing from every group would
// disappear from that screen, so anything ungrouped is listed last under "More".
router.get("/topics", (req, res) => {
  const list = lessons.topicIds.map((id) => ({ id, label: topics[id].label }));
  const groups = Object.entries(topicGroups).map(([id, g]) => ({ id, label: g.label, topics: g.topics.filter((t) => topics[t]) }));
  const grouped = new Set(groups.flatMap((g) => g.topics));
  const rest = list.filter((t) => !grouped.has(t.id)).map((t) => t.id);
  res.json({ topics: list, groups: rest.length ? [...groups, { id: "more", label: "More", topics: rest }] : groups });
});

// --- consent, PIN, privacy settings ---------------------------------------------------------------

router.get("/consent", (req, res) => res.json({ consent: privacy.consentText() }));

router.post("/consent", handle(async (req, res) => {
  res.status(201).json({ privacy: await privacy.recordConsent(req.user.id, req.body?.version) });
}));

router.get("/privacy", handle(async (req, res) => {
  res.json({ privacy: await privacy.getPrivacy(req.user.id) });
}));

router.post("/pin", pinLimit, handle(async (req, res) => {
  res.status(201).json({ privacy: await privacy.setPin(req.user.id, req.body) });
}));

router.post("/pin/verify", pinLimit, handle(async (req, res) => {
  res.json(await privacy.verifyPin(req.user.id, req.body?.pin));
}));

router.put("/privacy/permissions", pinned, handle(async (req, res) => {
  res.json({ privacy: await privacy.setPermissions(req.user.id, req.body) });
}));

router.put("/privacy/limit", pinned, handle(async (req, res) => {
  const minutes = req.body?.minutes === undefined ? undefined : req.body.minutes;
  if (minutes === undefined) throw httpError(400, "minutes is required (a number, or null for no limit).");
  res.json({ privacy: await privacy.setDailyLimit(req.user.id, minutes) });
}));

router.delete("/data", pinned, handle(async (req, res) => {
  res.json(await tutor.deleteAllData(req.user.id));
}));

// --- child profiles -------------------------------------------------------------------------------

// The profile picker is shown to the child, so listing needs no PIN; changing profiles does.
router.get("/children", handle(async (req, res) => {
  res.json({ children: await tutor.listChildren(req.user.id) });
}));

router.post("/children", consented, pinned, handle(async (req, res) => {
  res.status(201).json({ child: await tutor.createChild(req.user.id, req.body) });
}));

router.patch("/children/:id", pinned, handle(async (req, res) => {
  res.json({ child: await tutor.updateChild(req.user.id, req.params.id, req.body) });
}));

router.delete("/children/:id", pinned, handle(async (req, res) => {
  res.json(await tutor.deleteChild(req.user.id, req.params.id));
}));

router.get("/children/:id/progress", pinned, handle(async (req, res) => {
  res.json(await tutor.getChildProgress(req.user.id, req.params.id));
}));

router.post("/children/:id/report", pinned, reportLimit, handle(async (req, res) => {
  res.status(201).json({ report: await reportService.generateReport(req.user.id, req.params.id) });
}));

router.get("/children/:id/report", pinned, handle(async (req, res) => {
  res.json({ report: await reportService.getReport(req.user.id, req.params.id) });
}));

router.get("/children/:id/export", pinned, handle(async (req, res) => {
  res.json(await tutor.exportChildData(req.user.id, req.params.id));
}));

// --- lessons (the child plays; no PIN, but consent must be on record) ---------------------------

router.post("/sessions", consented, startLimit, handle(async (req, res) => {
  res.status(201).json({ session: await tutor.startSession(req.user.id, req.body) });
}));

router.get("/sessions/:id", handle(async (req, res) => {
  res.json({ session: await tutor.getSession(req.user.id, req.params.id) });
}));

router.post("/sessions/:id/attempts", handle(async (req, res) => {
  // attemptId (body) or the Idempotency-Key header: a retry with the same value returns the stored outcome.
  res.json(await tutor.submitAttempt(req.user.id, req.params.id, { ...req.body, attemptId: req.body?.attemptId ?? req.get("Idempotency-Key") }));
}));

router.post("/sessions/:id/finish", handle(async (req, res) => {
  res.json({ session: await tutor.finishSession(req.user.id, req.params.id) });
}));

// What Momo wears, and what the child has unlocked. The child plays with this, so no PIN is needed;
// it changes a picture and nothing that is scored.
router.put("/children/:id/costume", consented, handle(async (req, res) => {
  res.json(await tutor.wearCostume(req.user.id, req.params.id, req.body?.costume ?? null));
}));

router.get("/children/:id/wardrobe", consented, handle(async (req, res) => {
  const child = await tutor.getOwnedChild(req.user.id, req.params.id);
  res.json(await tutor.getWardrobe(child.id));
}));

// --- free talk with Momo (the child plays; no PIN, consent required) -------------------------------

// Every child message and every model reply passes the word and personal-detail filter in
// tutorChatService. The conversation is stored for the parent to read back (tutorChatSessionService),
// except the wording of a turn the filter blocked, which is never written down.
router.post("/chat/sessions", consented, chatLimit, handle(async (req, res) => {
  const child = await tutor.getOwnedChild(req.user.id, req.body?.childId);
  res.json(await chatSessions.start(child));
}));

router.post("/chat", consented, chatLimit, handle(async (req, res) => {
  const child = await tutor.getOwnedChild(req.user.id, req.body?.childId);
  // chatId is optional: without it the exchange is answered but not stored (the child is just trying it out).
  const open = req.body?.chatId ? await chatSessions.openChat(req.user.id, child, req.body.chatId) : null;
  const answer = await chat.reply({ child, message: req.body?.message, history: req.body?.history });
  if (open && req.body?.message) {
    await chatSessions.appendTurns(open.id, {
      childTurn: {
        text: req.body.message, source: req.body?.source === "voice" ? "voice" : "text",
        blocked: answer.flagged ?? null, thinkMs: Number(req.body?.thinkMs) || undefined,
      },
      momoReply: answer.reply,
    });
  }
  res.json({ ...answer, chatId: open?.id ?? null });
}));

// A spoken free-talk turn: the body is the recording, and the server transcribes it, so the measures
// are built from word timings the browser cannot provide. The audio is not stored.
router.post("/chat/audio", consented, audioLimit,
  express.raw({ type: "audio/*", limit: speech.MAX_AUDIO_BYTES }),
  handle(async (req, res) => {
    if (!req.is("audio/*") || !Buffer.isBuffer(req.body)) throw httpError(415, "Send the recording as audio.", "AUDIO_FORMAT");
    const child = await tutor.getOwnedChild(req.user.id, req.query.childId);
    const open = req.query.chatId ? await chatSessions.openChat(req.user.id, child, req.query.chatId) : null;

    let heard;
    try {
      heard = await speech.transcribe(req.body, req.get("content-type"));
    } catch (error) {
      // Silence is not a failure here: Momo asks again, and the empty turn is counted.
      if (error.code !== "NO_SPEECH_DETECTED") throw error;
      if (open) await chatSessions.appendTurns(open.id, { childTurn: { text: "", source: "voice", speakingMs: Number(req.query.speakingMs) || undefined } });
      return res.json({ heard: "", silent: true, chatId: open?.id ?? null });
    }

    const answer = await chat.reply({ child, message: heard.transcript, history: parseHistory(req.query.history) });
    if (open) {
      await chatSessions.appendTurns(open.id, {
        childTurn: {
          text: heard.transcript, source: "voice", blocked: answer.flagged ?? null,
          speakingMs: heard.durationMs ?? (Number(req.query.speakingMs) || undefined),
          thinkMs: Number(req.query.thinkMs) || undefined,
          words: heard.words ?? undefined,
        },
        momoReply: answer.reply,
      });
    }
    res.json({ ...answer, heard: answer.flagged ? "" : heard.transcript, chatId: open?.id ?? null });
  }));

router.post("/chat/sessions/:id/finish", consented, chatLimit, handle(async (req, res) => {
  res.json(await chatSessions.finish(req.user.id, req.params.id));
}));

// --- free talk, for the parent (PIN required) ---------------------------------------------------

router.get("/children/:id/chats", pinned, handle(async (req, res) => {
  const child = await tutor.getOwnedChild(req.user.id, req.params.id);
  res.json(await chatSessions.listChats(req.user.id, child.id));
}));

router.get("/chats/:id", pinned, handle(async (req, res) => {
  res.json(await chatSessions.getChat(req.user.id, req.params.id));
}));

router.delete("/chats/:id", pinned, handle(async (req, res) => {
  res.json(await chatSessions.deleteChat(req.user.id, req.params.id));
}));

// --- speech --------------------------------------------------------------------------------------

// Which speech services are on. When one is off the browser falls back to its own speech.
router.get("/speech/status", (req, res) => res.json(speech.status()));

// A spoken answer: the body is the recording (audio/*); the rest is in the query. Consent is required because
// the child's voice goes to a speech service. The audio is not stored.
router.post("/sessions/:id/attempts/audio", consented, audioLimit,
  express.raw({ type: "audio/*", limit: speech.MAX_AUDIO_BYTES }),
  handle(async (req, res) => {
    if (!req.is("audio/*") || !Buffer.isBuffer(req.body)) throw httpError(415, "Send the recording as audio.", "AUDIO_FORMAT");
    const number = (v) => (v === undefined || v === "" ? undefined : Number(v));
    res.json(await tutor.submitSpeechAttempt(req.user.id, req.params.id, {
      itemId: req.query.itemId, audio: req.body, mime: req.get("content-type"),
      firstAttemptMs: number(req.query.firstAttemptMs), attemptCount: number(req.query.attemptCount), hintUsed: req.query.hintUsed === "true",
      attemptId: req.query.attemptId ?? req.get("Idempotency-Key"),
    }));
  }));

// The tutor's voice for one line of this session (see speechLine for the allowed lines). Returns audio bytes.
router.get("/sessions/:id/speech", consented, voiceLimit, handle(async (req, res) => {
  const { text, ageBand } = await tutor.speechLine(req.user.id, req.params.id, { line: req.query.line, itemId: req.query.itemId, stars: req.query.stars });
  const voice = await speech.speak(text, { ageBand });
  res.setHeader("Content-Type", voice.contentType);
  res.setHeader("Cache-Control", "private, max-age=3600");
  res.send(voice.audio);
}));

// --- teacher review (role teacher or admin) -----------------------------------------------------

router.get("/review/summary", teacherOnly, handle(async (req, res) => {
  res.json({ summary: await review.summary(req.user.id) });
}));

router.get("/review/queue", teacherOnly, handle(async (req, res) => {
  const limit = req.query.limit === undefined ? undefined : Number(req.query.limit);
  res.json(await review.queue(req.user.id, { status: req.query.status, limit, after: req.query.after }));
}));

router.get("/review/:reviewId", teacherOnly, handle(async (req, res) => {
  res.json({ item: await review.get(req.user.id, req.params.reviewId) });
}));

router.post("/review/:reviewId/judgment", teacherOnly, handle(async (req, res) => {
  res.status(201).json({ item: await review.judge(req.user.id, req.params.reviewId, req.body) });
}));

module.exports = router;
