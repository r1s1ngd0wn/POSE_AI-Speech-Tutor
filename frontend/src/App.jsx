import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Header from './components/Header.jsx';
import TutorLayout, { RequireParent, RequireRole } from './tutor/TutorLayout.jsx';
import TutorLogin from './tutor/TutorLogin.jsx';
import { ConsentPage, PinSetupPage } from './tutor/ParentSetup.jsx';
import { HomePage, ChildFormPage, TopicsPage } from './tutor/ChildPages.jsx';
import LessonPage from './tutor/LessonPage.jsx';
import ChatPage from './tutor/ChatPage.jsx';
import SummaryPage from './tutor/SummaryPage.jsx';
import { ParentDashboardPage, ParentSettingsPage, ChangePinPage } from './tutor/ParentPages.jsx';
import { TeacherReviewPage, AdminUsersPage, AdminAiPage } from './tutor/StaffPages.jsx';
import { RequirePin } from './tutor/useParentPin.jsx';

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
        <Route path="topics/:childId" element={<RequireParent><TopicsPage /></RequireParent>} />
        <Route path="talk/:childId" element={<RequireParent><ChatPage /></RequireParent>} />
        <Route path="lesson/:sessionId" element={<RequireParent><LessonPage /></RequireParent>} />
        <Route path="summary/:sessionId" element={<RequireParent><SummaryPage /></RequireParent>} />
        {/* Staff screens: a teacher checks the scoring, an admin also sees accounts and AI usage. */}
        <Route path="teacher" element={<RequireRole roles={["teacher", "admin"]}><TeacherReviewPage /></RequireRole>} />
        <Route path="admin" element={<RequireRole roles={["admin"]}><AdminUsersPage /></RequireRole>} />
        <Route path="admin/ai" element={<RequireRole roles={["admin"]}><AdminAiPage /></RequireRole>} />
        {/* Parent screens: signed in and the PIN given. */}
        <Route element={<RequireParent><RequirePin /></RequireParent>}>
          <Route path="pin/change" element={<ChangePinPage />} />
          <Route path="children/new" element={<ChildFormPage />} />
          <Route path="children/:childId/edit" element={<ChildFormPage />} />
          <Route path="parent" element={<ParentDashboardPage />} />
          <Route path="parent/settings" element={<ParentSettingsPage />} />
        </Route>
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
      <Route path="*" element={<Navigate to="/tutor" replace />} />
    </Routes></main>
  </div>;
}
