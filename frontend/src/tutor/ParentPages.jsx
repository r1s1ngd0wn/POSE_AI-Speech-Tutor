import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { tutorApi, forgetSession } from "./tutorApi.js";
import { useParentPin, PinPad } from "./useParentPin.jsx";
import { Logo } from "./Momo.jsx";
import { Avatar, Button, Notice, Spinner, StatCard, WordChip } from "./ui.jsx";
import { friendlyError, LOGOUT_FAILED } from "./friendlyError.js";

const LABEL = { animals: "Animals", colors: "Colors", food: "Food", nature: "Nature", space: "Space", body: "My body", toys: "Toys", weather: "Weather" };
const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// Practice calendar for the current month, from the recent sessions kept with the progress.
function Calendar({ sessions }) {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const lead = (first.getDay() + 6) % 7;
  const byDay = {};
  for (const s of sessions) {
    const d = new Date(s.at);
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) byDay[d.getDate()] = (byDay[d.getDate()] || 0) + 1;
  }
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  return (
    <div className="mt-cal">
      <div className="mt-cal-head">{DAY.map((d) => <span key={d}>{d}</span>)}</div>
      <div className="mt-cal-grid">
        {cells.map((d, i) => d == null ? <span key={i} /> : <span key={i} className={`mt-cal-day ${byDay[d] ? "on" : ""} ${d === now.getDate() ? "today" : ""}`} aria-label={`${d}${byDay[d] ? ", practised" : ""}`}>{d}</span>)}
      </div>
      <p className="mt-muted mt-small"><i className="mt-sw on" /> Practised &nbsp; <i className="mt-sw" /> Rest day</p>
    </div>
  );
}

function ParentShell({ children, active, onSwitch, kids, childId, onKid }) {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const { lock } = useParentPin();
  const [logoutError, setLogoutError] = useState("");
  const signOut = () => { setLogoutError(""); logout().then(() => navigate("/tutor/login")).catch(() => setLogoutError(LOGOUT_FAILED)); };
  return (
    <div className="mt-parent">
      <aside className="mt-side">
        <button type="button" className="mt-side-logo" onClick={() => navigate("/tutor/parent")} aria-label="Momo Talk"><Logo size="sm" /></button>
        <p className="mt-cap">CHILDREN</p>
        {kids.map((k) => (
          <button key={k.id} type="button" className={`mt-kid ${k.id === childId ? "on" : ""}`} onClick={() => onKid(k.id)}>
            <Avatar avatar={k.avatar} size={40} /><span><b>{k.nickname}</b><small>Age {k.age} · Group {k.ageBand}</small></span>
          </button>
        ))}
        <button type="button" className="mt-link" onClick={() => navigate("/tutor/children/new")}>＋ Add a child</button>
        <nav className="mt-nav" aria-label="Parent menu">
          <button type="button" className={active === "overview" ? "on" : ""} onClick={() => navigate("/tutor/parent")}>📊 Overview</button>
          <button type="button" className={active === "settings" ? "on" : ""} onClick={() => navigate("/tutor/parent/settings")}>⚙️ Settings & privacy</button>
        </nav>
        <span className="mt-grow" />
        <Button type="ghost" size="parent" icon="🔒" onClick={() => { lock(); navigate("/tutor"); }}>Lock (kid mode)</Button>
        {logoutError && <Notice>{logoutError}</Notice>}
        <button type="button" className="mt-link" onClick={signOut}>Log out</button>
      </aside>
      <section className="mt-main">{children}</section>
    </div>
  );
}

function useParentData() {
  const navigate = useNavigate();
  const { requirePin } = useParentPin();
  const [token, setToken] = useState(null);
  const [kids, setKids] = useState(null);
  const [childId, setChildId] = useState(null);
  useEffect(() => {
    let live = true;
    requirePin().then(async (t) => {
      const { children } = await tutorApi.children();
      if (!live) return;
      setToken(t); setKids(children); setChildId((cur) => cur || children[0]?.id || null);
    }).catch(() => navigate("/tutor", { replace: true }));
    return () => { live = false; };
  }, [requirePin, navigate]);
  return { token, kids, childId, setChildId, refreshKids: async () => setKids((await tutorApi.children()).children) };
}

