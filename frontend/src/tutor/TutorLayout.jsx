import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { PinProvider } from "./useParentPin.jsx";
import { Spinner } from "./ui.jsx";

// Shell for every Momo Talk screen: own fonts and colours, no InterviewAI header.
export default function TutorLayout() {
  useEffect(() => {
    document.title = "Momo Talk";
    document.body.classList.add("mt-body");
    return () => document.body.classList.remove("mt-body");
  }, []);
  return (
    <PinProvider>
      <div className="mt-root">
        <a href="#mt-main" className="mt-skip">Skip to content</a>
        <main id="mt-main"><Outlet /></main>
      </div>
    </PinProvider>
  );
}

// Parent must be signed in. Children never see a password: a parent signs in once, then the child picks an avatar.
export function RequireParent({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/tutor/login" replace state={{ from: location.pathname }} />;
  return children;
}

// Staff screens. The backend checks the role again on every call; this only decides what to show.
export function RequireRole({ roles, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/tutor/login" replace state={{ from: location.pathname }} />;
  if (!roles.includes(user.role)) return <Navigate to="/tutor" replace />;
  return children;
}
