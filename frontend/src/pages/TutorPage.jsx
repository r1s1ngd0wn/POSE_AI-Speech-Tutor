import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';
import './tutor.css';

const avatars = { fox: '🦊', panda: '🐼', lion: '🦁', bunny: '🐰', owl: '🦉', frog: '🐸', bear: '🐻', cat: '🐱' };
const labels = { animals: 'Animals', colors: 'Colors', food: 'Food', nature: 'Nature', space: 'Space' };
const errorText = error => ({
  PIN_REQUIRED: 'Please unlock the parent area with your PIN again.',
  PIN_INCORRECT: 'That PIN is not right.', PIN_LOCKED: 'The PIN is locked for now. Please wait 5 minutes.',
  DAILY_LIMIT_REACHED: 'Your child has used today’s practice time.',
}[error.code] || error.message);

export default function TutorPage() {
  const { user } = useAuth();
  return <div className="page container tutor-page" key={user.id}>
    {user.role === 'teacher' || user.role === 'admin' ? <Teacher /> : <Family />}
  </div>;
}

function Family() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState('');
  const [pinToken, setPinToken] = useState('');
  const [childId, setChildId] = useState('');
  const [nickname, setNickname] = useState('');
  const [age, setAge] = useState(6);
  const [avatar, setAvatar] = useState('fox');
  const [agreed, setAgreed] = useState(false);
  const [session, setSession] = useState(null);
  const [progress, setProgress] = useState(null);
  const [report, setReport] = useState(null);

  async function load() {
    const [privacy, consent, children, topics] = await Promise.all([
      api.tutor('/privacy'), api.tutor('/consent'), api.tutor('/children'), api.tutor('/topics'),
    ]);
    setData({ ...privacy, ...consent, ...children, ...topics });
    setChildId(previous => children.children.some(c => c.id === previous) ? previous : children.children[0]?.id || '');
  }
  useEffect(() => { let active = true;
    // Only the mounted instance applies bootstrap results.
    Promise.all([api.tutor('/privacy'), api.tutor('/consent'), api.tutor('/children'), api.tutor('/topics')])
      .then(([privacy, consent, children, topics]) => { if (active) {
        setData({ ...privacy, ...consent, ...children, ...topics }); setChildId(children.children[0]?.id || '');
      } }).catch(err => { if (active) setError(errorText(err)); });
    return () => { active = false; };
  }, []);
  async function run(action) {
    if (busy) return;
    setBusy(true); setError('');
    try { await action(); } catch (err) {
      if (err.code === 'PIN_REQUIRED') { setPinToken(''); setProgress(null); setReport(null); }
      setError(errorText(err));
    } finally { setBusy(false); }
  }
  if (session) return <Lesson session={session} setSession={setSession} onHome={() => setSession(null)} />;
  return <>
    <h1>Practise speaking English together</h1>
    <p>Short lessons for children aged 6 to 10. Pick a picture or answer out loud.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {!data ? <><p role="status">{error ? 'Could not load the data.' : 'Loading…'}</p><button className="btn btn-secondary" disabled={busy} onClick={() => run(load)}>Try again</button></> : <>
      {!data.privacy.consent.upToDate ? <section className="tutor-card">
        <h2>For parents: please agree to continue</h2>
        <p>{data.consent.status}</p>
        <ul>{data.consent.points.map(p => <li key={p.id}>{p.vi || p.en}</li>)}</ul>
        <label><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} /> I have read this and I agree.</label>
        <button className="btn btn-primary" disabled={busy || !agreed} onClick={() => run(async () => {
          await api.tutor('/consent', { method: 'POST', body: { version: data.consent.version } }); await load();
        })}>Continue</button>
      </section> : <>
        <section className="tutor-card">
          <h2>Pick a child</h2>
          {data.children.length === 0 && <p>A parent can open the area below to add the first child.</p>}
          <div className="tutor-options">{data.children.map(child => <button className={`btn ${childId === child.id ? 'btn-primary' : 'btn-secondary'}`} key={child.id} onClick={() => { setChildId(child.id); setProgress(null); setReport(null); }}>
            {avatars[child.avatar]} {child.nickname}
          </button>)}</div>
          <h2>What would your child like to learn today?</h2>
          <div className="tutor-options">{data.topics.map(topic => <button className="btn btn-secondary" key={topic.id} disabled={busy || !childId} onClick={() => run(async () => {
            const result = await api.tutor('/sessions', { method: 'POST', body: { childId, topicId: topic.id } });
            setPinToken(''); setProgress(null); setReport(null); setSession(result.session);
          })}>{labels[topic.id] || topic.label}</button>)}</div>
          {busy && <p role="status">Working on it, please wait…</p>}
        </section>
        <section className="tutor-card">
          <h2>Parent area</h2>
          {!pinToken ? <form onSubmit={e => { e.preventDefault(); run(async () => {
            if (!data.privacy.pinSet) await api.tutor('/pin', { method: 'POST', body: { pin } });
            const result = await api.tutor('/pin/verify', { method: 'POST', body: { pin } });
            setPinToken(result.token); setPin(''); await load();
          }); }}>
            <label htmlFor="parent-pin">{data.privacy.pinSet ? 'Enter your parent PIN' : 'Create a parent PIN (4–6 digits)'}</label>
            <input id="parent-pin" type="password" inputMode="numeric" pattern="[0-9]{4,6}" minLength={4} maxLength={6} required value={pin} onChange={e => setPin(e.target.value)} autoComplete="off" />
            <button className="btn btn-primary" disabled={busy}>Open parent area</button>
          </form> : <>
            <button className="btn btn-secondary" onClick={() => { setPinToken(''); setProgress(null); setReport(null); }}>Lock parent area</button>
            <form onSubmit={e => { e.preventDefault(); run(async () => {
              await api.tutor('/children', { method: 'POST', pinToken, body: { nickname, age: Number(age), avatar } });
              setNickname(''); await load();
            }); }}>
              <h3>Add a child</h3>
              <label htmlFor="nickname">Nickname (not a real name)</label>
              <input id="nickname" required maxLength={20} value={nickname} onChange={e => setNickname(e.target.value)} />
              <label htmlFor="age">Age</label><select id="age" value={age} onChange={e => setAge(e.target.value)}>{[6,7,8,9,10].map(n => <option key={n}>{n}</option>)}</select>
              <label htmlFor="avatar">Avatar</label><select id="avatar" value={avatar} onChange={e => setAvatar(e.target.value)}>{Object.entries(avatars).map(([id, emoji]) => <option key={id} value={id}>{emoji} {id}</option>)}</select>
              <button className="btn btn-primary" disabled={busy || data.children.length >= 5}>Create profile</button>
            </form>
            {childId && <div className="tutor-options">
              <button className="btn btn-secondary" disabled={busy} onClick={() => run(async () => setProgress((await api.tutor(`/children/${childId}/progress`, { pinToken })).progress))}>See progress</button>
              <button className="btn btn-secondary" disabled={busy} onClick={() => run(async () => setReport((await api.tutor(`/children/${childId}/report`, { method: 'POST', pinToken })).report))}>Create report</button>
            </div>}
            <label><input type="checkbox" checked={data.privacy.permissions.teacherReview} disabled={busy} onChange={e => {
              const teacherReview = e.target.checked;
              run(async () => { await api.tutor('/privacy/permissions', { method: 'PUT', pinToken, body: { teacherReview } }); await load(); });
            }} /> Let teachers review anonymous answers</label>
            {progress && <div><h3>Progress</h3><p>{progress.sessionsCompleted} lessons completed · {progress.starsTotal} stars</p><p>Words to practise: {progress.wordsToPractice?.join(', ') || 'None yet'}</p></div>}
            {report && <div><h3>Learning report</h3><p>{report.narrative.summary}</p>{['strengths','focus','suggestions'].map(key => <ul key={key}>{report.narrative[key]?.map((line,i) => <li key={i}>{line}</li>)}</ul>)}<p>{report.disclaimer}</p></div>}
          </>}
        </section>
      </>}
    </>}
  </>;
}