export function ParentDashboardPage() {
  const navigate = useNavigate();
  const { token, kids, childId, setChildId } = useParentData();
  const [progress, setProgress] = useState(null);
  const [report, setReport] = useState(undefined);
  const [error, setError] = useState("");
  const [making, setMaking] = useState(false);

  useEffect(() => {
    if (!token || !childId) return;
    let live = true;
    setProgress(null); setReport(undefined); setError("");
    tutorApi.progress(childId, token).then((r) => live && setProgress(r.progress)).catch((e) => live && setError(friendlyError(e)));
    tutorApi.report(childId, token).then((r) => live && setReport(r.report)).catch(() => live && setReport(null));
    return () => { live = false; };
  }, [token, childId]);

  const makeReport = useCallback(async () => {
    setMaking(true); setError("");
    try { setReport((await tutorApi.createReport(childId, token)).report); } catch (e) { setError(friendlyError(e)); } finally { setMaking(false); }
  }, [childId, token]);

  if (!kids) return <Spinner />;
  const child = kids.find((k) => k.id === childId);
  return (
    <ParentShell active="overview" kids={kids} childId={childId} onKid={setChildId}>
      {!child ? (
        <div className="mt-card mt-center"><h1>No children yet</h1><Button size="parent" onClick={() => navigate("/tutor/children/new")}>Add a child</Button></div>
      ) : (
        <>
          <header className="mt-head">
            <div><h1>{child.nickname}'s progress <Avatar avatar={child.avatar} size={36} /></h1>
              <p className="mt-muted">Group {child.ageBand} · Age {child.age}{progress?.favouriteTopic ? ` · Favourite topic: ${LABEL[progress.favouriteTopic] || progress.favouriteTopic}` : ""}</p></div>
            <Button size="parent" icon="✨" onClick={makeReport} disabled={making}>{making ? "Writing…" : "New report"}</Button>
          </header>
          {error && <Notice>{error}</Notice>}
          {!progress ? <Spinner /> : <Overview progress={progress} child={child} report={report} token={token} />}
        </>
      )}
    </ParentShell>
  );
}

