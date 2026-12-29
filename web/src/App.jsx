import {
  IndexView,
  AuthView,
  AuthVerifyView,
  LearnView,
  CoursesView,
  HomeView,
  CreationQueueView,
  SubjectsView,
  OrganizationHighlightsView,
  MeView,
  UsersView,
  ShareView,
  NotificationsView,
  AudioPlayerView,
  LessonAssetView,
  LibraryView,
  LibraryBookView,
  BookReadingView,
  AudiblesView,
  AudibleFormView,
} from "@views";
import { MainLayout, ProtectedRoute, AuthRoute, VicariousBanner } from "@components";
import {
  createRoutesFromElements,
  createBrowserRouter,
  RouterProvider,
  Route,
  Outlet,
  Navigate,
} from "react-router-dom";
import {
  ROUTE_AUTH_VERIFY,
  ROUTE_HOME,
  ROUTE_COURSES,
  ROUTE_AUTH,
  ROUTE_LEARN,
  ROUTE_VIRTUALS,
  ROUTE_AUDIBLES,
  ROUTE_VIRTUAL_READER,
  ROUTE_SUBJECTS,
  ROUTE_USERS_ME,
  ROUTE_USERS,
  ROUTE_CREATE,
  ROUTE_CREATE_QUEUE,
  ROUTE_ORGANIZATION,
  ROUTE_ORGANIZATION_HIGHLIGHTS,
  ROUTE_SHARE,
  ROUTE_NOTIFICATIONS,
  ROUTE_LIBRARY,
  ROUTE_LIBRARY_BOOKS,
  ROUTE_LIBRARY_LISTS,
  ROUTE_LIBRARY_SHELVES,
} from "@constants";

const RootLayout = () => (
  <>
    <VicariousBanner />
    <Outlet />
  </>
);

const router = createBrowserRouter(
  createRoutesFromElements(
    <Route element={<RootLayout />}>
      <Route element={<ProtectedRoute />}>
        <Route path={`${ROUTE_AUDIBLES}/:id/audioplayer`} element={<AudioPlayerView />} />
        <Route path={`${ROUTE_LEARN}/:topic/assets/:asset`} element={<LessonAssetView />} />
        <Route path={`${ROUTE_VIRTUAL_READER}/:topic/assets/:asset`} element={<LessonAssetView virtual />} />
        <Route path={`${ROUTE_LIBRARY}/:bookName/reading`} element={<BookReadingView />} />
        <Route element={<MainLayout />} errorElement={<></>}>
          <Route path={ROUTE_HOME} element={<HomeView />} />
          <Route path={ROUTE_COURSES} element={<CoursesView key='courses' />} />
          <Route path={ROUTE_VIRTUALS} element={<CoursesView key='virtuals' virtuals />} />
          <Route path={ROUTE_AUDIBLES} element={<AudiblesView />} />
          <Route path={`${ROUTE_AUDIBLES}/new`} element={<Navigate to={`${ROUTE_CREATE}/audibles`} replace />} />
          <Route path={`${ROUTE_AUDIBLES}/:id/edit`} element={<AudibleFormView />} />
          <Route path={ROUTE_LIBRARY} element={<Navigate to={ROUTE_LIBRARY_BOOKS} replace />} />
          <Route path={ROUTE_LIBRARY_BOOKS} element={<LibraryView />} />
          <Route path={ROUTE_LIBRARY_LISTS} element={<LibraryView />} />
          <Route path={ROUTE_LIBRARY_SHELVES} element={<LibraryView />} />
          <Route path={`${ROUTE_LIBRARY}/:bookName`} element={<LibraryBookView />} />
          <Route path={ROUTE_CREATE} element={<IndexView />} />
          <Route path={ROUTE_CREATE_QUEUE} element={<CreationQueueView />} />
          <Route path={`${ROUTE_CREATE}/:contentType`} element={<IndexView />} />
          <Route path={ROUTE_NOTIFICATIONS} element={<NotificationsView />} />
          <Route path={ROUTE_ORGANIZATION} element={<Navigate to={ROUTE_SUBJECTS} replace />} />
          <Route path={ROUTE_SUBJECTS} element={<SubjectsView />} />
          <Route path={ROUTE_ORGANIZATION_HIGHLIGHTS} element={<OrganizationHighlightsView />} />
          <Route path={ROUTE_USERS_ME} element={<MeView />} />
          <Route path={ROUTE_USERS} element={<UsersView />} />
          <Route path={`${ROUTE_LEARN}/:topic`} element={<LearnView />} />
          <Route path={`${ROUTE_VIRTUAL_READER}/:topic`} element={<LearnView />} />
        </Route>
      </Route>

      <Route element={<AuthRoute />}>
        <Route path={ROUTE_AUTH} element={<AuthView />} />
        <Route path={ROUTE_AUTH_VERIFY} element={<AuthVerifyView />} />
      </Route>

      {/* public shared-lesson page (no authentication required) */}
      <Route path={`${ROUTE_SHARE}/:token`} element={<ShareView />} />
    </Route>,
  ),
);

export default function App() {
  return <RouterProvider router={router} />;
}