function Lesson({ session, setSession, onHome }) {
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(null);
  const [hintUsed, setHintUsed] = useState(false);
  const recognition = useRef(null);
  const started = useRef(Date.now());
  const attemptCount = useRef(0);
  const current = session.current;
  useEffect(() => {
    started.current = Date.now(); attemptCount.current = 0; setHintUsed(false);
    return () => { if (recognition.current) {
      recognition.current.onresult = null; recognition.current.onerror = null; recognition.current.onend = null;
      recognition.current.abort(); recognition.current = null;
    } window.speechSynthesis?.cancel(); };
  }, [current?.id]);
  function speak() {
    if (!window.speechSynthesis) { setError('This browser cannot read aloud. Your child can read the sentence on screen.'); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(current.prompt);
    utterance.lang = 'en-US'; utterance.rate = 0.8;
    utterance.onend = () => { started.current = Date.now(); };
    window.speechSynthesis.speak(utterance);
  }
  async function submit(response) {
    setError(''); setBusy(true);
    try {
      const result = await api.tutor(`/sessions/${session.id}/attempts`, { method: 'POST', body: { itemId: current.id, response } });
      setFeedback(result);
    } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  function record() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) { setError('This browser cannot hear speech. Pick a picture or skip this one.'); return; }
    window.speechSynthesis?.cancel(); setError('');
    const mic = new SpeechRecognition(); recognition.current = mic;
    mic.lang = 'en-US'; mic.continuous = false; mic.interimResults = false;
    attemptCount.current++;
    const firstAttemptMs = Date.now() - started.current;
    mic.onresult = event => {
      const answer = event.results[0]?.[0];
      if (answer?.transcript?.trim()) submit({ mode: 'speech', transcript: answer.transcript,
        ...(Number.isFinite(answer.confidence) && answer.confidence > 0 ? { confidence: answer.confidence } : {}),
        firstAttemptMs, attemptCount: attemptCount.current, hintUsed });
      else setError('I could not hear that. Please try again.');
    };
    mic.onerror = () => { setError('No speech heard. Allow the microphone and try again, or pick a picture.'); setListening(false); };
    mic.onend = () => { setListening(false); recognition.current = null; };
    try { mic.start(); setListening(true); } catch { setError('Could not start the microphone. Please try again.'); }
  }
  return <section className="tutor-card tutor-lesson">
    <h1>{session.topicLabel}</h1><p>{session.story?.intro}</p>
    {error && <p role="alert" className="form-error">{error}</p>}
    {feedback ? <div role="status"><p className="tutor-stars">{'⭐'.repeat(feedback.result.stars || 0)}</p><h2>{feedback.feedback}</h2><p>{feedback.reveal}</p>
      <button className="btn btn-primary" onClick={() => { setSession(feedback.session); setFeedback(null); }}>Continue</button>
    </div> : session.status !== 'active' ? <><h2>Great work! All done! 🎉</h2><button className="btn btn-primary" onClick={onHome}>Back to the learning corner</button></> : <>
      <p>Activity {session.currentIndex + 1} of {session.totalItems}</p>
      <div className="tutor-picture">{current.picture?.emoji}</div><h2 lang="en">{current.prompt}</h2>
      <div className="tutor-options"><button className="btn btn-secondary" onClick={speak} disabled={listening || busy}>🔊 Listen</button>
        <button className="btn btn-primary" onClick={record} disabled={busy || listening}>🎤 {listening ? 'Listening…' : 'Answer'}</button>
        {listening && <button className="btn btn-secondary" onClick={() => recognition.current?.stop()}>Stop listening</button>}
      </div>
      {current.hint && <button className="btn btn-secondary" onClick={() => setHintUsed(true)}>Hint</button>}{hintUsed && <p>{current.hint}</p>}
      {current.choices?.length > 0 && <><p>You can also pick a picture:</p><div className="tutor-options">{current.choices.map(choice => <button className="btn btn-secondary" key={choice.id} disabled={busy || listening} onClick={() => submit({ mode: 'picture', choiceId: choice.id, firstAttemptMs: Date.now() - started.current, attemptCount: Math.max(1, attemptCount.current), hintUsed })}>{choice.emoji} {choice.label}</button>)}</div></>}
      <button className="btn btn-secondary" disabled={busy || listening} onClick={() => submit({ mode: 'abandoned' })}>Skip this one</button>
    </>}
  </section>;
}

