import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { tutorApi, forgetSession, newAttemptId } from "./tutorApi.js";
import { useTutorSpeech } from "./useTutorSpeech.js";
import Momo from "./Momo.jsx";
import { Button, ChoiceCard, MicButton, Modal, Notice, RoundAction, Spinner, Stars, TopBar, TutorBubble } from "./ui.jsx";
import { LimitScreen } from "./ChildPages.jsx";
import { friendlyError } from "./friendlyError.js";

const SCENES = { animals: "🌳🐱🐶🌼", colors: "🌈🎨🌷☀️", food: "🍎🍌🥛🍞", nature: "🌳🌼🦋🍄", space: "🚀🌙⭐🪐" };
const TAGS = { listen_repeat: "👂 Listen and repeat", name_picture: "🖼️ What is this?", answer_question: "💬 Answer the question" };

function Sentence({ text }) {
  const words = String(text || "").trim().split(/\s+/);
  const last = words.pop();
  return <p className="mt-sentence" aria-label={text}>{words.join(" ")}{words.length ? " " : ""}<em>{last}</em></p>;
}

// Words for the picture fallback: an open question has no single right picture.
function tapHint(item) {
  if (item?.activityType === "answer_question") return item.choices?.some((c) => c.emoji) ? "Tap a picture you like!" : "Tap your answer!";
  return "Tap the right picture!";
}

