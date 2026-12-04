import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { AlertIcon } from "../components/icons.jsx";
import { previewAuth } from "../lib/supabase.js";
import { usePageMeta } from "../hooks/usePageMeta.js";

export default function LoginPage() {
  const [mode, setMode] = useState("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { login, loginGoogle, register, user, authError } = useAuth();
  const [notice, setNotice] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    if (user) {
      navigate("/tutor", { replace: true });
    }
  }, [user, navigate]);

  usePageMeta({
    title: mode === "login" ? "Log in" : "Create account",
    description: "Short English speaking lessons for children aged 6 to 10.",
  });

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        const result = await register(email, password, name);
        if (result?.confirmationRequired) setNotice('Check your email to confirm your account, then log in.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="hero-split">
      <div className="hero-photo">
        <div className="tutor-picture" style={{ padding: "4rem" }} aria-hidden="true">🦊 🐼 🌈</div>
        <div className="hero-scrim" aria-hidden="true" />
        <div className="hero-copy">
          <h1>A little English every day.</h1>
          <p>
            Explore animals, colours and nature together in short lessons.
            Earn stars after every activity.
          </p>
        </div>
      </div>

      <div className="hero-form-panel">
        <div className="form-card" style={{ width: "100%" }}>
          <span className="eyebrow">Speaking Tutor</span>
          <h2>{mode === "login" ? "Welcome back" : "Create your account"}</h2>
          <p>
            Parents manage profiles and practise English
            with their child every day.
          </p>

          {(error || authError) && (
            <div className="form-error" role="alert">
              <AlertIcon width={16} height={16} />
              <span>{error || authError}</span>
            </div>
          )}

          {notice && (
            <div className="auth-success" role="status" aria-live="polite">
              <span className="auth-success-icon" aria-hidden="true">✓</span>
              <div>
                <h3>Account created — check your email</h3>
                <p>{notice}</p>
              </div>
            </div>
          )}
          {!previewAuth && <button type="button" className="btn btn-secondary btn-block" disabled={submitting} onClick={async () => {
            setError(''); setSubmitting(true);
            try { await loginGoogle(); } catch (err) { setError(err.message); } finally { setSubmitting(false); }
          }}>Continue with Google</button>}
          <p className="text-center">Log in with a parent or teacher email</p>
          <form onSubmit={handleSubmit} noValidate>
            {mode === "register" && (
              <div className="field">
                <label htmlFor="name">Full name</label>
                <input
                  id="name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  autoComplete="name"
                />
              </div>
            )}
            <div className="field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={6}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
              />
            </div>

            <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
              {submitting && <span className="spinner" aria-hidden="true" />}
              {mode === "login" ? "Log in" : "Create account"}
            </button>
          </form>

          <p className="text-center" style={{ marginTop: "1.25rem", marginBottom: 0 }}>
            {mode === "login" ? "New here?" : "Already have an account?"}{" "}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setError("");
                setMode(mode === "login" ? "register" : "login");
              }}
            >
              {mode === "login" ? "Create an account" : "Log in instead"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