function Teacher() {
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  async function load() { const result = await api.tutor('/review/queue'); setItems(result.items); setLoaded(true); }
  useEffect(() => { load().catch(err => setError(errorText(err))); }, []);
  return <><h1>Teacher review</h1><p>Only anonymous answers that parents allow are shown.</p>
    {error && <p role="alert" className="form-error">{error}</p>}
    <button className="btn btn-secondary" disabled={busy} onClick={() => load().then(() => setError('')).catch(err => setError(errorText(err)))}>Reload list</button>
    {loaded && !items.length && <p>Nothing to review yet.</p>}
    {items.map(item => <section key={item.reviewId} className="tutor-card"><h2>{item.prompt}</h2><p>Answer: {item.target}</p><p>Child said: {item.transcript || item.chosenPicture || '(skipped)'}</p><p>{'⭐'.repeat(item.system.stars || 0)}</p><div className="tutor-options">
      {Object.entries({ agree: 'Agree', too_high: 'Too many stars', too_low: 'Too few stars' }).map(([verdict,label]) => <button key={verdict} className="btn btn-secondary" disabled={busy} onClick={async () => {
        setBusy(true); setError(''); try { await api.tutor(`/review/${encodeURIComponent(item.reviewId)}/judgment`, { method: 'POST', body: { verdict } }); await load(); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
      }}>{label}</button>)}
    </div></section>)}
  </>;
}
