import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { tutorApi, forgetSession, rememberSession, savedSession } from "./tutorApi.js";
import { useParentPin } from "./useParentPin.jsx";
import Momo, { COSTUMES } from "./Momo.jsx";
import { Avatar, AVATARS, Button, Modal, Notice, Progress, Spinner, TopicCard } from "./ui.jsx";
import { friendlyError, LOGOUT_FAILED } from "./friendlyError.js";

// Decides where a parent goes first: consent, PIN, then the profile picker.
export function HomePage() {
  const navigate = useNavigate();
  const [children, setChildren] = useState(null);
  const [error, setError] = useState("");
  const { requirePin } = useParentPin();
  const { user, logout } = useAuth();
  const staff = user?.role === 'teacher' || user?.role === 'admin';

  useEffect(() => {
    if (staff) { navigate(user.role === "admin" ? "/tutor/admin" : "/tutor/teacher", { replace: true }); return undefined; }
    let live = true;
    (async () => {
      try {
        const { privacy } = await tutorApi.privacy();
        if (!privacy.consent.upToDate) return navigate("/tutor/consent", { replace: true });
        if (!privacy.pinSet) return navigate("/tutor/pin", { replace: true });
        const { children: list } = await tutorApi.children();
        if (live) setChildren(list);
      } catch (err) { if (live) setError(friendlyError(err)); }
    })();
    return () => { live = false; };
  }, [navigate, staff, user?.role]);

  const parentOnly = async (to) => { try { await requirePin(); navigate(to); } catch { /* cancelled */ } };

  const signOut = () => logout().then(() => navigate("/tutor/login")).catch(() => setError(LOGOUT_FAILED));

  if (error) return <div className="mt-page mt-narrow"><Notice>{error}</Notice><Button type="ghost" size="parent" onClick={signOut}>Log out</Button></div>;
  if (!children) return <Spinner />;
  return (
    <div className="mt-stage mt-stage-cream">
      <div className="mt-corner"><button type="button" className="mt-pill mt-pill-line" onClick={() => parentOnly("/tutor/parent")}>🔒 Parents</button></div>
      <Momo state="hello" size={170} title="Momo says hello" />
      <h1 className="mt-display">Who's learning today?</h1>
      <p className="mt-muted">Tap your picture to start!</p>
      <div className="mt-profiles">
        {children.map((c) => <Avatar key={c.id} avatar={c.avatar} name={c.nickname} size={150} onClick={() => navigate(`/tutor/topics/${c.id}`)} />)}
        <button type="button" className="mt-add-child" onClick={() => parentOnly("/tutor/children/new")}>
          <span aria-hidden="true">＋</span><small>Add (parent)</small>
        </button>
      </div>
      {children.length === 0 && <p className="mt-muted">No one here yet. Ask a parent to add a child. ({user?.name})</p>}
    </div>
  );
}

const AGES = [6, 7, 8, 9, 10];
export function ChildFormPage() {
  const navigate = useNavigate();
  const { childId } = useParams();
  const { requirePin } = useParentPin();
  const [form, setForm] = useState({ nickname: "", age: 7, avatar: "fox" });
  const [loaded, setLoaded] = useState(!childId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!childId) return;
    tutorApi.children().then(({ children }) => {
      const c = children.find((x) => x.id === childId);
      if (c) setForm({ nickname: c.nickname, age: c.age, avatar: c.avatar });
      setLoaded(true);
    }).catch((e) => { setError(friendlyError(e)); setLoaded(true); });
  }, [childId]);

  const valid = /^[A-Za-z][A-Za-z ]{0,19}$/.test(form.nickname.trim());
  async function save() {
    setBusy(true); setError("");
    try {
      const token = await requirePin();
      const body = { nickname: form.nickname.trim(), age: form.age, avatar: form.avatar };
      if (childId) await tutorApi.updateChild(childId, body, token); else await tutorApi.createChild(body, token);
      navigate(childId ? "/tutor/parent" : "/tutor", { replace: true });
    } catch (err) { if (err.message !== "cancelled") setError(friendlyError(err)); setBusy(false); }
  }
  if (!loaded) return <Spinner />;
  return (
    <div className="mt-page mt-narrow">
      <h1>{childId ? "Edit profile" : "Add your child"}</h1>
      {error && <Notice>{error}</Notice>}
      <label className="mt-field"><span>Nickname (not a real name)</span>
        <input value={form.nickname} maxLength={20} onChange={(e) => setForm({ ...form, nickname: e.target.value })} placeholder="Bin" autoComplete="off" />
      </label>
      {form.nickname && !valid && <Notice>Use 1 to 20 letters, no numbers.</Notice>}
      <fieldset className="mt-fieldset"><legend>How old is your child?</legend>
        <div className="mt-ages">{AGES.map((a) => <button key={a} type="button" className={`mt-age ${form.age === a ? "on" : ""}`} aria-pressed={form.age === a} onClick={() => setForm({ ...form, age: a })}>{a}</button>)}</div>
        <p className="mt-band">🌱 {form.age <= 7 ? "Group A (ages 6–7): short sentences, more pictures, big buttons, a slower voice." : "Group B (ages 8–10): longer sentences and questions to answer."}</p>
      </fieldset>
      <fieldset className="mt-fieldset"><legend>Pick an avatar</legend>
        <div className="mt-avatars">{Object.keys(AVATARS).map((a) => <Avatar key={a} avatar={a} size={78} selected={form.avatar === a} onClick={() => setForm({ ...form, avatar: a })} />)}</div>
      </fieldset>
      <Button size="parent" className="mt-block" disabled={!valid || busy} onClick={save}>{busy ? "Saving…" : childId ? "Save" : "Create profile"}</Button>
      <Button type="ghost" size="parent" className="mt-block" onClick={() => navigate(-1)}>Cancel</Button>
    </div>
  );
}