export default function LessonPage() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const speech = useTutorSpeech();
  const [session, setSession] = useState(null);
  const [band, setBand] = useState("A");
  const [phase, setPhase] = useState("loading"); // loading intro ready listening thinking retry pictures result limit
  const [result, setResult] = useState(null);
  const [notice, setNotice] = useState("");
  const [failures, setFailures] = useState(0);
  const [hintOn, setHintOn] = useState(false);
  const [picked, setPicked] = useState(null);
  const [leaving, setLeaving] = useState(false);
  const attemptId = useRef(null);
  const promptEnd = useRef(Date.now());
  const ctrl = useRef(null);
  const itemId = session?.current?.id;

  useEffect(() => {
    let live = true;
    tutorApi.getSession(sessionId).then(async ({ session: s }) => {
      if (!live) return;
      try { const { children } = await tutorApi.children(); setBand(children.find((c) => c.id === s.childId)?.ageBand || "A"); } catch { /* keep default */ }
      setSession(s);
      if (s.status !== "active") return navigate(`/tutor/summary/${s.id}`, { replace: true });
      setPhase(s.currentIndex === 0 && !s.summary?.activitiesDone ? "intro" : "ready");
    }).catch((err) => { if (live) { setNotice(friendlyError(err)); setPhase("error"); } });
    return () => { live = false; };
  }, [sessionId, navigate]);

  const sayPrompt = useCallback(async () => {
    if (!session?.current) return;
    await speech.speak(session.id, { line: "prompt", itemId: session.current.id }, session.current.prompt);
    promptEnd.current = Date.now();
  }, [session, speech]);

  useEffect(() => { if (phase === "intro" && speech.ready && session?.story?.intro) speech.speak(session.id, { line: "story" }, session.story.intro); }, [phase, speech.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  // Say each new activity out loud when it appears.
  useEffect(() => { if (phase === "ready" && itemId && speech.ready) sayPrompt(); }, [phase, itemId, speech.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  const resetForNext = (s) => { setSession(s); setResult(null); setFailures(0); setHintOn(false); setPicked(null); setNotice(""); attemptId.current = null; setPhase("ready"); };

  async function submit(send) {
    setPhase("thinking"); setNotice("");
    attemptId.current ||= newAttemptId();
    try {
      const res = await send(attemptId.current);
      setResult(res); setPhase("result");
      if (res.done) forgetSession(session.childId);
      speech.speak(session.id, { line: "feedback", stars: res.result?.stars ?? "abandoned" }, res.feedback);
    } catch (err) {
      if (err.code === "NO_SPEECH_DETECTED") {
        setFailures((n) => n + 1); setPhase("retry"); setNotice("");
      } else if (["STT_FAILED", "SPEECH_UNAVAILABLE", "STT_NOT_CONFIGURED", "AUDIO_TOO_LARGE", "AUDIO_FORMAT"].includes(err.code)) {
        setFailures((n) => n + 1);
        setNotice(`The mic is not ready. ${tapHint(session.current)}`);
        setPhase(session.current.choices ? "pictures" : "retry");
      } else if (err.code === "DAILY_LIMIT_REACHED") setPhase("limit");
      else { setNotice(friendlyError(err)); setPhase("retry"); }
    }
  }

  const base = () => ({ firstAttemptMs: Math.max(0, Math.round(Date.now() - promptEnd.current)), attemptCount: failures + 1, hintUsed: hintOn });

  async function onMic() {
    if (phase === "listening") { ctrl.current?.stop(); return; }
    setNotice("");
    let c;
    try { c = await speech.listen(); }
    catch (err) {
      setNotice(`${err.code === "MIC_BLOCKED" ? "The mic is blocked." : "The mic is not ready."} ${tapHint(session.current)}`);
      setPhase(session.current.choices ? "pictures" : "retry");
      return;
    }
    ctrl.current = c;
    const first = base();
    setPhase("listening");
    let heard;
    try { heard = await c.done; } catch { setNotice(`The mic is not ready. ${tapHint(session.current)}`); setPhase(session.current.choices ? "pictures" : "retry"); return; }
    if (heard.empty) { setFailures((n) => n + 1); setPhase("retry"); return; }
    if (heard.audio) {
      await submit((id) => tutorApi.audioAttempt(session.id, heard.audio, { itemId, ...first, attemptId: id }));
    } else {
      await submit((id) => tutorApi.attempt(session.id, { itemId, attemptId: id, response: { mode: "speech", transcript: heard.transcript, confidence: heard.confidence, ...first } }));
    }
  }

  const onPick = (choice) => { setPicked(choice.id); submit((id) => tutorApi.attempt(session.id, { itemId, attemptId: id, response: { mode: "picture", choiceId: choice.id, ...base() } })); };
  const onSkip = () => submit((id) => tutorApi.attempt(session.id, { itemId, attemptId: id, response: { mode: "abandoned" } }));

  function next() {
    if (result.done) return navigate(`/tutor/summary/${session.id}`, { replace: true, state: { rewards: result.rewards, session: result.session } });
    resetForNext(result.session);
  }

  if (phase === "loading") return <Spinner />;
  if (phase === "error") return <div className="mt-page"><Notice>{notice}</Notice><Button type="ghost" size="parent" onClick={() => navigate("/tutor")}>Back</Button></div>;
  if (phase === "limit") return <LimitScreen onBye={() => navigate("/tutor")} />;

  const total = session.totalItems;
  const stars = session.summary?.starsEarned ?? 0;
  const cur = session.current;
  const exit = () => setLeaving(true);

  const leaveModal = leaving && (
    <Modal label="Stop for now?">
      <Momo state="comfort" size={110} />
      <h2 className="mt-display">Take a break?</h2>
      <p className="mt-muted">Momo will save your story. You can come back anytime!</p>
      <div className="mt-row"><Button type="ghost" size="kid-b" onClick={() => navigate("/tutor")}>Save & stop</Button><Button size="kid-b" onClick={() => setLeaving(false)}>Keep going</Button></div>
    </Modal>
  );

  if (phase === "intro") {
    return (
      <div className="mt-stage mt-stage-cream" data-band={band}>
        <TopBar onExit={exit} total={total} index={0} stars={0} />
        <div className="mt-scene" aria-hidden="true"><span>{SCENES[session.topicId] || "🌳🌼"}</span><Momo state="hello" size={170} /></div>
        {session.story?.character && session.story.character !== "Momo" && <span className="mt-tag">📖 Momo tells a story about {session.story.character}</span>}
        <TutorBubble state="hello" onReplay={() => speech.speak(session.id, { line: "story" }, session.story?.intro)}>{session.story?.intro}</TutorBubble>
        <Button icon="🚀" onClick={() => { setPhase("ready"); }}>Let's go!</Button>
        {leaveModal}
      </div>
    );
  }

  if (phase === "result") {
    const s = result.result?.stars ?? 0;
    const abandoned = result.result?.stars == null || (result.feedback && s === 0);
    return (
      <div className="mt-stage mt-stage-cream mt-confetti" data-band={band}>
        <TopBar onExit={exit} total={total} index={Math.min(session.currentIndex, total - 1)} stars={result.session?.summary?.starsEarned ?? stars} />
        <Momo state={s >= 2 ? "happy" : "hello"} size={band === "A" ? 150 : 120} className="mt-pop" />
        {!abandoned && <Stars count={s} size={band === "A" ? 84 : 64} />}
        <h1 className="mt-display mt-orange" aria-live="polite">{result.feedback}</h1>
        {result.heard && <p className="mt-heard">👂 Momo heard: “{result.heard}”</p>}
        {result.reveal && (
          <div className="mt-reveal">
            <span aria-hidden="true">✨</span>
            <span className="mt-reveal-label">Say it like this:</span>
            <strong className="mt-title">{result.reveal}</strong>
            <button type="button" className="mt-round-btn mt-tone-sky mt-round-sm" aria-label="Hear it again" onClick={() => speech.speak(session.id, { line: "reveal", itemId: cur.id }, result.reveal)}>🔊</button>
          </div>
        )}
        <Button icon="➡️" size={band === "A" ? "kid-a" : "kid-b"} onClick={next}>{result.done ? "See my stars" : "Next"}</Button>
        {leaveModal}
      </div>
    );
  }

  const micState = phase === "listening" ? "listening" : phase === "thinking" ? "thinking" : phase === "retry" ? "retry" : "idle";
  const showPictures = phase === "pictures" && cur.choices;
  return (
    <div className={`mt-stage ${phase === "listening" ? "mt-stage-leaf" : "mt-stage-cream"}`} data-band={band}>
      <TopBar onExit={exit} total={total} index={session.currentIndex} stars={stars} />
      <span className="mt-tag">{TAGS[cur.activityType] || "🎤 Say it"}</span>
      {phase === "listening" && <span className="mt-rec"><i /> Mic on. Only while it is your turn</span>}
      {cur.activityType === "name_picture" && cur.picture?.emoji && <div className="mt-picture" aria-hidden="true">{cur.picture.emoji}</div>}
      {phase === "retry" && <TutorBubble state="comfort" onReplay={sayPrompt}>Oops! Momo couldn't hear you. Let's try again, a little louder!</TutorBubble>}
      {phase !== "retry" && cur.activityType !== "listen_repeat" && <TutorBubble state={phase === "listening" ? "listening" : phase === "thinking" ? "thinking" : "hello"} onReplay={sayPrompt}>{cur.prompt}</TutorBubble>}
      {cur.activityType === "listen_repeat" && cur.say && <Sentence text={`${cur.say}.`} />}
      {phase === "listening" && <div className="mt-wave" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 0.09}s` }} />)}</div>}
      {hintOn && cur.hint && <p className="mt-hint">💡 {cur.hint}</p>}
      {notice && <Notice tone="info">{notice}</Notice>}
      {showPictures ? (
        <div className="mt-choices">
          {cur.choices.map((c) => <ChoiceCard key={c.id} choice={c} selected={picked === c.id} onClick={() => onPick(c)} disabled={phase === "thinking"} />)}
        </div>
      ) : (
        <div className="mt-controls">
          <RoundAction icon="🔊" label="Listen" onClick={sayPrompt} disabled={phase === "listening" || phase === "thinking"} />
          {speech.canListen || !cur.choices
            ? <MicButton state={micState} onClick={onMic} disabled={!speech.ready} />
            : <MicButton state="idle" onClick={() => setPhase("pictures")} />}
          <RoundAction icon="💡" label="Hint" tone="sun" disabled={!cur.hint || phase === "listening"} onClick={() => setHintOn(true)} />
        </div>
      )}
      <div className="mt-alt">
        {cur.choices && !showPictures && (phase === "retry" || failures > 0 || !speech.canListen) && <Button type="soft" size="kid-b" icon="🖼️" onClick={() => setPhase("pictures")}>Tap a picture instead</Button>}
        {showPictures && speech.canListen && <Button type="ghost" size="kid-b" icon="🎤" onClick={() => setPhase("ready")}>Use the mic</Button>}
        {(failures >= 2 || (showPictures && failures > 0)) && <button type="button" className="mt-link" onClick={onSkip}>Skip this one</button>}
      </div>
      {leaveModal}
    </div>
  );
}
