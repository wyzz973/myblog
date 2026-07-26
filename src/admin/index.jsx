import { Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AuthProvider, useAuth } from './AuthContext.jsx';
import Login from './Login.jsx';
import Layout from './Layout.jsx';
import Dashboard from './Dashboard.jsx';
import PostEditor from './PostEditor.jsx';
import Analytics from './Analytics.jsx';
import AnalyticsPostDetail from './analytics/AnalyticsPostDetail.jsx';
import Posts from './Posts.jsx';
import Media from './Media.jsx';
import Comments from './Comments.jsx';
import Tags from './Tags.jsx';
import Site from './Site.jsx';
import Profile from './Profile.jsx';
import Contacts from './Contacts.jsx';
import Projects from './Projects.jsx';
import Now from './Now.jsx';
import Pet from './Pet.jsx';
import PetConversationDetail from './pet/PetConversationDetail.jsx';
import Settings from './Settings.jsx';
import ActivityLog from './ActivityLog.jsx';
import SiteIdentity from './SiteIdentity.jsx';
import Inbox from './Inbox.jsx';
import EmailConfirm from './account/EmailConfirm.jsx';

// /admin/posts/new 与 /admin/posts/:postId/edit 的路由壳。关闭/保存后
// 优先浏览器返回(保留列表的筛选参数),深链进来没有历史就落回列表页。
function PostEditorRoute() {
  const { postId } = useParams();
  const navigate = useNavigate();
  const close = () => {
    if (window.history.state && window.history.state.idx > 0) navigate(-1);
    else navigate('/admin/posts', { replace: true });
  };
  return (
    <PostEditor
      id={postId ?? null}
      onClose={close}
      onSaved={close}
    />
  );
}

function RequireAuth({ children }) {
  const { isAuthed } = useAuth();
  const location = useLocation();
  if (!isAuthed) {
    return (
      <Navigate
        to="/admin"
        replace
        state={{ from: location.pathname + location.search }}
      />
    );
  }
  return children;
}

function PublicOnly({ children }) {
  const { isAuthed } = useAuth();
  if (isAuthed) return <Navigate to="/admin/dashboard" replace />;
  return children;
}

export default function AdminApp() {
  return (
    <AuthProvider>
      <Routes>
        {/* Public route: no session required (the token in the URL IS the auth). */}
        <Route path="account/email-confirm" element={<EmailConfirm />} />
        <Route
          index
          element={
            <PublicOnly>
              <Login />
            </PublicOnly>
          }
        />
        <Route
          element={
            <RequireAuth>
              <Layout />
            </RequireAuth>
          }
        >
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="analytics/posts/:postId" element={<AnalyticsPostDetail />} />
          <Route path="posts" element={<Posts />} />
          {/* 编辑器是真实路由:浏览器返回/刷新/深链都成立。
              旧的 state.editPost 副门在 Posts.jsx 里重定向到这里。 */}
          <Route path="posts/new" element={<PostEditorRoute />} />
          <Route path="posts/:postId/edit" element={<PostEditorRoute />} />
          <Route path="media" element={<Media />} />
          <Route path="comments" element={<Comments />} />
          <Route path="tags" element={<Tags />} />
          {/* Theme/colors live at /admin/theme; legacy /admin/site
              redirects so any bookmarks or analytics URLs still work. */}
          <Route path="theme" element={<Site />} />
          <Route path="site" element={<Navigate to="/admin/theme" replace />} />
          <Route path="profile" element={<Profile />} />
          <Route path="contacts" element={<Contacts />} />
          <Route path="projects" element={<Projects />} />
          <Route path="now" element={<Now />} />
          <Route path="pet" element={<Pet />} />
          <Route path="pet/conversations/:visitorHash" element={<PetConversationDetail />} />
          <Route path="settings" element={<Settings />} />
          <Route path="activity-log" element={<ActivityLog />} />
          <Route path="site-identity" element={<SiteIdentity />} />
          <Route path="inbox" element={<Inbox />} />
        </Route>
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Routes>
    </AuthProvider>
  );
}
