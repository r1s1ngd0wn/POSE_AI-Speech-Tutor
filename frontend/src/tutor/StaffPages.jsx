import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { api } from "../lib/api.js";
import { tutorApi } from "./tutorApi.js";
import { Logo } from "./Momo.jsx";
import { Button, Notice, Spinner, StatCard } from "./ui.jsx";
import { friendlyError, LOGOUT_FAILED } from "./friendlyError.js";

// The staff area: teachers check the system's stars, admins watch accounts and AI spending. Both use the
// parent area's layout so the whole product looks like one app.

const TOPIC_ICON = {
  animals: "🐱", colors: "🎨", food: "🍎", nature: "🌳", space: "🚀", body: "✋", toys: "🧸", weather: "🌈",
  fruit: "🍓", vegetables: "🥕", drinks: "🧃", treats: "🍪", pets: "🐹", sea: "🐬", birds: "🦉", bugs: "🐝",
  garden: "🌻", clothes: "👕", numbers: "🔢", shapes: "🔷", transport: "🚂", jobs: "🧑‍🍳", sports: "⚽", music: "🎸",
};
const ACTIVITY = { listen_repeat: "Listen and repeat", name_picture: "Name the picture", answer_question: "Answer the question" };

function StaffShell({ children, active }) {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const admin = user?.role === "admin";
  const [logoutError, setLogoutError] = useState("");
  const signOut = () => { setLogoutError(""); logout().then(() => navigate("/tutor/login")).catch(() => setLogoutError(LOGOUT_FAILED)); };
  return (
    <div className="mt-parent">
      <aside className="mt-side">
        <button type="button" className="mt-side-logo" onClick={() => navigate(admin ? "/tutor/admin" : "/tutor/teacher")} aria-label="Momo Talk"><Logo size="sm" /></button>
        <p className="mt-cap">{admin ? "ADMIN" : "TEACHER"}</p>
        <p className="mt-muted mt-small">{user?.name || user?.email}</p>
        <nav className="mt-nav" aria-label="Staff menu">
          <button type="button" className={active === "review" ? "on" : ""} onClick={() => navigate("/tutor/teacher")}>🧑‍🏫 Review scoring</button>
          {admin && <button type="button" className={active === "users" ? "on" : ""} onClick={() => navigate("/tutor/admin")}>👥 Accounts</button>}
          {admin && <button type="button" className={active === "ai" ? "on" : ""} onClick={() => navigate("/tutor/admin/ai")}>🤖 AI usage</button>}
        </nav>
        <span className="mt-grow" />
        {logoutError && <Notice>{logoutError}</Notice>}
        <button type="button" className="mt-link" onClick={signOut}>Log out</button>
      </aside>
      <section className="mt-main">{children}</section>
    </div>
  );
}

// --- teacher -------------------------------------------------------------------------------------

