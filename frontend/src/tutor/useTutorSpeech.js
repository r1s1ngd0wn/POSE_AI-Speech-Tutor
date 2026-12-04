import { useCallback, useEffect, useRef, useState } from "react";
import { tutorApi } from "./tutorApi.js";
import { createMediaRecorder } from "../hooks/mediaRecorder.js";

const Recognition = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
const MAX_TURN_MS = 9000;

const mimeType = () => {
  if (typeof MediaRecorder === "undefined") return "";
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((t) => MediaRecorder.isTypeSupported?.(t)) || "";
};
const fail = (code, message) => Object.assign(new Error(message), { code });

// The microphone is on only during the child's turn. Nothing is stored here.
//  - Server speech on:  record with MediaRecorder, send the audio to /attempts/audio.
//  - Server speech off: the browser's own SpeechRecognition makes the text, sent to /attempts.
// The tutor's voice is the server voice when available, otherwise the browser's.
export function useTutorSpeech() {
  const [status, setStatus] = useState(null);
  const audioRef = useRef(null);
  const activeRef = useRef(null);

  useEffect(() => {
    let live = true;
    tutorApi.speechStatus().then((s) => live && setStatus(s)).catch(() => live && setStatus({ stt: { enabled: false }, tts: { enabled: false } }));
    return () => { live = false; };
  }, []);

  const stopSpeaking = useCallback(() => {
    window.speechSynthesis?.cancel();
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
  }, []);

  const speakBrowser = useCallback((text) => new Promise((resolve) => {
    if (!window.speechSynthesis || !text) return resolve();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US"; u.rate = 0.9;
    u.onend = resolve; u.onerror = resolve;
    window.speechSynthesis.speak(u);
  }), []);

  // line: { line: "story" | "prompt" | "reveal" | "feedback", itemId?, stars? }
  const speak = useCallback(async (sessionId, line, fallbackText) => {
    stopSpeaking();
    if (status?.tts?.enabled && sessionId) {
      try {
        const blob = await tutorApi.voiceLine(sessionId, line);
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        await new Promise((resolve, reject) => { audio.onended = resolve; audio.onerror = reject; audio.play().catch(reject); });
        URL.revokeObjectURL(url);
        return;
      } catch { /* fall back to the browser's voice */ }
    }
    await speakBrowser(fallbackText);
  }, [status, stopSpeaking, speakBrowser]);

  const canListen = status?.stt?.enabled
    ? Boolean(typeof MediaRecorder !== "undefined" && navigator.mediaDevices?.getUserMedia)
    : Boolean(Recognition);

  // Returns { stop(), done } ; done resolves { audio: Blob } | { transcript, confidence, wordConfidences } | { empty: true }.
  const listen = useCallback(async () => {
    stopSpeaking();
    activeRef.current?.stop();
    if (status?.stt?.enabled) {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") throw fail("MIC_UNAVAILABLE", "This browser cannot record.");
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
      catch (err) { throw fail(err.name === "NotAllowedError" ? "MIC_BLOCKED" : "MIC_UNAVAILABLE", "No microphone."); }
      const type = mimeType();
      const rec = createMediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      let timer;
      const done = new Promise((resolve) => {
        rec.onstop = () => {
          clearTimeout(timer);
          stream.getTracks().forEach((t) => t.stop());
          const audio = new Blob(chunks, { type: rec.mimeType || type || "audio/webm" });
          resolve(audio.size > 800 ? { audio } : { empty: true });
        };
      });
      rec.start();
      timer = setTimeout(() => rec.state === "recording" && rec.stop(), MAX_TURN_MS);
      const ctrl = { stop: () => rec.state === "recording" && rec.stop(), done };
      activeRef.current = ctrl;
      return ctrl;
    }
    if (!Recognition) throw fail("MIC_UNAVAILABLE", "No speech recognition.");
    const r = new Recognition();
    r.lang = "en-US"; r.interimResults = false; r.continuous = false; r.maxAlternatives = 1;
    let settled = false;
    const done = new Promise((resolve, reject) => {
      const finish = (v) => { if (!settled) { settled = true; resolve(v); } };
      r.onresult = (e) => {
        const alt = e.results[0]?.[0];
        finish(alt?.transcript?.trim() ? { transcript: alt.transcript.trim(), confidence: alt.confidence } : { empty: true });
      };
      r.onerror = (e) => {
        if (e.error === "no-speech" || e.error === "aborted") return finish({ empty: true });
        if (!settled) { settled = true; reject(fail(e.error === "not-allowed" || e.error === "service-not-allowed" ? "MIC_BLOCKED" : "MIC_UNAVAILABLE", e.error)); }
      };
      r.onend = () => finish({ empty: true });
    });
    r.start();
    const ctrl = { stop: () => { try { r.stop(); } catch { /* already stopped */ } }, done };
    activeRef.current = ctrl;
    return ctrl;
  }, [status, stopSpeaking]);

  useEffect(() => () => { stopSpeaking(); activeRef.current?.stop(); }, [stopSpeaking]);

  return { ready: status !== null, canListen, listen, speak, stopSpeaking };
}
