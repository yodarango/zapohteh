export * from "./layers";

export const ROUTE_HOME = "/";
export const ROUTE_CREATE = "/create";
export const ROUTE_CREATE_QUEUE = `${ROUTE_CREATE}/queue`;
export const ROUTE_NOTIFICATIONS = "/notifications";
export const ROUTE_AUTH = "/auth";
export const ROUTE_AUTH_VERIFY = "/auth/verify";
export const ROUTE_LEARN = "/learn";
export const ROUTE_VIRTUALS = "/virtuals";
export const ROUTE_AUDIBLES = "/audibles";
export const ROUTE_LIBRARY = "/my-library";
export const ROUTE_LIBRARY_BOOKS = `${ROUTE_LIBRARY}/books`;
export const ROUTE_LIBRARY_LISTS = `${ROUTE_LIBRARY}/lists`;
export const ROUTE_LIBRARY_SHELVES = `${ROUTE_LIBRARY}/shelves`;
export const bookPath = (book) => `${ROUTE_LIBRARY}/${book.id}-${encodeURIComponent(Array.from(book.title.trim().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")).slice(0, 80).join("") || "book")}`;
export const bookReadingPath = (book) => `${bookPath(book)}/reading`;
export const API_LIBRARY = (import.meta.env.VITE_API_BASE || "/api") + "/library";
export const ROUTE_VIRTUAL_READER = "/learn/virtual";
export const isVirtualSource = (source) => source === "doc" || source === "web";
export const VIRTUAL_MATERIAL_TYPES = ["book", "article", "essay", "blog"];
export const lessonPath = (title, source) =>
  `${isVirtualSource(source) ? ROUTE_VIRTUAL_READER : ROUTE_LEARN}/${encodeURIComponent(title)}`;
export const ROUTE_COURSES = "/courses";
export const ROUTE_USERS_ME = "/users/me";
export const ROUTE_USERS = "/users";

// api base
export const API_BASE = import.meta.env.VITE_API_BASE || "/api";
export const API_USERS = API_BASE + "/users";
export const API_PROFILE_SHARING = API_BASE + "/profile-sharing";
export const API_PRESENCE = API_BASE + "/presence";

// api auth routes
export const API_POST_LOGIN = API_BASE + "/login";
export const API_POST_SIGNUP = API_BASE + "/signup";
export const API_GET_VERIFY_EMAIL = API_BASE + "/verify-email";
export const API_POST_FORGOT_PASSWORD = API_BASE + "/forgot-password";
export const API_POST_CHANGE_PASSWORD = API_BASE + "/change-password";
export const API_POST_UPDATE_PROFILE = API_BASE + "/update-profile";

// api learn routes
export const API_POST_LEARN_ABOUT = API_BASE + "/learn-about";
export const API_POST_LEARN_FROM_SOURCE = API_BASE + "/learn-from-source";
export const API_COURSE_JOBS = API_BASE + "/course-jobs";
export const API_VIRTUAL_CHECKPOINT = API_BASE + "/virtual-checkpoint";
export const API_VIRTUAL_PAGES = API_BASE + "/virtual-pages";
export const API_VIRTUAL_READING_POSITION = API_BASE + "/virtual-reading-position";
export const API_NOTIFICATIONS = API_BASE + "/notifications";
export const API_GET_TOPIC = API_BASE + "/topic";
export const API_GET_COURSES = API_BASE + "/courses";
export const API_DELETE_COURSE = API_BASE + "/courses";
export const API_PUT_COURSE = API_BASE + "/courses";
export const API_GET_COURSE_IMAGES = API_BASE + "/course-images";
export const API_PUT_COURSE_COVER = API_BASE + "/course-cover";
export const API_GET_COURSE_HIGHLIGHTS = API_BASE + "/course-highlights";
export const API_PUT_COURSE_HIGHLIGHTS = API_BASE + "/course-highlights";
export const API_DELETE_COURSE_HIGHLIGHTS = API_BASE + "/course-highlights";
export const API_GET_HIGHLIGHTS = API_BASE + "/highlights";
export const API_POST_HIGHLIGHTS = API_BASE + "/highlights";
export const API_PUT_HIGHLIGHTS = API_BASE + "/highlights";
export const API_DELETE_HIGHLIGHTS = API_BASE + "/highlights";
export const API_POST_COURSE_COVER_IMAGE = API_BASE + "/course-cover-image";
export const API_POST_COURSE_COVER_UPLOAD = API_BASE + "/course-cover-upload";
export const API_POST_CHAPTER_IMAGE = API_BASE + "/chapter-image";
export const API_GET_READING_PROGRESS = API_BASE + "/reading-progress";
export const API_POST_READING_PROGRESS = API_BASE + "/reading-progress";
export const API_GET_SUBJECTS = API_BASE + "/subjects";
export const API_POST_SUBJECTS = API_BASE + "/subjects";
export const API_PUT_SUBJECTS = API_BASE + "/subjects";
export const API_DELETE_SUBJECTS = API_BASE + "/subjects";
export const API_GET_COURSE_SUBJECTS = API_BASE + "/course-subjects";
export const API_POST_COURSE_SUBJECTS = API_BASE + "/course-subjects";
export const API_GET_CHAT = API_BASE + "/chat";
export const API_POST_CHAT = API_BASE + "/chat";

export const API_GET_NOTES = API_BASE + "/notes";
export const API_POST_NOTES = API_BASE + "/notes";
export const API_PUT_NOTES = API_BASE + "/notes";
export const API_DELETE_NOTES = API_BASE + "/notes";
export const API_NOTES_CORRECT = API_BASE + "/notes/correct";
export const API_NOTE_IMAGE_TO_TEXT = API_BASE + "/notes/image-to-text";
export const API_AUDIBLES = API_BASE + "/audibles";
export const API_HOME_CONTINUE = API_BASE + "/home/continue";

// tanjreen audiobook transformation API
export const TANJREEN_API_URL = import.meta.env.TANJREEN_API_URL;
export const TANJREEN_API_KEY = import.meta.env.TANJREEN_API_KEY;

export const ROUTE_ORGANIZATION = "/organization";
export const ROUTE_SUBJECTS = `${ROUTE_ORGANIZATION}/subjects`;
export const ROUTE_ORGANIZATION_HIGHLIGHTS = `${ROUTE_ORGANIZATION}/highlights`;
export const ROUTE_SHARE = "/share";

// public shared-lesson route (no authentication required)
export const API_GET_SHARED_LESSON = API_BASE + "/share";
// share link management (authenticated)
export const API_POST_COURSE_SHARE = API_BASE + "/courses";

// lesson collaboration (authenticated)
export const API_USERS_SEARCH = API_BASE + "/users/search";
export const API_COURSE_COLLABORATORS = API_BASE + "/courses";
export const API_GET_COLLABORATIONS = API_BASE + "/collaborations";
export const API_POST_COLLABORATION = API_BASE + "/collaborations";
export const API_POST_COURSE_LEAVE = API_BASE + "/courses";
export const API_GET_SHARED_COURSES = API_BASE + "/courses/shared";

// user statuses
export const USER_STATUS_PENDING = "pending";
export const USER_STATUS_ACTIVE = "active";
export const USER_STATUS_DELETED = "deleted";
