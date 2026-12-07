import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { Logo } from "./Momo.jsx";
import { Button, Notice, Spinner } from "./ui.jsx";
import { friendlyError } from "./friendlyError.js";

export default function TutorLogin() {
  const { login, loginGoogle, register, user, authError, loading } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (user) navigate("/tutor", { replace: true }); }, [user, navigate]);

  if (loading || user) return <Spinner label="Signing you in…" />;

  async function submit(e) {
    e.preventDefault();
    setError(""); setBusy(true);
    try {
      if (mode === "login") await login(email, password);
      else {
        const result = await register(email, password, name || "Parent");
        if (result?.confirmationRequired) setNotice("Check your email to confirm your account, then log in.");
      }
    } catch (err) { setError(friendlyError(err)); }
    finally { setBusy(false); }
  }

  return (
    <div className="mt-auth">
      <div className="mt-auth-hero">
        <Logo size="lg" />
        <p>Speak English with confidence, every day</p>
      </div>
      <form className="mt-card mt-form" onSubmit={submit} noValidate>
        <h1>{mode === "login" ? "Hello, parent 👋" : "Create an account"}</h1>
        {(error || authError) && <Notice>{error || authError}</Notice>}
        {notice && <Notice tone="ok">{notice}</Notice>}
        {mode === "register" && (
          <label className="mt-field"><span>Your name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </label>
        )}
        <Button type="ghost" size="parent" className="mt-block" disabled={busy} onClick={async () => { setError(""); try { await loginGoogle(); } catch (err) { setError(friendlyError(err)); } }}>Continue with Google</Button>
        <p className="mt-muted mt-center mt-small">or use email</p>
        <label className="mt-field"><span>Email</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="parent@email.com" />
        </label>
        <label className="mt-field"><span>Password</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={6} autoComplete={mode === "login" ? "current-password" : "new-password"} />
        </label>
        <Button size="parent" className="mt-block" onClick={submit} disabled={busy || !email || !password}>{busy ? "One moment…" : mode === "login" ? "Log in" : "Create account"}</Button>
        <Button type="ghost" size="parent" className="mt-block" onClick={() => { setMode(mode === "login" ? "register" : "login"); setError(""); }}>{mode === "login" ? "Create an account" : "I already have an account"}</Button>
        <p className="mt-muted mt-center">🔒 Only parents log in. Your child never needs a password. They just tap their own avatar.</p>
      </form>
    </div>
  );
}
