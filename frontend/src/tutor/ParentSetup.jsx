import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { tutorApi } from "./tutorApi.js";
import { useParentPin, PinPad } from "./useParentPin.jsx";
import { Button, Notice, Spinner } from "./ui.jsx";
import Momo from "./Momo.jsx";
import { friendlyError } from "./friendlyError.js";

// First run: consent, then PIN. Then the first child profile.
export function ConsentPage() {
  const navigate = useNavigate();
  const [consent, setConsent] = useState(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { requirePin } = useParentPin();
  useEffect(() => { tutorApi.consent().then((r) => setConsent(r.consent)).catch((e) => setError(friendlyError(e))); }, []);

  async function accept() {
    setBusy(true); setError("");
    try {
      if ((await tutorApi.privacy()).privacy.pinSet) await requirePin();
      await tutorApi.acceptConsent(consent.version);
      const { privacy } = await tutorApi.privacy();
      navigate(privacy.pinSet ? "/tutor" : "/tutor/pin", { replace: true });
    } catch (err) { if (err.message !== "cancelled") setError(friendlyError(err)); setBusy(false); }
  }
  if (!consent && !error) return <Spinner />;
  const icons = { what: "🗣️", profile: "🧸", audio: "🎙️", ai: "✨", chat: "💬", optional: "👩‍🏫", rights: "🔐", delete: "🗑️" };
  return (
    <div className="mt-page mt-narrow">
      {consent?.status && <span className="mt-pill mt-pill-draft">Draft · {consent.version}</span>}
      <h1>Before your child starts</h1>
      <p className="mt-muted">Please read these short points.</p>
      {error && <Notice>{error}</Notice>}
      <ul className="mt-points">
        {(consent?.points || []).map((p, i) => (
          <li key={p.id} className="mt-card mt-point"><span className="mt-point-icon" aria-hidden="true">{icons[p.id] || ["🗣️", "🧸", "🎙️", "🗑️"][i % 4]}</span><span>{p.en}</span></li>
        ))}
      </ul>
      <label className="mt-check"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /> <span>I am the parent and I agree</span></label>
      <Button size="parent" className="mt-block" disabled={!agreed || busy || !consent} onClick={accept}>{busy ? "Saving…" : "I agree"}</Button>
    </div>
  );
}

export function PinSetupPage() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [first, setFirst] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    tutorApi.privacy().then(({ privacy }) => {
      if (!live) return;
      if (privacy.pinSet) navigate("/tutor", { replace: true }); else setReady(true);
    }).catch((e) => { if (live) { setError(friendlyError(e)); setReady(true); } });
    return () => { live = false; };
  }, [navigate]);

  async function onDone(pin) {
    setError("");
    if (!first) { setFirst(pin); return; }
    if (pin !== first) { setFirst(""); setError("The two PINs did not match. Let's start again."); return; }
    setBusy(true);
    try {
      await tutorApi.setPin(pin);
      navigate("/tutor", { replace: true });
    } catch (err) { setError(friendlyError(err)); setFirst(""); }
    finally { setBusy(false); }
  }
  if (!ready) return <Spinner />;
  return (
    <div className="mt-page mt-narrow mt-center mt-sky">
      <Momo state="hello" size={110} />
      <PinPad key={first ? "confirm" : "new"} title={first ? "Type it once more" : "Create a parent PIN"} hint={first ? "Just to be sure." : "4 digits. It unlocks settings and reports. Your child plays without it."} onDone={onDone} busy={busy} error={error} />
    </div>
  );
}