// Free talk: the stored conversations, what they measure, and the parent's control over them.
// The measures are descriptive (see the backend's chat rubric); they are deliberately not shown as a score.
function FreeTalk({ childId, token, nickname }) {
  const [list, setList] = useState(null);
  const [open, setOpen] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setList(null); setOpen(null); setConfirmId(null);
    tutorApi.chats(childId, token).then((r) => live && setList(r.chats)).catch((e) => live && setError(friendlyError(e)));
    return () => { live = false; };
  }, [childId, token]);

  const read = async (id) => {
    setError("");
    try { setOpen(await tutorApi.chatDetail(id, token)); } catch (e) { setError(friendlyError(e)); }
  };

  const remove = async (id) => {
    setError(""); setConfirmId(null);
    try {
      await tutorApi.deleteChat(id, token);
      setList((current) => current.filter((c) => c.id !== id));
      setOpen((current) => (current?.id === id ? null : current));
    } catch (e) { setError(friendlyError(e)); }
  };

  const when = (at) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

  return (
    <section className="mt-card"><h2>💬 Free talk</h2>
      {error && <Notice>{error}</Notice>}
      {list === null ? <p className="mt-muted">Loading…</p> : !list.length ? (
        <p className="mt-muted">No conversations yet. They appear after {nickname} talks with Momo.</p>
      ) : list.map((c) => {
        const v = c.metrics?.vocabulary;
        const f = c.metrics?.fluency;
        return (
          <div key={c.id} className="mt-talk-row">
            <div>
              <b>{when(c.startedAt)}</b>
              <small>
                {c.turnCount} {c.turnCount === 1 ? "thing said" : "things said"}
                {v ? ` · ${v.uniqueWords} different words` : ""}
                {v?.newWords?.length ? ` · ${v.newWords.length} new` : ""}
                {f?.wordsPerMinute ? ` · ${f.wordsPerMinute} words a minute` : ""}
              </small>
            </div>
            <span className="mt-grow" />
            <button type="button" className="mt-link" onClick={() => read(c.id)}>Read</button>
            <button type="button" className="mt-link" onClick={() => setConfirmId(c.id)}>Delete</button>
          </div>
        );
      })}
      {list?.length > 0 && <p className="mt-muted mt-small">These counts describe what was said. They are not a score, and they are not compared with other children.</p>}

      {open && (
        <div className="mt-modal-back" role="dialog" aria-label="Conversation">
          <div className="mt-modal mt-modal-wide">
            <h2>💬 {when(open.startedAt)}</h2>
            <div className="mt-chat-list">
              {open.turns.map((t, i) => (
                <div key={i} className={`mt-chat-row ${t.role}`}>
                  <p className={`mt-chat-bubble ${t.role}${t.blocked ? " flagged" : ""}`}>
                    {t.blocked ? <i>Blocked by the filter ({t.blocked}). The wording was not saved.</i> : t.text}
                  </p>
                </div>
              ))}
            </div>
            {open.metrics && (
              <p className="mt-muted mt-small">
                {open.metrics.vocabulary.totalWords} words · {open.metrics.vocabulary.uniqueWords} different · {open.metrics.vocabulary.curriculumWords} from the lessons
                {open.metrics.fluency.wordsPerMinute ? ` · ${open.metrics.fluency.wordsPerMinute} words a minute` : ""}
                {open.metrics.fluency.longPauses !== null ? ` · ${open.metrics.fluency.longPauses} long pauses` : ""}
                {open.metrics.vocabulary.newWords?.length ? ` · new words: ${open.metrics.vocabulary.newWords.join(", ")}` : ""}
              </p>
            )}
            <div className="mt-row">
              <Button type="ghost" size="parent" onClick={() => setConfirmId(open.id)}>Delete this chat</Button>
              <Button size="parent" onClick={() => setOpen(null)}>Close</Button>
            </div>
          </div>
        </div>
      )}
      {confirmId && (
        <div className="mt-modal-back" role="alertdialog" aria-label="Confirm delete">
          <div className="mt-modal">
            <p>Delete this conversation? This cannot be undone.</p>
            <div className="mt-row">
              <Button type="ghost" size="parent" onClick={() => setConfirmId(null)}>Keep it</Button>
              <button type="button" className="mt-danger" onClick={() => remove(confirmId)}>Yes, delete</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function Overview({ progress, child, report, token }) {
  const words = progress.words || [];
  const order = { "needs practice": 0, learning: 1, mastered: 2 };
  const sorted = useMemo(() => [...words].sort((a, b) => order[a.status] - order[b.status]), [words]); // eslint-disable-line react-hooks/exhaustive-deps
  const c = progress.counts || { mastered: 0, learning: 0, needsPractice: 0 };
  const total = Math.max(1, c.mastered + c.learning + c.needsPractice);
  const practice = progress.wordsToPractice || [];
  return (
    <>
      <div className="mt-stats">
        <StatCard icon="⭐" value={progress.starsTotal ?? 0} label="Stars earned" />
        <StatCard icon="📚" value={progress.sessionsCompleted ?? 0} label="Lessons completed" />
        <StatCard icon="🔥" value={`${progress.streak?.current ?? 0} ${progress.streak?.current === 1 ? "day" : "days"}`} label={`Current streak · best ${progress.streak?.longest ?? 0}`} />
        <StatCard icon="🏅" value={`Level ${typeof progress.level === "object" ? progress.level?.level ?? 1 : progress.level ?? 1}`} label="Keep going!" />
        <StatCard icon="💬" value={progress.chatsCompleted ?? 0} label="Free talks" />
        <StatCard icon="🧸" value={progress.stickers?.length ?? 0} label="Stickers collected" />
      </div>
      <div className="mt-cols">
        <div className="mt-col">
          <section className="mt-card"><h2>📖 Words · {words.length} words</h2>
            <div className="mt-bar" role="img" aria-label={`Mastered ${c.mastered}, learning ${c.learning}, needs practice ${c.needsPractice}`}>
              <i className="m" style={{ flex: c.mastered / total }} /><i className="l" style={{ flex: c.learning / total }} /><i className="n" style={{ flex: c.needsPractice / total }} />
            </div>
            <p className="mt-legend"><span className="m">Mastered · {c.mastered}</span><span className="l">Learning · {c.learning}</span><span className="n">Needs practice · {c.needsPractice}</span></p>
            <div className="mt-chips">{sorted.length ? sorted.map((w) => <WordChip key={w.word} word={w.word} status={w.status} />) : <p className="mt-muted">No words yet. They appear after the first lesson.</p>}</div>
          </section>
          <section className="mt-card mt-card-berry"><h2>🎯 Words to practise</h2>
            {practice.length ? <div className="mt-practice">{practice.slice(0, 3).map((w) => { const e = words.find((x) => x.word === (w.word || w)); const word = w.word || w; return (
              <div key={word} className="mt-practice-card"><b>{word}</b>{e && <small>Seen {e.seen} {e.seen === 1 ? "time" : "times"} · right {e.correct}</small>}</div>); })}</div> : <p className="mt-muted">Nothing to worry about right now. 🎉</p>}
            {practice.length > 0 && <p>💡 Try this: point at a picture together and say the word out loud.</p>}
          </section>
          <section className="mt-card"><h2>📝 This week</h2>
            {report === undefined ? <p className="mt-muted">Loading…</p> : report ? (
              <>
                <span className="mt-pill mt-pill-ai">{report.narrative?.source === "ai" ? "AI · based on results" : "Based on results"}</span>
                <p>{report.narrative?.summary}</p>
                {report.narrative?.strengths?.length > 0 && <><h3>Doing well</h3><ul>{report.narrative.strengths.map((t) => <li key={t}>{t}</li>)}</ul></>}
                {report.narrative?.focus?.length > 0 && <><h3>Practise next</h3><ul>{report.narrative.focus.map((t) => <li key={t}>{t}</li>)}</ul></>}
                {report.narrative?.suggestions?.length > 0 && <><h3>Try at home</h3><ul>{report.narrative.suggestions.map((t) => <li key={t}>{t}</li>)}</ul></>}
                <p className="mt-muted mt-small">{report.disclaimer}</p>
              </>
            ) : <p className="mt-muted">No report yet. Tap “New report” after {child.nickname} has practised a few times.</p>}
          </section>
        </div>
        <div className="mt-col mt-col-side">
          <section className="mt-card"><h2>📅 Schedule</h2><Calendar sessions={progress.recentSessions || []} /></section>
          <section className="mt-card"><h2>🕑 Recent lessons</h2>
            {(progress.recentSessions || []).length ? [...progress.recentSessions].reverse().slice(0, 5).map((s) => (
              <div key={s.sessionId} className="mt-recent"><span className="mt-recent-icon" aria-hidden="true">{{ animals: "🐱", colors: "🎨", food: "🍎", nature: "🌳", space: "🚀", body: "✋", toys: "🧸", weather: "🌈" }[s.topicId] || "⭐"}</span>
                <span><b>{LABEL[s.topicId] || s.topicId}</b><small>{new Date(s.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} · {s.scored} activities</small></span>
                <span className="mt-recent-stars">⭐ {s.avgStars}</span></div>
            )) : <p className="mt-muted">No lessons yet.</p>}
          </section>
          <FreeTalk childId={child.id} token={token} nickname={child.nickname} />
        </div>
      </div>
    </>
  );
}

export function ParentSettingsPage() {
  const navigate = useNavigate();
  const { token, kids, childId, setChildId } = useParentData();
  const [privacy, setPrivacy] = useState(null);
  const [minutes, setMinutes] = useState(20);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(null);

  useEffect(() => { if (token) tutorApi.privacy().then(({ privacy: p }) => { setPrivacy(p); if (p.dailyLimitMinutes) setMinutes(p.dailyLimitMinutes); }).catch((e) => setError(friendlyError(e))); }, [token]);

  const run = async (fn, ok) => { setError(""); setNotice(""); try { await fn(); setNotice(ok); } catch (e) { setError(friendlyError(e)); } };
  const setPerm = (patch) => run(async () => { setPrivacy((await tutorApi.setPermissions(patch, token)).privacy); }, "Saved.");
  const saveLimit = (m) => run(async () => { setPrivacy((await tutorApi.setLimit(m, token)).privacy); }, m ? "Daily limit saved." : "Daily limit turned off.");
  const download = () => run(async () => {
    const data = await tutorApi.exportChild(childId, token);
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = "momo-talk-data.json"; a.click(); URL.revokeObjectURL(url);
  }, "Download started.");

  if (!kids || !privacy) return error ? <div className="mt-page"><Notice>{error}</Notice></div> : <Spinner />;
  const child = kids.find((k) => k.id === childId);
  const perms = privacy.permissions;
  const Toggle = ({ id, title, desc, on, disabled, onChange }) => (
    <label className={`mt-toggle ${disabled ? "off" : ""}`}><span><b>{title}</b><small>{desc}</small></span>
      <input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} id={id} /><i aria-hidden="true" /></label>
  );
  return (
    <ParentShell active="settings" kids={kids} childId={childId} onKid={setChildId}>
      <header className="mt-head"><h1>Settings{child ? ` for ${child.nickname}` : ""}</h1></header>
      {error && <Notice>{error}</Notice>}{notice && <Notice tone="ok">{notice}</Notice>}
      <section className="mt-card"><h2>Privacy</h2>
        <Toggle id="tr" title="Teacher review" desc="Teachers see answers without name, age or avatar." on={perms.teacherReview} onChange={(v) => setPerm({ teacherReview: v })} />
        <Toggle id="ar" title="Keep recordings" desc="Not stored in this version. We only save your choice." on={perms.audioRetention} onChange={(v) => setPerm({ audioRetention: v, ...(v ? {} : { teacherAudioReview: false }) })} />
        <Toggle id="ta" title="Teacher can listen" desc="Turn on “Keep recordings” first." on={perms.teacherAudioReview} disabled={!perms.audioRetention} onChange={(v) => setPerm({ teacherAudioReview: v })} />
      </section>
      <section className="mt-card"><h2>Practice time</h2>
        <label className="mt-slider"><span>Daily limit <b>{privacy.dailyLimitMinutes ? `${minutes} min` : "Off"}</b></span>
          <input type="range" min="5" max="120" step="5" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></label>
        <p className="mt-muted mt-small">5–120 min. When time is up, your child sees “Momo is sleepy”.</p>
        <div className="mt-row"><Button size="parent" onClick={() => saveLimit(minutes)}>Save limit</Button><Button type="ghost" size="parent" onClick={() => saveLimit(null)}>No limit</Button></div>
      </section>
      <section className="mt-card"><h2>Data</h2>
        {child && <><Button type="ghost" size="parent" icon="✏️" className="mt-block" onClick={() => navigate(`/tutor/children/${child.id}/edit`)}>Edit profile</Button>
        <Button type="ghost" size="parent" icon="⬇️" className="mt-block" onClick={download}>Download data</Button></>}
        <Button type="ghost" size="parent" icon="🔐" className="mt-block" onClick={() => navigate("/tutor/pin/change")}>Change PIN</Button>
        {child && <button type="button" className="mt-danger" onClick={() => setConfirm("child")}>🗑️ Delete profile and all data</button>}
        {confirm === "child" && (
          <div className="mt-confirm" role="alertdialog" aria-label="Confirm delete"><p>Delete {child.nickname}'s profile and everything saved about them? This cannot be undone.</p>
            <div className="mt-row"><Button type="ghost" size="parent" onClick={() => setConfirm(null)}>Keep it</Button>
              <button type="button" className="mt-danger" onClick={() => run(async () => { await tutorApi.deleteChild(child.id, token); forgetSession(child.id); navigate("/tutor", { replace: true }); }, "Deleted.")}>Yes, delete</button></div></div>
        )}
      </section>
    </ParentShell>
  );
}

export function ChangePinPage() {
  const navigate = useNavigate();
  const { acceptToken } = useParentPin();
  const [step, setStep] = useState("current");
  const [current, setCurrent] = useState("");
  const [fresh, setFresh] = useState("");
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  async function onDone(pin) {
    setError("");
    if (step === "current") { setCurrent(pin); setStep("new"); return; }
    if (step === "new") { setFresh(pin); setStep("again"); return; }
    if (pin !== fresh) { setStep("new"); setError("The two PINs did not match."); return; }
    setBusy(true);
    try { await tutorApi.setPin(pin, current); acceptToken(await tutorApi.verifyPin(pin)); navigate("/tutor/parent/settings", { replace: true }); }
    catch (e) { setError(e.code === "PIN_INCORRECT" ? "Your current PIN was not right." : friendlyError(e)); setStep("current"); }
    finally { setBusy(false); }
  }
  const title = { current: "Type your current PIN", new: "Type a new PIN", again: "Type the new PIN again" }[step];
  return <div className="mt-page mt-narrow mt-center mt-sky"><PinPad key={step} title={title} onDone={onDone} busy={busy} error={error} /></div>;
}
