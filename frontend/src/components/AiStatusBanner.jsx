import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
export default function AiStatusBanner() {
  const [health, setHealth] = useState(null);
  useEffect(() => {
    let active = true;
    const check = () => api.aiHealth().then(h => { if (active) setHealth(h); }).catch(() => { if (active) setHealth({ available: false, reason: 'connection' }); });
    check(); const timer = setInterval(check, 30000);
    window.addEventListener('interviewai:ai-health', check);
    return () => { active = false; clearInterval(timer); window.removeEventListener('interviewai:ai-health', check); };
  }, []);
  if (health?.available !== false) return null;
  const message = health.reason === 'not_configured'
    ? 'The AI model is off. Children can still learn with the approved sample lessons.'
    : health.reason === 'connection'
      ? 'Cannot reach the backend. Check that the server is running and try again.'
      : 'The AI service is unavailable. Lessons will use approved sample content.';
  return <div className="ai-banner" role="status">{message}</div>;
}