const FACTS = ["Cats sleep a lot!", "A rabbit's ears can turn around!", "Bananas grow in bunches!", "The sun is a star!", "Ducks can swim and fly!"];

export function LimitScreen({ onBye }) {
  return (
    <div className="mt-stage mt-stage-grape" role="status">
      <Momo state="comfort" size={190} title="Momo is sleepy" />
      <h1 className="mt-display mt-grape-text">Great work today!</h1>
      <p className="mt-title">Momo is sleepy. See you tomorrow!</p>
      <p className="mt-muted">You practised enough today. Come back tomorrow!</p>
      <Button icon="👋" onClick={onBye}>Bye bye!</Button>
    </div>
  );
}

export function TopicsPage() {
  const { childId } = useParams();
  const navigate = useNavigate();
  const [child, setChild] = useState(null);
  const [topics, setTopics] = useState(null);
  const [groups, setGroups] = useState([]);
  const [group, setGroup] = useState(null);
  const [resume, setResume] = useState(null);
  const [starting, setStarting] = useState(false);
  const [limit, setLimit] = useState(false);
  const [error, setError] = useState("");
  const [fact] = useState(() => FACTS[Math.floor(Math.random() * FACTS.length)]);
  const [wardrobe, setWardrobe] = useState(null);
  const [dressing, setDressing] = useState(false);
  const [wearError, setWearError] = useState("");

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const [{ children }, { topics: list, groups: sets }] = await Promise.all([tutorApi.children(), tutorApi.topics()]);
        const c = children.find((x) => x.id === childId);
        if (!c) return navigate("/tutor", { replace: true });
        if (!live) return;
        setChild(c); setTopics(list); setGroups(sets ?? []); setGroup((sets ?? [])[0]?.id ?? null);
        tutorApi.wardrobe(childId).then((w) => live && setWardrobe(w)).catch(() => { /* Momo just wears nothing */ });
        const saved = savedSession(childId);
        if (saved) {
          try {
            const { session } = await tutorApi.getSession(saved);
            if (live && session.status === "active") setResume(session); else forgetSession(childId);
          } catch { forgetSession(childId); }
        }
      } catch (err) { if (live) setError(friendlyError(err)); }
    })();
    return () => { live = false; };
  }, [childId, navigate]);

  const start = useCallback(async (topicId) => {
    setStarting(true); setError("");
    try {
      const { session } = await tutorApi.startSession(childId, topicId);
      rememberSession(childId, session.id);
      navigate(`/tutor/lesson/${session.id}`);
    } catch (err) {
      setStarting(false);
      if (err.code === "DAILY_LIMIT_REACHED") setLimit(true); else setError(friendlyError(err));
    }
  }, [childId, navigate]);

  // Dressing Momo up changes a picture only: no stars, no level, nothing that is scored.
  const wear = async (costume) => {
    const next = wardrobe.costume === costume ? null : costume;
    setWardrobe((w) => ({ ...w, costume: next }));
    setWearError("");
    try { await tutorApi.wearCostume(childId, next); } catch {
      setWearError("Momo can't change clothes right now. Try again!");
      try { setWardrobe(await tutorApi.wardrobe(childId)); } catch { /* keep what is on screen */ }
    }
  };

  const newStory = async () => {
    try { await tutorApi.finishSession(resume.id); } catch { /* already over */ }
    forgetSession(childId); setResume(null);
  };

  if (limit) return <LimitScreen onBye={() => navigate("/tutor")} />;
  if (starting) {
    return (
      <div className="mt-stage mt-stage-sky" role="status" aria-live="polite">
        <Momo state="thinking" size={240} className="mt-bob" />
        <h1 className="mt-display">Momo is making your story…</h1>
        <div className="mt-dots" aria-hidden="true"><i /><i /><i /></div>
        <p className="mt-muted">Wait a little bit ✨</p>
        <div className="mt-fact">🐱 Did you know? {fact}</div>
      </div>
    );
  }
  if (!topics) return error ? <div className="mt-page"><Notice>{error}</Notice></div> : <Spinner />;
  // One group at a time: 24 cards at once is too much to choose from for a 6-year-old.
  const picked = groups.find((g) => g.id === group);
  const shown = picked ? picked.topics.map((id) => topics.find((t) => t.id === id)).filter(Boolean) : topics;
  return (
    <div className="mt-stage mt-stage-cream">
      <header className="mt-hibar">
        <button type="button" className="mt-hi" onClick={() => navigate("/tutor")} aria-label="Change who is learning">
          <Avatar avatar={child.avatar} size={52} /> <span>Hi, {child.nickname}!</span>
        </button>
        {wardrobe && (
          <button type="button" className="mt-dressup" onClick={() => setDressing(true)} aria-label="Dress Momo up">
            <Momo state="happy" size={56} costume={wardrobe.costume} />
            <span>Dress Momo</span>
          </button>
        )}
      </header>
      <h1 className="mt-display">What do you want to talk about?</h1>
      <p className="mt-muted">Tap a picture.</p>
      {error && <Notice>{error}</Notice>}
      {groups.length > 1 && (
        <div className="mt-groups" role="tablist" aria-label="Groups of topics">
          {groups.map((g) => (
            <button key={g.id} type="button" role="tab" aria-selected={group === g.id} className={`mt-group${group === g.id ? " on" : ""}`} onClick={() => setGroup(g.id)}>{g.label}</button>
          ))}
        </div>
      )}
      <div className="mt-topics">
        {shown.map((t) => <TopicCard key={t.id} topic={t} onClick={() => start(t.id)} />)}
        <TopicCard topic={{ id: "talk", label: "Free talk" }} onClick={() => navigate(`/tutor/talk/${childId}`)} />
      </div>
      {dressing && wardrobe && (
        <Modal label="Dress Momo up">
          <Momo state="happy" size={140} costume={wardrobe.costume} />
          <h2 className="mt-display">Dress Momo up!</h2>
          {wearError && <Notice>{wearError}</Notice>}
          <div className="mt-wardrobe">
            {wardrobe.unlocked.map((c) => (
              <button key={c.id} type="button" className={`mt-outfit${wardrobe.costume === c.id ? " on" : ""}`} onClick={() => wear(c.id)}>
                <span aria-hidden="true">{COSTUMES[c.id]?.icon ?? "✨"}</span><small>{c.label}</small>
              </button>
            ))}
            {wardrobe.locked.map((c) => (
              <span key={c.id} className="mt-outfit locked"><span aria-hidden="true">🔒</span><small>{c.hint}</small></span>
            ))}
          </div>
          {!wardrobe.unlocked.length && <p className="mt-muted">Play a lesson to win your first outfit!</p>}
          <div className="mt-row"><Button size="kid-b" onClick={() => { setDressing(false); setWearError(""); }}>Done</Button></div>
        </Modal>
      )}
      {resume && (
        <Modal label="Welcome back">
          <Momo state="hello" size={120} />
          <h2 className="mt-display">Welcome back, {child.nickname}!</h2>
          <p className="mt-muted">Your {resume.topicLabel} story is waiting.</p>
          <Progress total={resume.totalItems} index={resume.currentIndex} />
          <p className="mt-muted">You did {resume.currentIndex} of {resume.totalItems}. Let's keep going!</p>
          <div className="mt-row">
            <Button type="ghost" size="kid-b" onClick={newStory}>New story</Button>
            <Button icon="▶️" onClick={() => navigate(`/tutor/lesson/${resume.id}`)}>Continue</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
