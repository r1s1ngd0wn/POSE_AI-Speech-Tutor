import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Header from './components/Header.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import TutorPage from './pages/TutorPage.jsx';
import TutorLayout, { RequireParent } from './tutor/TutorLayout.jsx';
import TutorLogin from './tutor/TutorLogin.jsx';
import { ConsentPage, PinSetupPage } from './tutor/ParentSetup.jsx';
import { HomePage, ChildFormPage, TopicsPage } from './tutor/ChildPages.jsx';
import LessonPage from './tutor/LessonPage.jsx';
import ChatPage from './tutor/ChatPage.jsx';
import SummaryPage from './tutor/SummaryPage.jsx';
import { ParentDashboardPage, ParentSettingsPage, ChangePinPage } from './tutor/ParentPages.jsx';

export default function App() {
  // Momo Talk (the children's app and the parent area) has its own look and no site header.
  const location = useLocation();
  const momoTalk = location.pathname.startsWith('/tutor');
  if (momoTalk) {
    return <Routes>
      <Route path="/tutor" element={<TutorLayout />}>
        <Route path="login" element={<TutorLogin />} />
        <Route index element={<RequireParent><HomePage /></RequireParent>} />
        <Route path="consent" element={<RequireParent><ConsentPage /></RequireParent>} />
        <Route path="pin" element={<RequireParent><PinSetupPage /></RequireParent>} />
        <Route path="pin/change" element={<RequireParent><ChangePinPage /></RequireParent>} />
        <Route path="children/new" element={<RequireParent><ChildFormPage /></RequireParent>} />
        <Route path="children/:childId/edit" element={<RequireParent><ChildFormPage /></RequireParent>} />
        <Route path="topics/:childId" element={<RequireParent><TopicsPage /></RequireParent>} />
        <Route path="talk/:childId" element={<RequireParent><ChatPage /></RequireParent>} />
        <Route path="lesson/:sessionId" element={<RequireParent><LessonPage /></RequireParent>} />
        <Route path="summary/:sessionId" element={<RequireParent><SummaryPage /></RequireParent>} />
        <Route path="parent" element={<RequireParent><ParentDashboardPage /></RequireParent>} />
        <Route path="parent/settings" element={<RequireParent><ParentSettingsPage /></RequireParent>} />
        <Route path="*" element={<Navigate to="/tutor" replace />} />
      </Route>
    </Routes>;
  }
  return <div className="app-shell">
    <a href="#main-content" className="skip-link">Skip to content</a>
    <Header />
    <main id="main-content"><Routes>
      {/* The old sign-in screen is gone. Google and email callbacks still land on /login, so pass them on. */}
      <Route path="/login" element={<Navigate to={`/tutor/login${location.search}${location.hash}`} replace />} />
      {/* The earlier plain screen stays for teachers and admins (review queue). */}
      <Route path="/classic" element={<ProtectedRoute><TutorPage /></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/tutor" replace />} />
    </Routes></main>
  </div>;
}
