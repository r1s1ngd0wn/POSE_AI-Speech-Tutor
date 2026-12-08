import { request } from "../lib/api.js";

// Everything the tutor screens call. Routes marked "pin" need the parent's PIN token (see useParentPin.jsx).
const P = "/tutor";
const pin = (token) => (token ? { "X-Parent-Pin-Token": token } : {});
const json = (method, body, token) => ({ method, body, headers: pin(token) });

export const tutorApi = {
  topics: () => request(`${P}/topics`),
  consent: () => request(`${P}/consent`),
  acceptConsent: (version) => request(`${P}/consent`, json("POST", { version })),
  privacy: () => request(`${P}/privacy`),
  setPin: (pinValue, currentPin) => request(`${P}/pin`, json("POST", currentPin ? { pin: pinValue, currentPin } : { pin: pinValue })),
  verifyPin: (pinValue) => request(`${P}/pin/verify`, json("POST", { pin: pinValue })),
  setPermissions: (perms, token) => request(`${P}/privacy/permissions`, json("PUT", perms, token)),
  setLimit: (minutes, token) => request(`${P}/privacy/limit`, json("PUT", { minutes }, token)),
  deleteAll: (token) => request(`${P}/data`, json("DELETE", undefined, token)),

  children: () => request(`${P}/children`),
  createChild: (body, token) => request(`${P}/children`, json("POST", body, token)),
  updateChild: (id, body, token) => request(`${P}/children/${id}`, json("PATCH", body, token)),
  deleteChild: (id, token) => request(`${P}/children/${id}`, json("DELETE", undefined, token)),
  progress: (id, token) => request(`${P}/children/${id}/progress`, { headers: pin(token) }),
  report: (id, token) => request(`${P}/children/${id}/report`, { headers: pin(token) }),
  createReport: (id, token) => request(`${P}/children/${id}/report`, json("POST", undefined, token)),
  exportChild: (id, token) => request(`${P}/children/${id}/export`, { headers: pin(token) }),

  wardrobe: (childId) => request(`${P}/children/${childId}/wardrobe`),
  wearCostume: (childId, costume) => request(`${P}/children/${childId}/costume`, json("PUT", { costume })),

  startSession: (childId, topicId) => request(`${P}/sessions`, json("POST", { childId, topicId })),
  getSession: (id) => request(`${P}/sessions/${id}`),
  finishSession: (id) => request(`${P}/sessions/${id}/finish`, { method: "POST" }),
  attempt: (id, body) => request(`${P}/sessions/${id}/attempts`, json("POST", body)),
  audioAttempt: (id, audio, query) => {
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null)).toString();
    return request(`${P}/sessions/${id}/attempts/audio?${qs}`, { method: "POST", body: audio, headers: { "Content-Type": audio.type || "audio/webm" } });
  },
  chat: (childId, message, history, chatId, source, thinkMs) => request(`${P}/chat`, json("POST", { childId, message, history, chatId, source, thinkMs })),
  startChat: (childId) => request(`${P}/chat/sessions`, json("POST", { childId })),
  finishChat: (id) => request(`${P}/chat/sessions/${id}/finish`, { method: "POST" }),
  chatAudio: (audio, query) => {
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null)).toString();
    return request(`${P}/chat/audio?${qs}`, { method: "POST", body: audio, headers: { "Content-Type": audio.type || "audio/webm" } });
  },
  chats: (childId, token) => request(`${P}/children/${childId}/chats`, { headers: pin(token) }),
  chatDetail: (id, token) => request(`${P}/chats/${id}`, { headers: pin(token) }),
  deleteChat: (id, token) => request(`${P}/chats/${id}`, json("DELETE", undefined, token)),
  // Teacher review (role teacher or admin). The answers come back de-identified; see tutorReviewService.
  reviewSummary: () => request(`${P}/review/summary`),
  reviewQueue: (query = {}) => {
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== "")).toString();
    return request(`${P}/review/queue${qs ? `?${qs}` : ""}`);
  },
  judgeReview: (reviewId, body) => request(`${P}/review/${encodeURIComponent(reviewId)}/judgment`, json("POST", body)),

  speechStatus: () => request(`${P}/speech/status`),
  voiceLine: (id, query) => {
    const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null)).toString();
    return request(`${P}/sessions/${id}/speech?${qs}`, { raw: true }).then((res) => res.blob());
  },
};

export const newAttemptId = () => `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// A resume pointer: the child's unfinished lesson, kept on this device only.
const key = (childId) => `momotalk.session.${childId}`;
export const rememberSession = (childId, sessionId) => { try { localStorage.setItem(key(childId), sessionId); } catch { /* storage may be off */ } };
export const forgetSession = (childId) => { try { localStorage.removeItem(key(childId)); } catch { /* storage may be off */ } };
export const savedSession = (childId) => { try { return localStorage.getItem(key(childId)); } catch { return null; } };