// One answer to check. The teacher says whether the stars look right, and may note an unclear question.
function ReviewCard({ item, onJudge }) {
  const [note, setNote] = useState("");
  const [issue, setIssue] = useState(false);
  const [busy, setBusy] = useState(false);
  const send = async (verdict) => {
    setBusy(true);
    try { await onJudge(item.reviewId, { verdict, note: note.trim() || undefined, contentIssue: issue }); }
    finally { setBusy(false); }
  };
  const said = item.responseMode === "speech" ? item.transcript : item.responseMode === "picture" ? item.chosenPicture : null;
  return (
    <article className="mt-review">
      <header>
        <span className="mt-pill mt-pill-line">{TOPIC_ICON[item.topic?.toLowerCase()] || "⭐"} {item.topic}</span>
        <span className="mt-pill mt-pill-line">Group {item.ageBand}</span>
        <span className="mt-pill mt-pill-line">{ACTIVITY[item.activityType] || item.activityType}</span>
        {item.source === "ai" && <span className="mt-pill mt-pill-ai">AI written</span>}
        <span className="mt-grow" />
        <b className="mt-review-stars">{"⭐".repeat(item.system.stars || 0) || "—"}</b>
      </header>
      <h3>{item.prompt}</h3>
      <dl className="mt-review-facts">
        <div><dt>Expected</dt><dd>{item.target || "—"}</dd></div>
        <div><dt>The child {item.responseMode === "picture" ? "picked" : "said"}</dt><dd>{said || <i>(skipped)</i>}</dd></div>
        {item.system.confidence !== null && item.system.confidence !== undefined && (
          <div><dt>Heard clearly</dt><dd>{Math.round(item.system.confidence * 100)}%</dd></div>
        )}
        <div><dt>Rubric</dt><dd>{item.system.rubricVersion}</dd></div>
      </dl>
      {item.judged ? (
        <p className="mt-muted mt-small">
          You said: {{ agree: "the stars are right", too_high: "too many stars", too_low: "too few stars" }[item.myJudgment?.verdict]}
          {item.myJudgment?.contentIssue ? " · flagged the question" : ""}
          {item.myJudgment?.note ? ` · “${item.myJudgment.note}”` : ""}
        </p>
      ) : (
        <>
          <label className="mt-field">
            <span>Note (optional)</span>
            <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Anything unclear about this activity?" />
          </label>
          <label className="mt-check"><input type="checkbox" checked={issue} onChange={(e) => setIssue(e.target.checked)} /> The question itself has a problem</label>
          <div className="mt-row">
            <Button size="parent" icon="👍" disabled={busy} onClick={() => send("agree")}>Stars are right</Button>
            <Button type="ghost" size="parent" icon="⬇️" disabled={busy} onClick={() => send("too_high")}>Too many stars</Button>
            <Button type="ghost" size="parent" icon="⬆️" disabled={busy} onClick={() => send("too_low")}>Too few stars</Button>
          </div>
        </>
      )}
    </article>
  );
}

