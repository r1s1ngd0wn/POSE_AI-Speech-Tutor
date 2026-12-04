import { useEffect, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { tutorApi } from "./tutorApi.js";
import Momo from "./Momo.jsx";
import { Button, Spinner } from "./ui.jsx";

export default function SummaryPage() {
  const { sessionId } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();
  const [session, setSession] = useState(state?.session || null);
  const rewards = state?.rewards || null;

  useEffect(() => {
    if (session) return;
    tutorApi.getSession(sessionId).then((r) => setSession(r.session)).catch(() => navigate("/tutor", { replace: true }));
  }, [session, sessionId, navigate]);
  if (!session) return <Spinner />;

  const sum = session.summary;
  const sticker = rewards?.newStickers?.[0];
  const costume = rewards?.newCostumes?.[0];
  return (
    <div className="mt-stage mt-stage-sky mt-confetti">
      <Momo state="happy" size={150} className="mt-pop" costume={costume?.id ?? null} />
      <h1 className="mt-display">Story complete! 🎉</h1>
      <div className="mt-rewards">
        <div className="mt-reward"><span className="mt-reward-icon sun" aria-hidden="true">⭐</span><strong>{sum.starsEarned} stars</strong><small>out of {sum.starsPossible}</small></div>
        {sticker && <div className="mt-reward new"><span className="mt-reward-icon coral" aria-hidden="true">🦁</span><strong>New sticker!</strong><small>{sticker.label}</small></div>}
        {costume && <div className="mt-reward new"><span className="mt-reward-icon berry" aria-hidden="true">👗</span><strong>New outfit!</strong><small>{costume.label}</small></div>}
        {rewards?.streak != null && <div className="mt-reward"><span className="mt-reward-icon berry" aria-hidden="true">🔥</span><strong>{rewards.streak} {rewards.streak === 1 ? "day" : "days"}</strong><small>Days in a row</small></div>}
      </div>
      {rewards?.level != null && <span className="mt-pill mt-pill-level">🏅 Level {typeof rewards.level === "object" ? rewards.level.level ?? rewards.level.id : rewards.level}</span>}
      <div className="mt-minis" aria-label="Stars for each activity">
        {sum.perActivity.map((a, i) => <span key={a.itemId} className="mt-mini"><b aria-hidden="true">{i + 1}</b><span className="mt-mini-stars" aria-label={`${a.stars} stars`}>{"★".repeat(a.stars)}{"☆".repeat(3 - a.stars)}</span></span>)}
      </div>
      <div className="mt-row">
        <Button type="ghost" size="kid-b" onClick={() => navigate(`/tutor/topics/${session.childId}`)}>Play again</Button>
        <Button icon="🗺️" onClick={() => navigate(`/tutor/topics/${session.childId}`)}>New topic</Button>
      </div>
    </div>
  );
}
