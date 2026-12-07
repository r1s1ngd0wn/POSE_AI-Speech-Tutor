import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { tutorApi } from "./tutorApi.js";
import { friendlyError } from "./friendlyError.js";
import { Button, Modal, Notice, Spinner } from "./ui.jsx";

// Holds the parent's PIN token and asks for the PIN when a parent-only screen or action needs it.
// A child shares the device, so the unlock ends as soon as someone leaves the parent screens, after two
// minutes without a touch or key press, or when the server token expires (10 minutes), whichever is first.
export const PIN_LENGTH = 4;
export const IDLE_MS = 2 * 60 * 1000;
const PARENT_PATHS = /^\/tutor\/(parent|children|pin|consent)(\/|$)/;
const ACTIVITY = ["pointerdown", "pointermove", "keydown", "wheel", "scroll"];

const PinContext = createContext(null);

export function PinProvider({ children }) {
  const unlock = useRef(null);  // { token, expiresAt, usedAt }
  const pending = useRef(null); // { promise, resolve, reject } while the PIN pad is open
  const [asking, setAsking] = useState(false);
  const { pathname } = useLocation();

  const current = useCallback(() => {
    const u = unlock.current;
    if (u && (Date.now() >= u.expiresAt || Date.now() - u.usedAt >= IDLE_MS)) unlock.current = null;
    return unlock.current?.token ?? null;
  }, []);

  const settle = useCallback((how, value) => {
    const p = pending.current;
    pending.current = null;
    setAsking(false);
    p?.[how](value);
  }, []);

  const requirePin = useCallback(() => {
    const token = current();
    if (token) return Promise.resolve(token);
    if (!pending.current) {
      const p = {};
      p.promise = new Promise((resolve, reject) => Object.assign(p, { resolve, reject }));
      pending.current = p;
      setAsking(true);
    }
    return pending.current.promise;
  }, [current]);

  const lock = useCallback(() => {
    unlock.current = null;
    if (pending.current) settle("reject", new Error("cancelled"));
  }, [settle]);

  const accept = useCallback((result) => {
    unlock.current = {
      token: result.token,
      expiresAt: result.expiresAt ? new Date(result.expiresAt).getTime() : Date.now() + 9 * 60 * 1000,
      usedAt: Date.now(),
    };
  }, []);

  useEffect(() => { if (!PARENT_PATHS.test(pathname)) lock(); }, [pathname, lock]);

  useEffect(() => {
    // current() first drops an unlock that has already gone idle, so a late touch cannot revive it.
    const touch = () => { if (current()) unlock.current.usedAt = Date.now(); };
    ACTIVITY.forEach((name) => window.addEventListener(name, touch, true));
    return () => ACTIVITY.forEach((name) => window.removeEventListener(name, touch, true));
  }, [current]);

  const value = useMemo(() => ({ requirePin, lock, isUnlocked: () => Boolean(current()), acceptToken: accept }), [requirePin, lock, current, accept]);
  return (
    <PinContext.Provider value={value}>
      {children}
      {asking && <PinModal onVerified={(result) => { accept(result); settle("resolve", result.token); }} onCancel={() => settle("reject", new Error("cancelled"))} />}
    </PinContext.Provider>
  );
}

export const useParentPin = () => useContext(PinContext);

// Route guard for the parent screens: nothing of the page is shown until the PIN has been given, and the
// page closes again once the unlock runs out.
export function RequirePin() {
  const navigate = useNavigate();
  const { requirePin, isUnlocked } = useParentPin();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (open) return undefined;
    let live = true;
    requirePin().then(() => live && setOpen(true), () => live && navigate("/tutor", { replace: true }));
    return () => { live = false; };
  }, [open, requirePin, navigate]);

  useEffect(() => {
    if (!open) return undefined;
    const timer = setInterval(() => { if (!isUnlocked()) navigate("/tutor", { replace: true }); }, 5000);
    return () => clearInterval(timer);
  }, [open, isUnlocked, navigate]);

  return open ? <Outlet /> : <Spinner />;
}

export function PinPad({ onDone, busy, error, title, hint }) {
  const [digits, setDigits] = useState("");
  const press = (d) => setDigits((v) => (v.length < PIN_LENGTH ? v + d : v));
  const erase = () => setDigits((v) => v.slice(0, -1));
  useEffect(() => { setDigits(""); }, [error]);
  // The fourth digit sends the PIN.
  useEffect(() => { if (digits.length === PIN_LENGTH && !busy) onDone(digits); }, [digits]); // eslint-disable-line react-hooks/exhaustive-deps
  // A parent on a computer can type the PIN: digits and Backspace.
  useEffect(() => {
    const onKey = (e) => {
      if (e.target?.tagName === "INPUT" || e.target?.tagName === "TEXTAREA") return;
      if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); }
      else if (e.key === "Backspace") { e.preventDefault(); erase(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className="mt-pinpad">
      <h2>{title}</h2>
      {hint && <p className="mt-muted">{hint}</p>}
      <div className="mt-pin-dots" aria-label={`${digits.length} of ${PIN_LENGTH} digits entered`}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => <span key={i} className={i < digits.length ? "on" : ""} />)}
      </div>
      {error && <Notice>{error}</Notice>}
      <div className="mt-keys">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"].map((k, i) =>
          k === "" ? <span key={i} /> :
          <button key={i} type="button" className="mt-key" disabled={busy} aria-label={k === "⌫" ? "Delete" : k} onClick={() => (k === "⌫" ? erase() : press(k))}>{k}</button>)}
      </div>
      {busy && <p className="mt-muted" role="status">Checking…</p>}
    </div>
  );
}

function PinModal({ onVerified, onCancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(pin) {
    setBusy(true); setError("");
    try { onVerified(await tutorApi.verifyPin(pin)); }
    catch (err) { setError(err.code === "PIN_LOCKED" ? "Too many tries. Please wait a few minutes." : err.code === "PIN_INCORRECT" ? "That PIN is not right. Try again." : friendlyError(err)); }
    finally { setBusy(false); }
  }
  return (
    <Modal label="Parent PIN">
      <PinPad title="Parents only 🔐" hint="Enter your PIN to continue." onDone={submit} busy={busy} error={error} />
      <Button type="ghost" size="parent" onClick={onCancel}>Back</Button>
    </Modal>
  );
}
