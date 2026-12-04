import Momo from "./Momo.jsx";

export function Button({ type = "primary", size = "kid-a", icon, children, className = "", ...rest }) {
  return (
    <button type="button" className={`mt-btn mt-btn-${type} mt-btn-${size} ${className}`} {...rest}>
      {icon && <span className="mt-btn-icon" aria-hidden="true">{icon}</span>}
      <span>{children}</span>
    </button>
  );
}

export function Stars({ count = 0, size = 68, label = true }) {
  return (
    <div className="mt-stars" role={label ? "img" : undefined} aria-label={label ? `${count} out of 3 stars` : undefined}>
      {[1, 2, 3].map((n) => (
        <svg key={n} className={`mt-star ${n <= count ? "on" : "off"} ${n === 2 ? "mid" : ""}`} width={n === 2 ? size * 1.24 : size} height={n === 2 ? size * 1.24 : size} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z" strokeLinejoin="round" />
        </svg>
      ))}
    </div>
  );
}

export function Progress({ total, index }) {
  return (
    <div className="mt-progress" role="img" aria-label={`Activity ${Math.min(index + 1, total)} of ${total}`}>
      {Array.from({ length: total }, (_, i) => <span key={i} className={i < index ? "done" : i === index ? "current" : ""} />)}
    </div>
  );
}

export function StarPill({ value }) {
  return <span className="mt-pill mt-pill-star" aria-label={`${value} stars`}>⭐ {value}</span>;
}

export function TopBar({ onExit, total, index, stars }) {
  return (
    <div className="mt-topbar">
      <button type="button" className="mt-round-btn" onClick={onExit} aria-label="Stop and go back">✖️</button>
      {total ? <Progress total={total} index={index} /> : <span />}
      <StarPill value={stars ?? 0} />
    </div>
  );
}

const MIC = {
  idle: { icon: "🎤", label: "Tap & say" },
  listening: { icon: "🎙️", label: "Listening…" },
  thinking: { icon: "✨", label: "Hmm…" },
  retry: { icon: "🔁", label: "Try again" },
};
export function MicButton({ state = "idle", onClick, disabled }) {
  const m = MIC[state];
  return (
    <div className="mt-mic-wrap">
      <button type="button" className={`mt-mic mt-mic-${state}`} onClick={onClick} disabled={disabled || state === "thinking"} aria-label={state === "listening" ? "Stop recording" : "Start speaking"} aria-pressed={state === "listening"}>
        <span className="mt-mic-ring" aria-hidden="true" />
        <span className="mt-mic-icon" aria-hidden="true">{m.icon}</span>
      </button>
      <span className="mt-mic-label" aria-live="polite">{m.label}</span>
    </div>
  );
}

export function RoundAction({ icon, label, onClick, tone = "sky", disabled }) {
  return (
    <div className="mt-action">
      <button type="button" className={`mt-round-btn mt-round-lg mt-tone-${tone}`} onClick={onClick} disabled={disabled} aria-label={label}>{icon}</button>
      <span className="mt-action-label" aria-hidden="true">{label}</span>
    </div>
  );
}

export function TutorBubble({ state = "hello", children, onReplay }) {
  return (
    <div className="mt-bubble-row">
      <span className="mt-bubble-momo"><Momo state={state} size={72} /></span>
      <div className="mt-bubble">
        <p>{children}</p>
        {onReplay && <button type="button" className="mt-round-btn mt-tone-sky mt-round-sm" onClick={onReplay} aria-label="Hear it again">🔊</button>}
      </div>
    </div>
  );
}

const TOPIC_ART = {
  animals: ["🐱", "sun"], colors: ["🎨", "berry"], food: ["🍎", "leaf"], nature: ["🌳", "sky"], space: ["🚀", "grape"],
  body: ["✋", "leaf"], toys: ["🧸", "sun"], weather: ["🌈", "sky"],
  fruit: ["🍓", "berry"], vegetables: ["🥕", "leaf"], drinks: ["🧃", "sky"], treats: ["🍪", "sun"],
  pets: ["🐹", "sun"], sea: ["🐬", "sky"], birds: ["🦉", "grape"], bugs: ["🐝", "leaf"], garden: ["🌻", "leaf"],
  clothes: ["👕", "berry"], numbers: ["🔢", "grape"], shapes: ["🔷", "sky"],
  transport: ["🚂", "berry"], jobs: ["🧑‍🍳", "sun"], sports: ["⚽", "leaf"], music: ["🎸", "grape"],
  talk: ["💬", "berry"],
};
export function TopicCard({ topic, onClick }) {
  const [emoji, tone] = TOPIC_ART[topic.id] || ["⭐", "sun"];
  return (
    <button type="button" className={`mt-topic mt-soft-${tone}`} onClick={onClick}>
      <span className="mt-topic-icon" aria-hidden="true">{emoji}</span>
      <span className="mt-topic-label">{topic.label}</span>
    </button>
  );
}

export const AVATARS = { fox: "🦊", panda: "🐼", lion: "🦁", bunny: "🐰", owl: "🦉", frog: "🐸", bear: "🐻", cat: "🐱" };
export function Avatar({ avatar, name, selected, onClick, size = 120 }) {
  const body = (
    <>
      <span className={`mt-avatar ${selected ? "selected" : ""}`} style={{ width: size, height: size, fontSize: size * 0.53 }} aria-hidden="true">{AVATARS[avatar] || "🐱"}</span>
      {name && <span className="mt-avatar-name">{name}</span>}
    </>
  );
  return onClick ? <button type="button" className="mt-avatar-btn" onClick={onClick} aria-pressed={selected} aria-label={name || avatar}>{body}</button> : <span className="mt-avatar-btn">{body}</span>;
}

export function ChoiceCard({ choice, selected, state, onClick, disabled }) {
  return (
    <button type="button" className={`mt-choice ${selected ? "selected" : ""} ${state || ""}`} onClick={onClick} disabled={disabled} aria-pressed={selected}>
      <span className="mt-choice-emoji" aria-hidden="true">{choice.emoji}</span>
      <span className="mt-choice-label">{choice.label}</span>
    </button>
  );
}

const WORD_STATUS = { mastered: ["✓", "Mastered"], learning: ["•", "Learning"], "needs practice": ["!", "Needs practice"] };
export function WordChip({ word, status }) {
  const [icon] = WORD_STATUS[status] || WORD_STATUS.learning;
  const cls = status === "mastered" ? "mastered" : status === "needs practice" ? "needs" : "learning";
  return <span className={`mt-chip mt-chip-${cls}`} title={WORD_STATUS[status]?.[1]}><b aria-hidden="true">{icon}</b> {word}<span className="mt-sr">, {WORD_STATUS[status]?.[1]}</span></span>;
}

export function StatCard({ icon, value, label }) {
  return (
    <div className="mt-stat">
      <span aria-hidden="true">{icon}</span>
      <strong>{value}</strong>
      <small>{label}</small>
    </div>
  );
}

export function Modal({ children, label }) {
  return <div className="mt-modal-back" role="dialog" aria-modal="true" aria-label={label}><div className="mt-modal">{children}</div></div>;
}

export function Notice({ tone = "error", children }) {
  return <div className={`mt-notice mt-notice-${tone}`} role={tone === "error" ? "alert" : "status"}>{children}</div>;
}

export function Spinner({ label = "Loading…" }) {
  return <div className="mt-loading" role="status"><Momo state="thinking" size={120} /><p>{label}</p></div>;
}
