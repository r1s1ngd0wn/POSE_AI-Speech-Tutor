// Measures one Free talk conversation (data/tutorChatRubric.json).
//
// Everything here is a deterministic function of the stored turns and the versioned rubric: the
// language model writes Momo's replies, but it never produces, weights or changes a number below.
// The measures are descriptive, not a grade — see the rubric's note before quoting them anywhere.
//
// Turn shape (as tutorChatSessionService stores it):
//   { role: "child" | "momo", text, at, source?: "voice" | "text", speakingMs?, thinkMs?, words?: [{ word, start, end }],
//     blocked?: "<reason>" }   // a blocked child turn stores the reason only, never the wording.

const rubric = require("../data/tutorChatRubric.json");
const words = require("../data/tutorWords.json");
const topics = require("../data/tutorTopics.json");

const LIMITS = rubric.limits;

const splitWords = (text) => String(text || "").toLowerCase().split(/[^a-z0-9']+/).map((w) => w.replace(/^'+|'+$/g, "")).filter(Boolean);

// Every word the tutor itself teaches: the base words, each topic's vocabulary and the story words.
const CURRICULUM = new Set([
  ...splitWords(words.baseWords),
  ...splitWords(words.storyWords),
  ...Object.values(topics.topics).flatMap((t) => splitWords(t.vocab)),
]);

const round = (value, places) => Math.round(value * 10 ** places) / 10 ** places;

function median(list) {
  if (!list.length) return null;
  const sorted = [...list].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

// How long the child actually spoke in one turn. With word timings it is first word to last word, which
// leaves out the silence at each end of the recording; without them it is the whole open microphone.
function spokenSeconds(turn) {
  const list = Array.isArray(turn.words) ? turn.words.filter((w) => Number.isFinite(w?.start) && Number.isFinite(w?.end)) : [];
  if (list.length) return Math.max(0, Number(list[list.length - 1].end) - Number(list[0].start));
  return Number.isFinite(turn.speakingMs) ? turn.speakingMs / 1000 : null;
}

// Pauses between words inside one spoken turn. Needs word timings, which only server speech-to-text gives.
function pausesIn(turn) {
  if (!Array.isArray(turn.words) || turn.words.length < 2) return null;
  let count = 0;
  for (let i = 1; i < turn.words.length; i += 1) {
    const gap = Number(turn.words[i].start) - Number(turn.words[i - 1].end);
    if (Number.isFinite(gap) && gap > LIMITS.longPauseSeconds) count += 1;
  }
  return count;
}

// measure(turns, { knownWords }) -> { version, vocabulary, fluency, participation }
// knownWords: words the child already used in earlier conversations, for the "new words" measure.
function measure(turns, { knownWords = [] } = {}) {
  const all = Array.isArray(turns) ? turns : [];
  const spoken = all.filter((t) => t.role === "child" && !t.blocked);
  const known = new Set(knownWords.map((w) => String(w).toLowerCase()));

  const perTurnWords = spoken.map((t) => splitWords(t.text));
  const flat = perTurnWords.flat();
  const unique = [...new Set(flat)];

  // Speaking time and in-turn pauses are only known for turns that went through server speech-to-text.
  const spans = spoken.map(spokenSeconds);
  const timed = spans.filter((value) => value !== null);
  const speakingSeconds = timed.length ? round(timed.reduce((sum, value) => sum + value, 0), 1) : null;
  const pauseCounts = spoken.map(pausesIn).filter((n) => n !== null);

  // How long the child took before answering. The browser measures it from the moment Momo's reply is
  // on screen to the moment the child starts (thinkMs), which is the honest figure. Where that is
  // missing, the server clock is used instead: a child turn is timed when the server receives it, so
  // the speaking time is taken back off, and what is left still contains Momo's voice playing.
  const thinkGaps = [];
  all.forEach((turn, i) => {
    if (turn.role !== "child" || turn.blocked) return;
    if (Number.isFinite(turn.thinkMs)) {
      if (turn.thinkMs >= 0 && turn.thinkMs < 300000) thinkGaps.push(turn.thinkMs / 1000);
      return;
    }
    const previous = all[i - 1];
    if (!previous || previous.role !== "momo") return;
    const gap = (new Date(turn.at).getTime() - new Date(previous.at).getTime()) / 1000;
    if (!Number.isFinite(gap) || gap < 0 || gap >= 300) return;
    thinkGaps.push(Math.max(0, gap - (spokenSeconds(turn) ?? 0)));
  });

  const first = all[0]?.at;
  const last = all[all.length - 1]?.at;
  const durationSeconds = first && last ? Math.max(0, round((new Date(last).getTime() - new Date(first).getTime()) / 1000, 0)) : 0;
  const rateIsSound = speakingSeconds !== null && speakingSeconds >= LIMITS.minSpeakingSecondsForRate;

  return {
    version: rubric.version,
    descriptiveOnly: true,
    vocabulary: {
      childTurns: spoken.length,
      totalWords: flat.length,
      uniqueWords: unique.length,
      typeTokenRatio: flat.length ? round(unique.length / flat.length, 2) : null,
      longestTurnWords: perTurnWords.reduce((max, w) => Math.max(max, w.length), 0),
      curriculumWords: unique.filter((w) => CURRICULUM.has(w)).length,
      newWords: unique.filter((w) => !known.has(w)),
    },
    fluency: {
      meanTurnWords: spoken.length ? round(flat.length / spoken.length, 1) : null,
      speakingSeconds,
      wordsPerMinute: rateIsSound ? Math.round((flat.length / speakingSeconds) * 60) : null,
      medianThinkSeconds: thinkGaps.length ? round(median(thinkGaps), 1) : null,
      longPauses: pauseCounts.length ? pauseCounts.reduce((a, b) => a + b, 0) : null,
      silentTurns: spoken.filter((t) => t.source === "voice" && !splitWords(t.text).length).length,
    },
    participation: {
      durationSeconds,
      momoTurns: all.filter((t) => t.role === "momo").length,
      blockedTurns: all.filter((t) => t.blocked).length,
    },
  };
}

module.exports = { measure, splitWords, CURRICULUM, rubric };
