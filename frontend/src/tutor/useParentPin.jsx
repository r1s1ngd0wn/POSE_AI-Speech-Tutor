import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { tutorApi } from "./tutorApi.js";
import { Button, Modal, Notice } from "./ui.jsx";

// Holds the parent's PIN token (10 minutes) and asks for the PIN when a parent-only action needs it.
const PinContext = createContext(null);

export function PinProvider({ children }) {
  const [token, setToken] = useState(null);
  const expiry = useRef(0);
  const [asking, setAsking] = useState(null); // { resolve, reject }

  const valid = useCallback(() => (token && Date.now() < expiry.current ? token : null), [token]);
  const requirePin = useCallback(() => {
    const existing = valid();
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => setAsking({ resolve, reject }));
  }, [valid]);
  const lock = useCallback(() => { setToken(null); expiry.current = 0; }, []);

  const accept = useCallback((result) => {
    setToken(result.token);
    expiry.current = result.expiresAt ? new Date(result.expiresAt).getTime() : Date.now() + 9 * 60 * 1000;
  }, []);
  const onVerified = (result) => {
    accept(result);
    asking?.resolve(result.token);
    setAsking(null);
  };
  const onCancel = () => { asking?.reject(new Error("cancelled")); setAsking(null); };

  const value = useMemo(() => ({ requirePin, lock, unlocked: Boolean(valid()), acceptToken: accept }), [requirePin, lock, valid, accept]);
  return (
    <PinContext.Provider value={value}>
      {children}
      {asking && <PinModal onVerified={onVerified} onCancel={onCancel} />}
    </PinContext.Provider>
  );
}

export const useParentPin = () => useContext(PinContext);

export function PinPad({ onDone, busy, error, title, hint, maxLength = 6, submitLabel = "Unlock" }) {
  const [digits, setDigits] = useState("");
  const press = (d) => setDigits((v) => (v.length < maxLength ? v + d : v));
  useEffect(() => { setDigits(""); }, [error]);
  // A parent on a computer can type the PIN: digits, Backspace, Enter.
  useEffect(() => {
    const onKey = (e) => {
      if (e.target?.tagName === "INPUT" || e.target?.tagName === "TEXTAREA") return;
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); }
      else if (e.key === "Backspace") { e.preventDefault(); setDigits((v) => v.slice(0, -1)); }
      else if (e.key === "Enter" && !busy && digits.length >= 4) { e.preventDefault(); onDone(digits); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mt-pinpad">
      <h2>{title}</h2>
      {hint && <p className="mt-muted">{hint}</p>}
      <div className="mt-pin-dots" aria-label={`${digits.length} digits entered`}>
        {Array.from({ length: Math.max(4, digits.length) }, (_, i) => <span key={i} className={i < digits.length ? "on" : ""} />)}
      </div>
      {error && <Notice>{error}</Notice>}
      <div className="mt-keys">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((k, i) =>
          k === "" ? <span key={i} /> :
          <button key={i} type="button" className="mt-key" aria-label={k === "⌫" ? "Delete" : k} onClick={() => (k === "⌫" ? setDigits((v) => v.slice(0, -1)) : press(k))}>{k}</button>)}
      </div>
      <Button size="parent" disabled={busy || digits.length < 4} onClick={() => onDone(digits)}>{busy ? "Checking…" : submitLabel}</Button>
    </div>
  );
}

function PinModal({ onVerified, onCancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(pin) {
    setBusy(true); setError("");
    try { onVerified(await tutorApi.verifyPin(pin)); }
    catch (err) { setError(err.code === "PIN_LOCKED" ? "Too many tries. Please wait a few minutes." : err.code === "PIN_INCORRECT" ? "That PIN is not right. Try again." : err.message); }
    finally { setBusy(false); }
  }
  return (
    <Modal label="Parent PIN">
      <PinPad title="Parents only 🔐" hint="Enter your PIN to continue." onDone={submit} busy={busy} error={error} />
      <Button type="ghost" size="parent" onClick={onCancel}>Back</Button>
    </Modal>
  );
}
