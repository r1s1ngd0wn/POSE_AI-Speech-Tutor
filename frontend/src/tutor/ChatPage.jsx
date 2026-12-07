import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { tutorApi } from "./tutorApi.js";
import { useTutorSpeech } from "./useTutorSpeech.js";
import Momo from "./Momo.jsx";
import { Avatar, MicButton, Notice, Spinner } from "./ui.jsx";
import { friendlyError } from "./friendlyError.js";

const MAX_LEN = 200;
const HISTORY_TURNS = 8;

// Free talk with Momo: the child speaks to the dragon, not to a chat window, so Momo stays on stage and
// says one thing at a time. Speech goes to the server when server speech-to-text is on (it gives the word
// timings the measures need), otherwise to the browser's own recognition.
// Every message passes the server's word filter. The conversation is stored for the parent to read back;
// a blocked message is not stored and is not left on screen.
export default function ChatPage() {
  const { childId } = useParams();
  const navigate = useNavigate();
  const speech = useTutorSpeech();

  const [child, setChild] = useState(null);
  const [turns, setTurns] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [text, setText] = useState("");
  const [typing, setTyping] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [mood, setMood] = useState("hello");
  const [voiceOn, setVoiceOn] = useState(true);
  const [error, setError] = useState("");

  const chatIdRef = useRef(null);
  // When Momo's reply reached the screen: the start of the child's own pause before answering.
  const replyAtRef = useRef(null);
  const listeningRef = useRef(null);
  const historyRef = useRef(null);

  const last = turns[turns.length - 1];
  const momoLine = [...turns].reverse().find((t) => t.role === "momo");
  const childLine = last?.role === "child" ? last : null;

  const speakOut = useCallback((line) => {
    if (!voiceOn || !window.speechSynthesis || !line) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(line);
    utterance.lang = "en-US";
    utterance.rate = 0.9;
    utterance.onstart = () => setMood("talking");
    utterance.onend = () => setMood((m) => (m === "talking" ? "happy" : m));
    window.speechSynthesis.speak(utterance);
  }, [voiceOn]);

  // The last few turns Momo is told about. A blocked turn is never sent back to the model.
  const recentHistory = useCallback(
    () => turns.filter((t) => !t.flagged).slice(-HISTORY_TURNS).map(({ role, text: line }) => ({ role, text: line })),
    [turns],
  );

  const applyAnswer = useCallback((answer) => {
    setTurns((previous) => {
      // A blocked message is taken off the screen too, so the rude word or the phone number does not stay there.
      const shown = answer.flagged
        ? previous.map((t, i) => (i === previous.length - 1 && t.role === "child" ? { ...t, text: "🙈 •••", flagged: answer.flagged } : t))
        : previous;
      return [...shown, { role: "momo", text: answer.reply, flagged: answer.flagged }];
    });
    setSuggestions(answer.suggestions || []);
    replyAtRef.current = Date.now();
    setMood(answer.flagged ? "comfort" : "happy");
    speakOut(answer.reply);
  }, [speakOut]);

  const failed = (err) => {
    setMood("comfort");
    setError(err?.code === "MESSAGE_TOO_LONG" ? "That is a long one! Try a shorter sentence." : "Momo can't hear you right now. Try again in a moment.");
  };

  // --- opening and closing the conversation ------------------------------------------------------

  useEffect(() => {
    let live = true;
    (async () => {
      const { children } = await tutorApi.children();
      if (!live) return;
      const found = children.find((c) => c.id === childId);
      if (!found) { navigate("/tutor", { replace: true }); return; }
      setChild(found);
      try {
        const started = await tutorApi.startChat(childId);
        if (live) chatIdRef.current = started.id;
      } catch { /* the conversation still works, it is just not stored */ }
      const greeting = await tutorApi.chat(childId, "", [], chatIdRef.current, "text");
      if (live) applyAnswer(greeting);
    })().catch((err) => live && setError(friendlyError(err)));
    return () => { live = false; window.speechSynthesis?.cancel(); listeningRef.current?.stop?.(); };
  }, [childId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Closing works out the measures for the parent. An empty conversation is thrown away by the server.
  const closeChat = useCallback(() => {
    const id = chatIdRef.current;
    chatIdRef.current = null;
    if (id) tutorApi.finishChat(id).catch(() => { /* the server closes an abandoned one on its own */ });
  }, []);
  useEffect(() => closeChat, [closeChat]);

  const leave = () => { closeChat(); navigate(`/tutor/topics/${childId}`); };

  useEffect(() => {
    if (showHistory) historyRef.current?.scrollTo?.({ top: historyRef.current.scrollHeight });
  }, [showHistory, turns]);

  // --- saying something -------------------------------------------------------------------------

  const send = useCallback(async (message, source, thinkOverride) => {
    const clean = String(message).replace(/\s+/g, " ").trim().slice(0, MAX_LEN);
    if (!clean || busy) return;
    const history = recentHistory();
    const thinkMs = thinkOverride ?? thinkSince();
    setTurns((t) => [...t, { role: "child", text: clean }]);
    setSuggestions([]); setText(""); setTyping(false);
    setBusy(true); setError(""); setMood("thinking");
    try {
      applyAnswer(await tutorApi.chat(childId, clean, history, chatIdRef.current, source, thinkMs));
    } catch (err) { failed(err); } finally { setBusy(false); }
  }, [busy, childId, recentHistory, applyAnswer]);

  // How long the child sat before answering. Measured here because the server only sees the turn once
  // the child has finished speaking and the recording has been transcribed.
  const thinkSince = () => (replyAtRef.current ? Date.now() - replyAtRef.current : undefined);

  // The microphone is open only while the child is speaking. The recording is sent, transcribed and
  // dropped; it is never stored.
  const listen = useCallback(async () => {
    if (busy) return;
    if (listening) { listeningRef.current?.stop(); return; }
    window.speechSynthesis?.cancel();
    setError("");
    let control;
    try { control = await speech.listen(); } catch (err) {
      setError(err.code === "MIC_BLOCKED" ? "The mic is blocked. Tap an answer or type instead!" : "The mic is not ready. Tap an answer or type instead!");
      return;
    }
    listeningRef.current = control;
    const thinkMs = thinkSince();
    setListening(true); setMood("listening");
    const startedAt = Date.now();

    let heard;
    try { heard = await control.done; } catch { heard = { empty: true }; }
    setListening(false);
    if (heard.empty) { setMood("hello"); return; }

    // Browser recognition gives text; server speech-to-text gives audio to send on.
    if (heard.transcript) { await send(heard.transcript, "voice", thinkMs); return; }

    setBusy(true); setMood("thinking");
    const history = recentHistory();
    try {
      const answer = await tutorApi.chatAudio(heard.audio, {
        childId, chatId: chatIdRef.current ?? undefined, speakingMs: Date.now() - startedAt, thinkMs,
        history: JSON.stringify(history),
      });
      if (answer.silent) { setMood("hello"); setError("Momo didn't hear that. Try once more!"); return; }
      setTurns((t) => [...t, { role: "child", text: answer.heard || "🙈 •••", flagged: answer.flagged }]);
      applyAnswer(answer);
    } catch (err) { failed(err); } finally { setBusy(false); }
  }, [busy, listening, speech, send, recentHistory, childId, applyAnswer]);

  if (!child) return error ? <div className="mt-page"><Notice>{error}</Notice></div> : <Spinner />;
  const band = child.ageBand === "A" ? "A" : "B";
  const momoState = listening ? "listening" : mood === "talking" ? "happy" : mood;

  return (
    <div className="mt-talk" data-band={band}>
      <header className="mt-talk-top">
        <button type="button" className="mt-hi" onClick={leave} aria-label="Back to topics">
          <span aria-hidden="true">⬅️</span> <Avatar avatar={child.avatar} size={40} />
        </button>
        <strong>Talk with Momo</strong>
        <div className="mt-talk-tools">
          <button type="button" className="mt-pill mt-pill-line" onClick={() => setShowHistory(true)} aria-label="See our chat">💬</button>
          <button type="button" className="mt-pill mt-pill-line" onClick={() => { setVoiceOn((v) => !v); window.speechSynthesis?.cancel(); }} aria-pressed={voiceOn} aria-label={voiceOn ? "Voice on" : "Voice off"}>
            {voiceOn ? "🔊" : "🔇"}
          </button>
        </div>
      </header>

      <div className="mt-talk-stage">
        <p className={`mt-talk-say${momoLine?.flagged ? " flagged" : ""}`} aria-live="polite">
          {busy && !momoLine ? "…" : momoLine?.text}
          {momoLine && !busy && (
            <button type="button" className="mt-chat-replay" aria-label="Hear it again" onClick={() => speakOut(momoLine.text)}>🔊</button>
          )}
        </p>
        {busy && <p className="mt-talk-say mt-dots" aria-label="Momo is thinking"><i /><i /><i /></p>}

        <div className={`mt-talk-momo is-${mood}${listening ? " is-hearing" : ""}`}>
          <Momo state={momoState} size={200} />
        </div>

        {childLine && <p className={`mt-talk-me${childLine.flagged ? " flagged" : ""}`}>{childLine.text}</p>}
      </div>

      {error && <Notice>{error}</Notice>}

      <div className="mt-talk-foot">
        {suggestions.length > 0 && !busy && !listening && (
          <div className="mt-chat-chips">{suggestions.map((s) => <button key={s} type="button" className="mt-chip" onClick={() => send(s, "text")}>{s}</button>)}</div>
        )}

        {typing ? (
          <form className="mt-chat-input" onSubmit={(e) => { e.preventDefault(); send(text, "text"); }}>
            <input
              autoFocus value={text} onChange={(e) => setText(e.target.value.slice(0, MAX_LEN))}
              placeholder="Type here" aria-label="Your message" disabled={busy} maxLength={MAX_LEN}
            />
            <button type="submit" className="mt-btn mt-btn-primary mt-btn-parent" disabled={busy || !text.trim()}>Send</button>
          </form>
        ) : (
          <div className="mt-talk-mic">
            {speech.canListen
              ? <MicButton state={listening ? "listening" : busy ? "thinking" : "idle"} onClick={listen} disabled={busy || !speech.ready} />
              : <p className="mt-muted mt-small">Tap ⌨️ to type to Momo.</p>}
            <button type="button" className="mt-pill mt-pill-line" onClick={() => setTyping(true)} aria-label="Type instead">⌨️</button>
          </div>
        )}
        <p className="mt-muted mt-small mt-center">🛡️ Momo only uses kind words. Mum or dad can read this chat later.</p>
      </div>

      {showHistory && (
        <div className="mt-talk-sheet" role="dialog" aria-label="Our chat">
          <div className="mt-talk-sheet-top">
            <strong>Our chat</strong>
            <button type="button" className="mt-pill mt-pill-line" onClick={() => setShowHistory(false)}>Close</button>
          </div>
          <div className="mt-chat-list" ref={historyRef}>
            {turns.map((t, i) => (
              <div key={i} className={`mt-chat-row ${t.role}`}>
                {t.role === "momo" && <Momo state={t.flagged ? "comfort" : "hello"} size={32} />}
                <p className={`mt-chat-bubble ${t.role}${t.flagged ? " flagged" : ""}`}>{t.text}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