export function TeacherReviewPage() {
  const [summary, setSummary] = useState(null);
  const [items, setItems] = useState(null);
  const [status, setStatus] = useState("unjudged");
  const [topic, setTopic] = useState("");
  const [activity, setActivity] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [s, q] = await Promise.all([tutorApi.reviewSummary(), tutorApi.reviewQueue({ status, limit: 50 })]);
      setSummary(s.summary); setItems(q.items);
    } catch (e) { setError(friendlyError(e)); setItems([]); }
  }, [status]);
  useEffect(() => { setItems(null); load(); }, [load]);

  const judge = async (reviewId, body) => {
    setError("");
    try {
      const { item } = await tutorApi.judgeReview(reviewId, body);
      setItems((list) => (status === "unjudged" ? list.filter((i) => i.reviewId !== reviewId) : list.map((i) => (i.reviewId === reviewId ? item : i))));
      setSummary((await tutorApi.reviewSummary()).summary);
    } catch (e) { setError(friendlyError(e)); }
  };

  const topics = useMemo(() => [...new Set((items || []).map((i) => i.topic))].sort(), [items]);
  const shown = (items || []).filter((i) => (!topic || i.topic === topic) && (!activity || i.activityType === activity));

  return (
    <StaffShell active="review">
      <header className="mt-head">
        <div>
          <h1>Review the scoring 🧑‍🏫</h1>
          <p className="mt-muted">Answers from families who turned on teacher review. No name, age or date is shown, so nothing here points back to a child.</p>
        </div>
        <Button size="parent" icon="🔄" onClick={load}>Reload</Button>
      </header>
      {error && <Notice>{error}</Notice>}
      {summary && (
        <div className="mt-stats">
          <StatCard icon="📥" value={summary.reviewable} label="Answers you may review" />
          <StatCard icon="✅" value={summary.judged} label="Checked by you" />
          <StatCard icon="🤝" value={summary.agreementRate === null ? "—" : `${Math.round(summary.agreementRate * 100)}%`} label="You agree with the system" />
          <StatCard icon="🚩" value={summary.contentIssues} label="Questions you flagged" />
        </div>
      )}
      <section className="mt-card">
        <div className="mt-filters">
          <label className="mt-field"><span>Show</span>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="unjudged">Not checked yet</option>
              <option value="all">Everything</option>
            </select>
          </label>
          <label className="mt-field"><span>Topic</span>
            <select value={topic} onChange={(e) => setTopic(e.target.value)}>
              <option value="">All topics</option>
              {topics.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label className="mt-field"><span>Activity</span>
            <select value={activity} onChange={(e) => setActivity(e.target.value)}>
              <option value="">All activities</option>
              {Object.entries(ACTIVITY).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>
        {summary && summary.judged > 0 && (
          <p className="mt-muted mt-small">
            Of your {summary.judged} {summary.judged === 1 ? "check" : "checks"}: {summary.agree} agreed, {summary.tooHigh} said too many stars, {summary.tooLow} said too few.
            This agreement share is the pilot's measure of whether the scoring rules match a teacher's judgement.
          </p>
        )}
      </section>
      {items === null ? <Spinner /> : !shown.length ? (
        <section className="mt-card mt-center">
          <p className="mt-muted">
            {items.length ? "Nothing matches these filters."
              : summary?.reviewable ? "Everything has been checked. 🎉"
                : "No answers to review yet. They appear once a parent turns on teacher review."}
          </p>
        </section>
      ) : (
        <div className="mt-reviews">{shown.map((i) => <ReviewCard key={i.reviewId} item={i} onJudge={judge} />)}</div>
      )}
    </StaffShell>
  );
}

// --- admin ---------------------------------------------------------------------------------------

const ROLE_LABEL = { user: "Family", teacher: "Teacher", admin: "Admin" };

export function AdminUsersPage() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [query, setQuery] = useState({ q: "", role: "", status: "all", page: 1 });
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState("");

  // Every keystroke in the search box asks again, so a late answer to an older query is ignored.
  useEffect(() => {
    let live = true;
    setError("");
    api.listAdminUsers(query)
      .then((d) => live && setData(d))
      .catch((e) => { if (live) { setError(friendlyError(e)); setData({ users: [], total: 0, totalPages: 0, page: 1 }); } });
    return () => { live = false; };
  }, [query]);

  const setActive = async (id, isActive) => {
    setError(""); setNotice(""); setBusyId(id);
    try {
      const { user: updated } = await api.setAdminUserActive(id, isActive);
      setData((d) => ({ ...d, users: d.users.map((u) => (u.id === id ? updated : u)) }));
      setNotice(isActive ? "Account turned back on." : "Account turned off. The person is signed out everywhere.");
    } catch (e) { setError(friendlyError(e)); } finally { setBusyId(""); }
  };

  const set = (patch) => setQuery((q) => ({ ...q, page: 1, ...patch }));
  return (
    <StaffShell active="users">
      <header className="mt-head">
        <div><h1>Accounts 👥</h1><p className="mt-muted">Every account that can sign in. Children have no account of their own: they sit under a parent's.</p></div>
      </header>
      {error && <Notice>{error}</Notice>}{notice && <Notice tone="ok">{notice}</Notice>}
      <section className="mt-card">
        <div className="mt-filters">
          <label className="mt-field"><span>Search</span>
            <input value={query.q} maxLength={100} placeholder="Name or e-mail" onChange={(e) => set({ q: e.target.value })} />
          </label>
          <label className="mt-field"><span>Role</span>
            <select value={query.role} onChange={(e) => set({ role: e.target.value })}>
              <option value="">All roles</option>
              {Object.entries(ROLE_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="mt-field"><span>Status</span>
            <select value={query.status} onChange={(e) => set({ status: e.target.value })}>
              <option value="all">On and off</option>
              <option value="active">On</option>
              <option value="inactive">Off</option>
            </select>
          </label>
        </div>
      </section>
      {data === null ? <Spinner /> : (
        <section className="mt-card">
          <h2>{data.total} {data.total === 1 ? "account" : "accounts"}</h2>
          {!data.users.length ? <p className="mt-muted">No account matches this search.</p> : (
            <div className="mt-table" role="table">
              <div className="mt-tr mt-th" role="row"><span role="columnheader">Person</span><span role="columnheader">Role</span><span role="columnheader">Joined</span><span role="columnheader">Status</span><span role="columnheader" /></div>
              {data.users.map((u) => (
                <div key={u.id} className="mt-tr" role="row">
                  <span role="cell"><b>{u.name || "(no name)"}</b><small>{u.email}</small></span>
                  <span role="cell">{ROLE_LABEL[u.role] || u.role}</span>
                  <span role="cell">{u.createdAt ? new Date(u.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"}</span>
                  <span role="cell"><i className={`mt-dot ${u.isActive ? "on" : ""}`} aria-hidden="true" /> {u.isActive ? "On" : "Off"}</span>
                  <span role="cell">
                    {u.id === user?.id ? <small className="mt-muted">You</small> : (
                      <button type="button" className={u.isActive ? "mt-danger mt-danger-sm" : "mt-link"} disabled={busyId === u.id} onClick={() => setActive(u.id, !u.isActive)}>
                        {u.isActive ? "Turn off" : "Turn on"}
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
          {data.totalPages > 1 && (
            <div className="mt-row">
              <Button type="ghost" size="parent" disabled={data.page <= 1} onClick={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}>← Back</Button>
              <span className="mt-muted mt-small">Page {data.page} of {data.totalPages}</span>
              <Button type="ghost" size="parent" disabled={data.page >= data.totalPages} onClick={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}>Next →</Button>
            </div>
          )}
          <p className="mt-muted mt-small">Turning an account off keeps its data and signs the person out. Roles are set in the database, not here.</p>
        </section>
      )}
    </StaffShell>
  );
}

const money = (value) => (value === null || value === undefined ? "—" : `$${Number(value).toFixed(Number(value) < 1 ? 4 : 2)}`);
const count = (value) => Number(value || 0).toLocaleString("en-GB");
const wait = (ms) => (!ms ? "—" : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);
const day = (date) => new Date(date).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const CAPABILITY = { lesson: "Lesson & chat", speech: "Speech to text", tts: "Momo's voice", coach: "Coach", critique: "Critique", embed: "Embedding" };
const STATUS = { ok: "ok", error: "error", timeout: "timeout", invalid_json: "bad reply", refused: "refused" };

export function AdminAiPage() {
  const [range, setRange] = useState(30);
  const [usage, setUsage] = useState(null);
  const [logs, setLogs] = useState(null);
  const [filters, setFilters] = useState({ status: "", capability: "", provider: "", page: 1 });
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    setUsage(null);
    api.getAdminAiUsage(range).then((d) => live && setUsage(d)).catch((e) => { if (live) { setError(friendlyError(e)); setUsage(false); } });
    return () => { live = false; };
  }, [range]);

  useEffect(() => {
    let live = true;
    setLogs(null);
    api.listAdminAiLogs({ ...filters, range }).then((d) => live && setLogs(d)).catch((e) => { if (live) { setError(friendlyError(e)); setLogs(false); } });
    return () => { live = false; };
  }, [filters, range]);

  const peak = Math.max(1, ...((usage?.trend || []).map((d) => d.requests)));
  const set = (patch) => { setError(""); setFilters((f) => ({ ...f, page: 1, ...patch })); };
  return (
    <StaffShell active="ai">
      <header className="mt-head">
        <div><h1>AI usage 🤖</h1><p className="mt-muted">What the app asked the model, how long it took and what it cost. Prompts and answers are never logged.</p></div>
        <label className="mt-field"><span>Period</span>
          <select value={range} onChange={(e) => { setError(""); setRange(Number(e.target.value)); }}>
            {[7, 30, 90].map((d) => <option key={d} value={d}>Last {d} days</option>)}
          </select>
        </label>
      </header>
      {error && <Notice>{error}</Notice>}
      {usage === null ? <Spinner /> : usage === false ? (
        <section className="mt-card"><p className="mt-muted">The usage summary needs the ai_logs table and its summary function in the database (see docs/SETUP.md).</p></section>
      ) : (
        <>
          <div className="mt-stats">
            <StatCard icon="📨" value={count(usage.requests)} label="Requests" />
            <StatCard icon="🔡" value={count(usage.tokensIn + usage.tokensOut)} label={`Tokens · ${count(usage.tokensIn)} in, ${count(usage.tokensOut)} out`} />
            <StatCard icon="💵" value={money(usage.knownCostUsd)} label={usage.unknownCostRequests ? `Known cost · ${usage.unknownCostRequests} unpriced` : "Known cost"} />
            <StatCard icon="⏱️" value={wait(usage.avgLatencyMs)} label="Average wait" />
            <StatCard icon="⚠️" value={usage.failedRequests} label="Failed" />
            <StatCard icon="🛡️" value={usage.refusedRequests} label="Refused by the filter" />
          </div>
          <section className="mt-card">
            <h2>Requests a day</h2>
            {!usage.trend?.length ? <p className="mt-muted">Nothing in this period.</p> : (
              <>
                <div className="mt-trend" role="img" aria-label={`Requests a day over the last ${range} days, highest ${peak}`}>
                  {usage.trend.map((d) => (
                    <span key={d.date} className="mt-trend-bar" title={`${d.date}: ${d.requests} requests${d.failedRequests ? `, ${d.failedRequests} failed` : ""}`}>
                      <i style={{ height: `${Math.round((d.requests / peak) * 100)}%` }} className={d.failedRequests ? "bad" : ""} />
                    </span>
                  ))}
                </div>
                <p className="mt-trend-axis mt-muted mt-small">
                  <span>{day(usage.trend[0].date)}</span>
                  <span>Highest {peak} a day · pink marks a day with a failure</span>
                  <span>{day(usage.trend[usage.trend.length - 1].date)}</span>
                </p>
              </>
            )}
          </section>
        </>
      )}
      <section className="mt-card">
        <h2>Recent calls</h2>
        <div className="mt-filters">
          <label className="mt-field"><span>Result</span>
            <select value={filters.status} onChange={(e) => set({ status: e.target.value })}>
              <option value="">Any result</option>
              {Object.entries(STATUS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="mt-field"><span>What for</span>
            <select value={filters.capability} onChange={(e) => set({ capability: e.target.value })}>
              <option value="">Anything</option>
              {Object.entries(CAPABILITY).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          <label className="mt-field"><span>Provider</span>
            <select value={filters.provider} onChange={(e) => set({ provider: e.target.value })}>
              <option value="">Any provider</option>
              {["gemini", "openrouter", "groq", "xai", "local"].map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
        </div>
        {logs === null ? <Spinner /> : logs === false ? <p className="mt-muted">The log table is not available on this server.</p> : !logs.logs.length ? (
          <p className="mt-muted">No call matches these filters.</p>
        ) : (
          <>
            <div className="mt-table mt-table-logs" role="table">
              <div className="mt-tr mt-th" role="row"><span role="columnheader">When</span><span role="columnheader">What for</span><span role="columnheader">Model</span><span role="columnheader">Tokens</span><span role="columnheader">Wait</span><span role="columnheader">Result</span></div>
              {logs.logs.map((l) => (
                <div key={l.id} className="mt-tr" role="row">
                  <span role="cell">{new Date(l.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                  <span role="cell">{CAPABILITY[l.capability] || l.capability}</span>
                  <span role="cell"><b>{l.provider}</b><small>{l.model || "—"}</small></span>
                  <span role="cell">{(l.tokens_in ?? 0) + (l.tokens_out ?? 0) ? count((l.tokens_in ?? 0) + (l.tokens_out ?? 0)) : "—"}</span>
                  <span role="cell">{wait(l.latency_ms)}</span>
                  <span role="cell"><i className={`mt-dot ${l.status === "ok" ? "on" : "bad"}`} aria-hidden="true" /> {STATUS[l.status] || l.status}{l.error_code ? ` · ${l.error_code}` : ""}</span>
                </div>
              ))}
            </div>
            <div className="mt-row">
              <Button type="ghost" size="parent" disabled={filters.page <= 1} onClick={() => setFilters((f) => ({ ...f, page: f.page - 1 }))}>← Back</Button>
              <span className="mt-muted mt-small">{logs.total} calls · page {logs.page}</span>
              <Button type="ghost" size="parent" disabled={filters.page * logs.pageSize >= logs.total} onClick={() => setFilters((f) => ({ ...f, page: f.page + 1 }))}>Next →</Button>
            </div>
          </>
        )}
      </section>
    </StaffShell>
  );
}
