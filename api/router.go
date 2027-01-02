package api

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf8"

	"zapohteh/constants"
	"zapohteh/internal/garden"
	"zapohteh/internal/imagecompression"
	"zapohteh/internal/lib"
	"zapohteh/internal/logger"
	"zapohteh/internal/models"
	"zapohteh/internal/utils"
)

func Router() http.Handler {

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/garden/tags", gardenAuthenticate(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Type", "application/json")
		labels, err := garden.KeyLabels(r.Context(), RouterConfig.DB.Conn)
		if err != nil {
			gardenError(w, 500, "Catalog unavailable")
			return
		}
		gardenSuccess(w, map[string]any{"tags": garden.Tags(), "keys": labels})
	}))
	mux.HandleFunc("POST /api/garden/search", gardenAuthenticate(GardenSearch))
	mux.HandleFunc("POST /api/garden/resolve", gardenAuthenticate(GardenResolve))
	mux.HandleFunc("POST /api/garden/identities/lookup", gardenAuthenticate(GardenIdentityLookup))
	mux.HandleFunc("POST /api/garden/backlinks", gardenAuthenticate(GardenBacklinks))
	mux.HandleFunc("POST /api/garden/passages/ensure", gardenAuthenticate(GardenEnsurePassage))
	mux.HandleFunc("GET /api/authors", models.Authenticate(SearchAuthors))
	mux.HandleFunc("GET /api/users", models.Authenticate(ListUsers))
	mux.HandleFunc("POST /api/users/{id}/visit", models.Authenticate(StartVicariousSession))
	mux.HandleFunc("GET /api/profile-sharing", models.Authenticate(ProfileSharingHandler))
	mux.HandleFunc("PUT /api/profile-sharing", models.Authenticate(ProfileSharingHandler))
	mux.HandleFunc("GET /api/content-filters/{kind}", models.Authenticate(ContentFiltersHandler))
	mux.HandleFunc("PUT /api/content-filters/{kind}", models.Authenticate(ContentFiltersHandler))
	mux.HandleFunc("POST /api/presence", models.Authenticate(UpdatePresence))
	mux.HandleFunc("GET /api/audibles", models.Authenticate(AudiblesHandler))
	mux.HandleFunc("POST /api/audibles", models.Authenticate(AudiblesHandler))
	mux.HandleFunc("POST /api/audibles/tanjreen", models.Authenticate(TanjreenImportHandler))
	mux.HandleFunc("POST /api/audibles/from-link", models.Authenticate(AudibleLinkStartHandler))
	mux.HandleFunc("POST /api/audible-link-jobs/{id}/dismiss", models.Authenticate(AudibleLinkDismissHandler))
	mux.HandleFunc("PUT /api/audibles/{id}", models.Authenticate(AudibleHandler))
	mux.HandleFunc("DELETE /api/audibles/{id}", models.Authenticate(AudibleHandler))
	mux.HandleFunc("GET /api/audibles/{id}/audio", models.Authenticate(AudibleAudioHandler))
	mux.HandleFunc("GET /api/audibles/{id}/text", models.Authenticate(AudibleTextHandler))
	mux.HandleFunc("GET /api/audibles/{id}/duration", models.Authenticate(AudibleDurationHandler))
	mux.HandleFunc("GET /api/content-link-groups", models.Authenticate(ContentLinkGroupsHandler))
	mux.HandleFunc("GET /api/content-links/{kind}/{id}", models.Authenticate(ContentLinksHandler))
	mux.HandleFunc("PUT /api/content-links/{kind}/{id}", models.Authenticate(ContentLinksHandler))
	mux.HandleFunc("GET /api/global-search", models.Authenticate(GlobalSearchHandler))
	mux.HandleFunc("GET /api/reviews/{kind}/{id}", models.Authenticate(ContentReviewHandler))
	mux.HandleFunc("PUT /api/reviews/{kind}/{id}", models.Authenticate(ContentReviewHandler))
	mux.HandleFunc("DELETE /api/reviews/{kind}/{id}", models.Authenticate(ContentReviewHandler))
	mux.HandleFunc("GET /api/completion/{kind}/{id}", models.Authenticate(AssetCompletionHandler))
	mux.HandleFunc("PUT /api/completion/{kind}/{id}", models.Authenticate(AssetCompletionHandler))
	mux.HandleFunc("PATCH /api/completion/{kind}/{id}", models.Authenticate(AssetCompletionHandler))
	mux.HandleFunc("DELETE /api/completion/{kind}/{id}", models.Authenticate(AssetCompletionHandler))
	mux.HandleFunc("GET /api/library", models.Authenticate(LibraryHandler))
	mux.HandleFunc("GET /api/library/books", models.Authenticate(LibraryBooksHandler))
	mux.HandleFunc("GET /api/library/books/{id}", models.Authenticate(LibraryBookGetHandler))
	mux.HandleFunc("POST /api/library/books", models.Authenticate(LibraryBookHandler))
	mux.HandleFunc("POST /api/library/books/{id}/auto-subjects", models.Authenticate(AutoBookSubjectsHandler))
	mux.HandleFunc("POST /api/library/books/{id}/web-cover", models.Authenticate(LibraryBookWebCoverHandler))
	mux.HandleFunc("POST /api/library/books/{id}/reconstructed-cover", models.Authenticate(LibraryBookReconstructedCoverHandler))
	mux.HandleFunc("PUT /api/library/books/{id}", models.Authenticate(LibraryBookHandler))
	mux.HandleFunc("PUT /api/library/books/{id}/progress", models.Authenticate(BookProgressHandler))
	mux.HandleFunc("GET /api/library/books/{id}/reading-time", models.Authenticate(BookReadingTimeHandler))
	mux.HandleFunc("PUT /api/library/books/{id}/reading-time", models.Authenticate(BookReadingTimeHandler))
	mux.HandleFunc("DELETE /api/library/books/{id}", models.Authenticate(LibraryBookHandler))
	mux.HandleFunc("POST /api/library/books/{id}/review", models.Authenticate(LibraryBookReviewHandler))
	mux.HandleFunc("PUT /api/library/books/{id}/chapters", models.Authenticate(LibraryBookChaptersHandler))
	mux.HandleFunc("GET /api/library/books/{id}/excerpts", models.Authenticate(LibraryExcerptsHandler))
	mux.HandleFunc("GET /api/library/books/{id}/notes", models.Authenticate(LibraryBookNotesHandler))
	mux.HandleFunc("POST /api/library/books/{id}/notes", models.Authenticate(LibraryBookNotesHandler))
	mux.HandleFunc("PUT /api/library/books/{id}/notes/{noteId}", models.Authenticate(LibraryBookNotesHandler))
	mux.HandleFunc("DELETE /api/library/books/{id}/notes/{noteId}", models.Authenticate(LibraryBookNotesHandler))
	mux.HandleFunc("POST /api/library/books/{id}/excerpts", models.Authenticate(LibraryExcerptsHandler))
	mux.HandleFunc("PUT /api/library/books/{id}/excerpts/{excerptId}", models.Authenticate(LibraryExcerptsHandler))
	mux.HandleFunc("PUT /api/library/books/{id}/excerpts/{excerptId}/comment", models.Authenticate(LibraryExcerptCommentHandler))
	mux.HandleFunc("DELETE /api/library/books/{id}/excerpts/{excerptId}", models.Authenticate(LibraryExcerptsHandler))
	mux.HandleFunc("POST /api/library/books/{id}/excerpts/image-to-text", models.Authenticate(LibraryExcerptImageToTextHandler))
	mux.HandleFunc("POST /api/library/groups/{kind}", models.Authenticate(LibraryGroupHandler))
	mux.HandleFunc("PUT /api/library/groups/{kind}/{id}", models.Authenticate(LibraryGroupHandler))
	mux.HandleFunc("DELETE /api/library/groups/{kind}/{id}", models.Authenticate(LibraryGroupHandler))
	mux.HandleFunc("POST /api/library/images", models.Authenticate(LibraryImageHandler))
	mux.HandleFunc("GET /api/library/images/{id}", models.Authenticate(LibraryImageHandler))
	mux.HandleFunc("POST /api/library/ai/{action}", models.Authenticate(LibraryAIHandler))
	mux.HandleFunc("GET /api/home/continue", models.Authenticate(HomeContinueHandler))

	mux.HandleFunc(constants.ROUTE_GET_AUTH_SAMPLE, models.Authenticate(SampleAuth))
	mux.HandleFunc(constants.ROUTE_GET_PUBLIC_SAMPLE, SamplePub)
	mux.HandleFunc(constants.ROUTE_POST_LEARN_ABOUT, models.Authenticate(LearnAbout))
	mux.HandleFunc(constants.ROUTE_POST_LEARN_FROM_SOURCE, models.Authenticate(LearnFromSource))
	mux.HandleFunc("/api/course-jobs", models.Authenticate(CourseJobsHandler))
	mux.HandleFunc("GET /api/course-jobs/{id}", models.Authenticate(CourseJobHandler))
	mux.HandleFunc("POST /api/creation-jobs/books", models.Authenticate(BookCreationJobsHandler))
	mux.HandleFunc("GET /api/creation-jobs/{id}/cover", models.Authenticate(CreationJobCoverHandler))
	mux.HandleFunc("POST /api/creation-jobs/{id}/{action}", models.Authenticate(CreationJobActionHandler))
	mux.HandleFunc("POST /api/creation-review/{id}", models.Authenticate(CourseCreationReviewHandler))
	mux.HandleFunc("GET /api/notifications", models.Authenticate(ListNotifications))
	mux.HandleFunc("GET /api/notifications/unread-count", models.Authenticate(NotificationUnreadCount))
	mux.HandleFunc("POST /api/notifications/actions", models.Authenticate(NotificationActions))
	mux.HandleFunc("POST /api/notifications/{id}/respond", models.Authenticate(RespondToNotificationInvitation))
	mux.HandleFunc(constants.ROUTE_GET_TOPIC, models.Authenticate(GetTopic))
	mux.HandleFunc("GET /api/lesson-files", models.Authenticate(LessonFilesHandler))
	mux.HandleFunc("POST /api/lesson-files", models.Authenticate(LessonFilesHandler))
	mux.HandleFunc("GET /api/lesson-files/{id}", models.Authenticate(LessonFileHandler))
	mux.HandleFunc("DELETE /api/lesson-files/{id}", models.Authenticate(LessonFileHandler))
	mux.HandleFunc("GET /api/lesson-generated-files", models.Authenticate(LessonGeneratedFilesHandler))
	mux.HandleFunc("GET /api/lesson-generated-files/{id}", models.Authenticate(LessonGeneratedFilesHandler))
	mux.HandleFunc("GET /api/virtual-checkpoint", models.Authenticate(VirtualCheckpointHandler))
	mux.HandleFunc("PUT /api/virtual-checkpoint", models.Authenticate(VirtualCheckpointHandler))
	mux.HandleFunc("GET /api/virtual-pages", models.Authenticate(VirtualPagesHandler))
	mux.HandleFunc("PUT /api/virtual-reading-position", models.Authenticate(VirtualReadingPositionHandler))
	mux.HandleFunc("GET /api/virtual-cleanup", models.Authenticate(VirtualCleanupHandler))
	mux.HandleFunc("POST /api/virtual-cleanup", models.Authenticate(VirtualCleanupHandler))
	mux.HandleFunc("POST /api/virtual-cleanup/callback", VirtualCleanupCallback)
	mux.HandleFunc("GET /api/virtual-narration", models.Authenticate(VirtualNarrationHandler))
	mux.HandleFunc("POST /api/virtual-narration", models.Authenticate(VirtualNarrationHandler))
	mux.HandleFunc("POST /api/virtual-narration-jobs/{id}/dismiss", models.Authenticate(DismissVirtualNarrationHandler))
	mux.HandleFunc("GET /api/audio-player", models.Authenticate(AudioPlayerHandler))
	mux.HandleFunc("POST /api/audio-bookmarks", models.Authenticate(AudioBookmarksHandler))
	mux.HandleFunc("DELETE /api/audio-bookmarks/{id}", models.Authenticate(AudioBookmarksHandler))
	mux.HandleFunc("PUT /api/audio-progress", models.Authenticate(AudioProgressHandler))
	mux.HandleFunc("GET /api/narration-settings", models.Authenticate(NarrationSettingsHandler))
	mux.HandleFunc("GET /api/narration-voices/{voice}/sample", models.Authenticate(NarrationVoiceSampleHandler))
	mux.HandleFunc(constants.ROUTE_GET_COURSES, models.Authenticate(GetCourses))
	mux.HandleFunc(constants.ROUTE_DELETE_COURSE, models.Authenticate(DeleteCourse))
	mux.HandleFunc(constants.ROUTE_PUT_COURSE, models.Authenticate(PutCourse))
	mux.HandleFunc(constants.ROUTE_POST_COURSE_SHARE, models.Authenticate(ShareCourse))
	mux.HandleFunc(constants.ROUTE_DELETE_COURSE_SHARE, models.Authenticate(UnshareCourse))
	// public shared-lesson route (no authentication required)
	mux.HandleFunc(constants.ROUTE_GET_SHARED_LESSON, GetSharedLesson)
	mux.HandleFunc("POST /api/share/{token}/collaboration-request", models.Authenticate(RequestCollaboration))

	// lesson collaboration
	mux.HandleFunc(constants.ROUTE_GET_USERS_SEARCH, models.Authenticate(SearchUsers))
	mux.HandleFunc(constants.ROUTE_COURSE_COLLABORATORS, models.Authenticate(InviteCollaborator))
	mux.HandleFunc(constants.ROUTE_GET_COURSE_COLLABORATORS, models.Authenticate(ListCollaborators))
	mux.HandleFunc(constants.ROUTE_DELETE_COURSE_COLLABORATOR, models.Authenticate(RemoveCollaborator))
	mux.HandleFunc(constants.ROUTE_GET_COLLABORATIONS, models.Authenticate(ListPendingInvites))
	mux.HandleFunc(constants.ROUTE_POST_COLLABORATION, models.Authenticate(RespondToInvite))
	mux.HandleFunc(constants.ROUTE_POST_COURSE_LEAVE, models.Authenticate(LeaveCourse))
	mux.HandleFunc(constants.ROUTE_GET_SHARED_COURSES, models.Authenticate(ListSharedCourses))
	mux.HandleFunc(constants.ROUTE_GET_COURSE_IMAGES, models.Authenticate(GetCourseImages))
	mux.HandleFunc(constants.ROUTE_PUT_COURSE_COVER, models.Authenticate(PutCourseCover))
	mux.HandleFunc(constants.ROUTE_GET_COURSE_HIGHLIGHTS, models.Authenticate(GetCourseHighlights))
	mux.HandleFunc(constants.ROUTE_GET_ALL_COURSE_HIGHLIGHTS, models.Authenticate(GetAllCourseHighlights))
	mux.HandleFunc(constants.ROUTE_PUT_COURSE_HIGHLIGHTS, models.Authenticate(PutCourseHighlights))
	mux.HandleFunc(constants.ROUTE_DELETE_COURSE_HIGHLIGHTS, models.Authenticate(DeleteCourseHighlight))
	mux.HandleFunc(constants.ROUTE_HIGHLIGHTS, models.Authenticate(HighlightsHandler))
	mux.HandleFunc(constants.ROUTE_PUT_HIGHLIGHTS, models.Authenticate(PutHighlight))
	mux.HandleFunc(constants.ROUTE_DELETE_HIGHLIGHTS, models.Authenticate(DeleteHighlight))
	mux.HandleFunc(constants.ROUTE_POST_COURSE_COVER_IMAGE, models.Authenticate(CreateCourseCoverImage))
	mux.HandleFunc(constants.ROUTE_POST_COURSE_COVER_UPLOAD, models.Authenticate(UploadCourseCover))
	mux.HandleFunc(constants.ROUTE_POST_CHAPTER_IMAGE, models.Authenticate(ChapterImage))
	mux.HandleFunc(constants.ROUTE_GET_READING_PROGRESS, models.Authenticate(ReadingProgressHandler))
	mux.HandleFunc(constants.ROUTE_GET_SUBJECTS, models.Authenticate(SubjectsHandler))
	mux.HandleFunc(constants.ROUTE_PUT_SUBJECTS_ID, models.Authenticate(PutSubject))
	mux.HandleFunc(constants.ROUTE_DELETE_SUBJECTS_ID, models.Authenticate(DeleteSubject))
	mux.HandleFunc(constants.ROUTE_GET_COURSE_SUBJECTS, models.Authenticate(CourseSubjectsHandler))

	// tanjreen audiobook transformation API (API key auth, separate from JWT UI auth)
	mux.HandleFunc(constants.ROUTE_POST_TRANSFORM, models.AuthenticateAPIKey(Transform))
	mux.HandleFunc(constants.ROUTE_GET_DOWNLOAD, models.AuthenticateAPIKey(DownloadAudiobook))

	// Never expose the content directory as a general-purpose file server.
	mux.HandleFunc(constants.ROUTE_DATA_FILES, serveLessonAsset)

	// auth routes (no authentication required)
	mux.HandleFunc(constants.ROUTE_POST_CHANGE_PASSWORD, models.Authenticate(ChangePassword))
	mux.HandleFunc(constants.ROUTE_POST_UPDATE_PROFILE, models.Authenticate(UpdateProfile))
	mux.HandleFunc(constants.ROUTE_POST_FORGOT_PASSWORD, ForgotPassword)
	mux.HandleFunc(constants.ROUTE_POST_VERIFY_EMAIL, VerifyEmail)
	mux.HandleFunc(constants.ROUTE_POST_SIGNUP, Signup)
	mux.HandleFunc(constants.ROUTE_POST_LOGIN, Login)

	// lesson chat routes (GET and POST share the same path)
	mux.HandleFunc(constants.ROUTE_GET_CHAT, models.Authenticate(ChatHandler))
	mux.HandleFunc("POST /api/chat/tokens", models.Authenticate(ChatTokenCount))
	mux.HandleFunc("GET /api/chat/conversations", models.Authenticate(ListChatConversations))
	mux.HandleFunc("GET /api/chat/models", models.Authenticate(ListChatModels))

	// notes
	mux.HandleFunc(constants.ROUTE_GET_NOTES, models.Authenticate(NotesHandler))
	mux.HandleFunc(constants.ROUTE_PUT_NOTES, models.Authenticate(UpdateNoteHandler))
	mux.HandleFunc(constants.ROUTE_DELETE_NOTES, models.Authenticate(DeleteNoteHandler))
	mux.HandleFunc("POST /api/notes/correct", models.Authenticate(CorrectNoteHandler))
	mux.HandleFunc("POST /api/notes/image-to-text", models.Authenticate(NoteImageToTextHandler))

	// audible notes
	mux.HandleFunc("GET /api/audibles/{id}/notes", models.Authenticate(AudibleNotesHandler))
	mux.HandleFunc("POST /api/audibles/{id}/notes", models.Authenticate(AudibleNotesHandler))
	mux.HandleFunc("PUT /api/audibles/{id}/notes/{noteId}", models.Authenticate(AudibleNotesHandler))
	mux.HandleFunc("DELETE /api/audibles/{id}/notes/{noteId}", models.Authenticate(AudibleNotesHandler))

	// Serve static files from the frontend build
	staticPath := os.Getenv("STATIC_PATH")
	if staticPath == "" {
		staticPath = "frontend/dist"
	}
	spa := spaHandler{staticPath: staticPath, indexPath: "index.html"}
	mux.Handle("/", spa)

	return utils.EnableCORS(logger.Middleware(mux))
}

// spaHandler implements the http.Handler interface for serving a SPA
type spaHandler struct {
	staticPath string
	indexPath  string
}

func (h spaHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	path := h.staticPath + r.URL.Path

	// Check if file exists
	if _, err := os.Stat(path); os.IsNotExist(err) {
		// File does not exist, serve index.html
		http.ServeFile(w, r, h.staticPath+"/"+h.indexPath)
		return
	}

	// Serve the file
	http.FileServer(http.Dir(h.staticPath)).ServeHTTP(w, r)
}

/************************************************************************
* Simple Auth func
*********************************************************************/
func SampleAuth(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	// Get authenticated user
	_, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]interface{}{
		"message": "hello",
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Simple Pub func
*********************************************************************/
func SamplePub(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	httpResponse.Data = "Hello"
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Handles a research request from the homepage form. It breaks the topic
* down into chapters and elaborates each one using the AI model, streaming
* the progress back to the client using Server-Sent Events.
*********************************************************************/
func LearnAbout(w http.ResponseWriter, r *http.Request) {
	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		http.Error(w, "Authentication required", http.StatusUnauthorized)
		return
	}

	var research models.Research

	err := json.NewDecoder(r.Body).Decode(&research)
	if err != nil {
		http.Error(w, fmt.Sprintf("%v", err), http.StatusBadRequest)
		return
	}

	if strings.TrimSpace(research.Topic) == "" {
		http.Error(w, "topic is required", http.StatusBadRequest)
		return
	}

	research.UserID = authUser.Id

	courseTitle := research.Title
	if strings.TrimSpace(courseTitle) == "" {
		courseTitle = research.Topic
	}
	courseTitle = utils.SanitizeFilename(courseTitle)
	if err := models.ReserveAICourseTitle(authUser.Id, courseTitle); err != nil {
		http.Error(w, err.Error(), http.StatusConflict)
		return
	}
	if err := models.SaveCourseLanguage(authUser.Id, courseTitle, research.Language); err != nil {
		http.Error(w, fmt.Sprintf("%v", err), http.StatusInternalServerError)
		return
	}

	// configure the response as a Server-Sent Events stream
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")

	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}

	// sendEvent writes a single named SSE event with a JSON payload
	sendEvent := func(event string, data interface{}) {
		payload, _ := json.Marshal(data)
		fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, payload)
		flusher.Flush()
	}

	research.OnChapters = func(chapters []string) {
		sendEvent("chapters", chapters)
	}
	research.OnChapterDone = func(chapter string) {
		sendEvent("chapterDone", chapter)
	}
	research.OnCoverImage = func(phase string, data string) {
		sendEvent("coverImage", map[string]string{"phase": phase, "data": data})
	}

	err = research.Run()
	if err != nil {
		sendEvent("error", fmt.Sprintf("%v", err))
		return
	}

	// the folder is named after the title, so report it for navigation
	name := research.Title
	if strings.TrimSpace(name) == "" {
		name = research.Topic
	}

	// attach the selected subjects to the newly created course when provided
	if len(research.SubjectIDs) > 0 {
		if err := models.SetCourseSubjects(authUser.Id, name, research.SubjectIDs); err != nil {
			sendEvent("error", fmt.Sprintf("%v", err))
			return
		}
	}

	sendEvent("done", map[string]string{"topic": name})
}

/************************************************************************
* Lists database-backed and legacy researched topics so the
* frontend can render a courses landing page. Supports accumulative
* filtering by search, subject IDs, completion status, year and month.
*********************************************************************/
func GetCourses(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	courses, err := models.ListCourses(authUser.Id)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	q := r.URL.Query()
	courses = filterLibrary(courses, q.Get("library"))

	search := strings.ToLower(strings.TrimSpace(q.Get("search")))
	if search != "" {
		filtered := make([]models.Course, 0, len(courses))
		for _, c := range courses {
			if strings.Contains(strings.ToLower(c.Name), search) || (models.IsVirtualSource(c.Source) && strings.Contains(strings.ToLower(c.Author), search)) {
				filtered = append(filtered, c)
			}
		}
		courses = filtered
	}

	if rawSubjects := q.Get("subjects"); rawSubjects != "" {
		wanted := parseIntList(rawSubjects)
		if len(wanted) > 0 {
			filtered := make([]models.Course, 0, len(courses))
			for _, c := range courses {
				for _, s := range c.Subjects {
					if containsInt(wanted, s.ID) {
						filtered = append(filtered, c)
						break
					}
				}
			}
			courses = filtered
		}
	}

	if status := strings.ToLower(q.Get("status")); status != "" {
		filtered := make([]models.Course, 0, len(courses))
		for _, c := range courses {
			complete := c.IsRead
			if status == "complete" && complete {
				filtered = append(filtered, c)
			} else if status == "incomplete" && !complete {
				filtered = append(filtered, c)
			}
		}
		courses = filtered
	}

	if rawYears := q.Get("year"); rawYears != "" {
		years := parseIntList(rawYears)
		if len(years) > 0 {
			filtered := make([]models.Course, 0, len(courses))
			for _, c := range courses {
				if containsInt(years, c.CreatedAt.Year()) {
					filtered = append(filtered, c)
				}
			}
			courses = filtered
		}
	}

	if rawMonths := q.Get("month"); rawMonths != "" {
		months := parseIntList(rawMonths)
		if len(months) > 0 {
			filtered := make([]models.Course, 0, len(courses))
			for _, c := range courses {
				if containsInt(months, int(c.CreatedAt.Month())) {
					filtered = append(filtered, c)
				}
			}
			courses = filtered
		}
	}

	httpResponse.Data = courses
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Deletes a user's course and its content folder after confirming the
* authenticated user owns it.
*********************************************************************/
func DeleteCourse(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	rawID := r.PathValue("id")
	courseID, err := url.PathUnescape(rawID)
	if err != nil {
		httpResponse.Error = "Invalid course id"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if err := models.DeleteCourse(authUser.Id, courseID); err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Data = nil
	httpResponse.Send(w)
}

/************************************************************************
* Updates a course's title, language, and subjects. If the title changes
* the course folder is renamed and image references are updated to match.
*********************************************************************/
func PutCourse(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	rawID := r.PathValue("id")
	oldCourseID, err := url.PathUnescape(rawID)
	if err != nil {
		httpResponse.Error = "Invalid course id"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var requestBody struct {
		Title        string  `json:"title"`
		Language     string  `json:"language"`
		MaterialType *string `json:"materialType"`
		Author       *string `json:"author"`
		SubjectIDs   []int   `json:"subjectIds"`
	}
	if err := json.NewDecoder(r.Body).Decode(&requestBody); err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if strings.TrimSpace(requestBody.Title) == "" {
		httpResponse.Error = "title is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	newCourseID, err := models.UpdateCourse(
		authUser.Id,
		oldCourseID,
		requestBody.Title,
		requestBody.Language,
		requestBody.MaterialType,
		requestBody.Author,
		requestBody.SubjectIDs,
	)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]interface{}{
		"id":           newCourseID,
		"title":        requestBody.Title,
		"language":     requestBody.Language,
		"materialType": requestBody.MaterialType,
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Returns the web-absolute paths of all images stored in a course's images folder
* so the user can pick an existing image as the cover thumbnail.
*********************************************************************/
func GetCourseImages(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	topic := r.URL.Query().Get("topic")
	if strings.TrimSpace(topic) == "" {
		httpResponse.Error = "topic is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	images, err := models.ListCourseImages(authUser.Id, topic)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]interface{}{
		"topic":  topic,
		"images": images,
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Sets the cover image path for a course without generating a new image.
*********************************************************************/
func PutCourseCover(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var requestBody struct {
		Topic          string `json:"topic"`
		CoverImagePath string `json:"coverImagePath"`
	}
	if err := json.NewDecoder(r.Body).Decode(&requestBody); err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if strings.TrimSpace(requestBody.Topic) == "" {
		httpResponse.Error = "topic is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}
	if strings.TrimSpace(requestBody.CoverImagePath) == "" {
		httpResponse.Error = "coverImagePath is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if err := models.SetCoverImagePath(authUser.Id, requestBody.Topic, requestBody.CoverImagePath); err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]interface{}{
		"topic":          requestBody.Topic,
		"coverImagePath": requestBody.CoverImagePath,
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Returns the saved text highlights for a course.
*********************************************************************/
func GetCourseHighlights(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	topic := r.URL.Query().Get("topic")
	if strings.TrimSpace(topic) == "" {
		httpResponse.Error = "topic is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	highlights, err := models.ReadHighlights(authUser.Id, topic, !models.IsVicarious(r.Context()))
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]interface{}{
		"topic":      topic,
		"highlights": highlights,
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Returns paginated course highlights across all of a user's courses,
* enriched with the course title, cover image path and highlight color.
*********************************************************************/
func GetAllCourseHighlights(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	q := r.URL.Query()
	limit := 20
	if raw := q.Get("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			limit = n
		}
	}
	offset := 0
	if raw := q.Get("offset"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			offset = n
		}
	}

	filters := models.CourseHighlightFilters{
		Search:   q.Get("search"),
		Subjects: parseIntList(q.Get("subjects")),
		Status:   q.Get("status"),
		Years:    parseIntList(q.Get("year")),
		Months:   parseIntList(q.Get("month")),
	}
	highlights, total, years, subjects, err := models.ListFilteredCourseHighlights(authUser.Id, limit, offset, filters, !models.IsVicarious(r.Context()))
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]interface{}{
		"highlights": highlights,
		"total":      total,
		"limit":      limit,
		"offset":     offset,
		"years":      years,
		"subjects":   subjects,
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Deletes a single course highlight for the authenticated user.
*********************************************************************/
func DeleteCourseHighlight(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	idStr := r.PathValue("id")
	id, err := strconv.Atoi(idStr)
	if err != nil || id <= 0 {
		httpResponse.Error = "invalid highlight id"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if err := models.DeleteCourseHighlight(authUser.Id, id); err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]string{"message": "Highlight deleted"}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Saves the text highlights for a course.
*********************************************************************/
func PutCourseHighlights(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var requestBody struct {
		Topic      string             `json:"topic"`
		Highlights []models.Highlight `json:"highlights"`
	}
	if err := json.NewDecoder(r.Body).Decode(&requestBody); err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if strings.TrimSpace(requestBody.Topic) == "" {
		httpResponse.Error = "topic is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	// Auto-correct the note attached to any new or edited highlight before saving.
	if _, courseId, _, err := models.ResolveCourseAccess(authUser.Id, requestBody.Topic); err == nil {
		existingNotes := map[int]string{}
		if rows, qerr := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT id, COALESCE(note, '') FROM course_highlights WHERE user_id=? AND course_id=?`, authUser.Id, courseId); qerr == nil {
			for rows.Next() {
				var highlightID int
				var existing string
				if rows.Scan(&highlightID, &existing) == nil {
					existingNotes[highlightID] = existing
				}
			}
			rows.Close()
		}
		for i := range requestBody.Highlights {
			highlight := &requestBody.Highlights[i]
			if strings.TrimSpace(highlight.Note) == "" {
				continue
			}
			if highlight.ID > 0 {
				if existing, ok := existingNotes[highlight.ID]; ok && existing == highlight.Note {
					continue
				}
			}
			highlight.Note = autoCorrectNote(r.Context(), highlightNoteContext(r.Context(), courseId, highlight.Text), false, highlight.ID, highlight.Note)
		}
	}

	if err := models.WriteHighlights(authUser.Id, requestBody.Topic, requestBody.Highlights); err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]interface{}{
		"topic":      requestBody.Topic,
		"highlights": requestBody.Highlights,
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Dispatches GET and POST requests for the user-defined highlights endpoint.
*********************************************************************/
func HighlightsHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		GetHighlights(w, r)
		return
	}
	if r.Method == http.MethodPost {
		PostHighlights(w, r)
		return
	}
	http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
}

/************************************************************************
* Returns all user-defined highlights for the authenticated user.
*********************************************************************/
func GetHighlights(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	highlights, err := models.ListUserHighlights(authUser.Id)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = highlights
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Creates a new user-defined highlight.
*********************************************************************/
func PostHighlights(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var requestBody struct {
		Label       string `json:"label"`
		Color       string `json:"color"`
		Description string `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&requestBody); err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if strings.TrimSpace(requestBody.Label) == "" {
		httpResponse.Error = "label is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}
	if strings.TrimSpace(requestBody.Color) == "" {
		httpResponse.Error = "color is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	id, err := models.CreateUserHighlight(authUser.Id, strings.TrimSpace(requestBody.Label), strings.TrimSpace(requestBody.Color), strings.TrimSpace(requestBody.Description))
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]interface{}{
		"id": id,
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Updates a user-defined highlight.
*********************************************************************/
func PutHighlight(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	idStr := r.PathValue("id")
	id, err := strconv.Atoi(idStr)
	if err != nil || id <= 0 {
		httpResponse.Error = "invalid highlight id"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var requestBody struct {
		Label       string `json:"label"`
		Color       string `json:"color"`
		Description string `json:"description"`
	}
	if err := json.NewDecoder(r.Body).Decode(&requestBody); err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if strings.TrimSpace(requestBody.Label) == "" {
		httpResponse.Error = "label is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}
	if strings.TrimSpace(requestBody.Color) == "" {
		httpResponse.Error = "color is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if err := models.UpdateUserHighlight(authUser.Id, id, strings.TrimSpace(requestBody.Label), strings.TrimSpace(requestBody.Color), strings.TrimSpace(requestBody.Description)); err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]string{"message": "Highlight updated"}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Deletes a user-defined highlight.
*********************************************************************/
func DeleteHighlight(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	idStr := r.PathValue("id")
	id, err := strconv.Atoi(idStr)
	if err != nil || id <= 0 {
		httpResponse.Error = "invalid highlight id"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if err := models.DeleteUserHighlight(authUser.Id, id); err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]string{"message": "Highlight deleted"}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Serves the assembled markdown content of a previously researched topic.
*********************************************************************/
func GetTopic(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	name := r.URL.Query().Get("name")
	if strings.TrimSpace(name) == "" {
		httpResponse.Error = "topic name is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	// The lesson is readable by its owner and by accepted collaborators; the
	// content lives under the owner's folder either way. The caller's own course
	// wins when both share the same title.
	ownerId, courseID, role, err := models.ResolveCourseAccess(authUser.Id, name)
	if err != nil {
		httpResponse.Error = "topic not found"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}
	var needsReview bool
	var author string
	if err := RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT review_required,author FROM courses WHERE id=?`, courseID).Scan(&needsReview, &author); err != nil {
		sendJobResponse(w, 500, nil, "Could not load review status")
		return
	}
	if needsReview {
		if role != models.CourseRoleOwner {
			sendJobResponse(w, 403, nil, "Content is awaiting review")
			return
		}
		research := models.Research{Title: name, UserID: ownerId}
		content, _ := research.ReadContent()
		source, _ := models.CourseSourceByID(courseID)
		sendJobResponse(w, 200, map[string]interface{}{"topic": name, "content": content, "source": source, "author": author, "role": role, "reviewRequired": true, "databaseId": courseID}, "")
		return
	}

	research := models.Research{Title: name, UserID: ownerId}
	// Existing completed lessons are baselined without replaying a celebration.
	if !models.IsVicarious(r.Context()) {
		if _, err := models.RecordLessonCompletion(authUser.Id, ownerId, courseID, name); err != nil {
			log.Printf("Could not record existing lesson completion: %v", err)
		}
	}
	content, err := research.ReadContent()
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	bibliography, err := research.ReadBibliography()
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	data := map[string]interface{}{
		"topic":          name,
		"content":        content,
		"bibliography":   bibliography,
		"coverImagePath": models.GetCoverImagePath(ownerId, name),
		"language":       models.GetCourseLanguage(ownerId, name),
		"author":         author,
		"role":           role,
		"chapters":       research.ChapterTitles(),
		"imported":       research.IsImported(),
	}
	if source, err := models.CourseSourceByID(courseID); err == nil {
		data["source"] = source
		if models.IsVirtualSource(source) {
			data["authorReviewRequired"] = strings.TrimSpace(author) == ""
			data["revision"] = models.ContentRevision(content, bibliography)
			materialType, err := models.VirtualMaterialTypeByID(courseID)
			if err != nil {
				httpResponse.Error = "Could not load Virtual material type"
				httpResponse.Success = false
				httpResponse.Send(w)
				return
			}
			data["materialType"] = materialType
		}
	}
	// only the owner manages the public share link
	if role == models.CourseRoleOwner && !models.IsVicarious(r.Context()) {
		data["shareToken"] = models.GetCourseShareToken(ownerId, name)
	}
	// collaborator count (pending + accepted) powers the Collaborate action label.
	if role == models.CourseRoleOwner {
		if count, err := models.CountCollaborators(courseID); err == nil {
			data["collaboratorCount"] = count
		}
	}
	httpResponse.Data = data
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Generates a summarizing image for a single chapter of a topic and
* returns the freshly assembled markdown content (which now references
* the new image) so the reader can see it.
*********************************************************************/
func ChapterImage(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var requestBody struct {
		Topic   string `json:"topic"`
		Chapter string `json:"chapter"`
	}

	err := json.NewDecoder(r.Body).Decode(&requestBody)
	if err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if strings.TrimSpace(requestBody.Topic) == "" || strings.TrimSpace(requestBody.Chapter) == "" {
		httpResponse.Error = "topic and chapter are required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	_, courseID, role, err := models.ResolveCourseAccess(authUser.Id, requestBody.Topic)
	if err != nil || role != models.CourseRoleOwner {
		sendJobResponse(w, http.StatusNotFound, nil, "Course not found")
		return
	}
	source, err := models.CourseSourceByID(courseID)
	if err != nil || models.IsVirtualSource(source) {
		sendJobResponse(w, http.StatusBadRequest, nil, "Chapter images are only available for AI courses")
		return
	}
	research := models.Research{Title: requestBody.Topic, UserID: authUser.Id}
	err = research.GenerateChapterImage(requestBody.Chapter)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	content, err := research.ReadContent()
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]interface{}{
		"topic":   requestBody.Topic,
		"content": content,
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Generates a new cover image for an existing course without removing the
* previous cover image file. The new path is returned in the response.
*********************************************************************/
func CreateCourseCoverImage(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var requestBody struct {
		Topic string `json:"topic"`
	}
	if err := json.NewDecoder(r.Body).Decode(&requestBody); err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if strings.TrimSpace(requestBody.Topic) == "" {
		httpResponse.Error = "topic is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	coverPath, err := models.GenerateCoverImageForCourse(authUser.Id, requestBody.Topic)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]interface{}{
		"topic":          requestBody.Topic,
		"coverImagePath": coverPath,
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Stores an uploaded image as the cover for an existing course. The image
* is compressed, written into the course images folder with a unique prefix,
* and set as the active cover, mirroring the book cover upload flow.
*********************************************************************/
func UploadCourseCover(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, 11<<20)
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		if r.MultipartForm != nil {
			r.MultipartForm.RemoveAll()
		}
		sendJobResponse(w, 413, nil, "Upload one image up to 10 MB")
		return
	}
	defer r.MultipartForm.RemoveAll()

	topic := strings.TrimSpace(r.FormValue("topic"))
	if topic == "" {
		sendJobResponse(w, 400, nil, "topic is required")
		return
	}

	file, _, err := r.FormFile("file")
	if err != nil {
		sendJobResponse(w, 400, nil, "Choose a cover image")
		return
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, (10<<20)+1))
	if err != nil {
		sendJobResponse(w, 400, nil, "Could not read image")
		return
	}

	_, ext, err := validateLibraryImage(data)
	if err != nil {
		sendJobResponse(w, 400, nil, err.Error())
		return
	}

	data, _, _, err = imagecompression.Process(r.Context(), data, ext, "cover")
	if err != nil {
		sendJobResponse(w, 502, nil, "Could not compress cover image: "+err.Error())
		return
	}

	coverPath, err := models.SaveCourseCoverUpload(authUser.Id, topic, data)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not store cover image: "+err.Error())
		return
	}

	sendJobResponse(w, 201, map[string]interface{}{
		"topic":          topic,
		"coverImagePath": coverPath,
	}, "")
}

/************************************************************************
* Returns the list of chapters that have been marked as read for a user's course.
*********************************************************************/
func GetReadingProgress(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	course := r.URL.Query().Get("course")
	if strings.TrimSpace(course) == "" {
		httpResponse.Error = "course is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	chapters, err := models.GetReadChapters(authUser.Id, course)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = chapters
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Marks a chapter as read or unread for a user's course.
*********************************************************************/
func PostReadingProgress(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var requestBody struct {
		Course       string `json:"course"`
		Chapter      string `json:"chapter"`
		ChapterIndex int    `json:"chapterIndex"`
		Read         bool   `json:"read"`
	}

	err := json.NewDecoder(r.Body).Decode(&requestBody)
	if err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if strings.TrimSpace(requestBody.Course) == "" {
		httpResponse.Error = "course is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	err = models.SaveReadingProgress(authUser.Id, requestBody.Course, requestBody.ChapterIndex, requestBody.Read)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	firstCompletion := false
	var completionTargets []models.LinkedStatusTarget
	if requestBody.Read {
		ownerID, courseID, _, accessErr := models.ResolveCourseAccess(authUser.Id, requestBody.Course)
		if accessErr == nil {
			var completionErr error
			firstCompletion, completionErr = models.RecordLessonCompletion(authUser.Id, ownerID, courseID, requestBody.Course)
			if firstCompletion {
				completionTargets, _ = models.ReadLinkedStatusTargets(r.Context(), authUser.Id, "course", int64(courseID))
			}
			if completionErr != nil {
				log.Printf("Could not record lesson completion: %v", completionErr)
			}
		}
	}
	httpResponse.Data = map[string]any{"read": requestBody.Read, "firstCompletion": firstCompletion, "targets": completionTargets}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* ReadingProgressHandler dispatches GET and POST requests for the reading
* progress endpoint.
*********************************************************************/
func ReadingProgressHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		GetReadingProgress(w, r)
		return
	}
	if r.Method == http.MethodPost {
		PostReadingProgress(w, r)
		return
	}
	http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
}

/************************************************************************
* Lists all subjects for the authenticated user.
*********************************************************************/
func GetSubjects(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	subjects, err := models.ListSubjects(authUser.Id)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = subjects
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Creates a new subject for the authenticated user.
*********************************************************************/
func PostSubjects(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var subject models.Subject
	err := json.NewDecoder(r.Body).Decode(&subject)
	if err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	err = subject.Create(authUser.Id)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]string{"message": "Subject created"}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Returns the subjects attached to a course for the authenticated user.
*********************************************************************/
func GetCourseSubjects(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	course := r.URL.Query().Get("course")
	if strings.TrimSpace(course) == "" {
		httpResponse.Error = "course is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	subjects, err := models.GetCourseSubjects(authUser.Id, course)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = subjects
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Sets the subjects attached to a course.
*********************************************************************/
func PostCourseSubjects(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var requestBody struct {
		Course     string `json:"course"`
		SubjectIDs []int  `json:"subjectIds"`
	}
	err := json.NewDecoder(r.Body).Decode(&requestBody)
	if err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if strings.TrimSpace(requestBody.Course) == "" {
		httpResponse.Error = "course is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	err = models.SetCourseSubjects(authUser.Id, requestBody.Course, requestBody.SubjectIDs)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]string{"message": "Course subjects updated"}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Updates an existing subject for the authenticated user.
*********************************************************************/
func PutSubject(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	idStr := r.PathValue("id")
	id, err := strconv.Atoi(idStr)
	if err != nil || id <= 0 {
		httpResponse.Error = "invalid subject id"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var subject models.Subject
	if err := json.NewDecoder(r.Body).Decode(&subject); err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}
	subject.ID = id

	if err := subject.Update(authUser.Id); err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]string{"message": "Subject updated"}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Deletes a subject for the authenticated user.
*********************************************************************/
func DeleteSubject(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	idStr := r.PathValue("id")
	id, err := strconv.Atoi(idStr)
	if err != nil || id <= 0 {
		httpResponse.Error = "invalid subject id"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	subject := models.Subject{ID: id}
	if err := subject.Delete(authUser.Id); err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]string{"message": "Subject deleted"}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* SubjectsHandler dispatches GET and POST requests for the subjects endpoint.
*********************************************************************/
func SubjectsHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		GetSubjects(w, r)
		return
	}
	if r.Method == http.MethodPost {
		PostSubjects(w, r)
		return
	}
	http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
}

/************************************************************************
* CourseSubjectsHandler dispatches GET and POST requests for the course
* subjects endpoint.
*********************************************************************/
func CourseSubjectsHandler(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet {
		GetCourseSubjects(w, r)
		return
	}
	if r.Method == http.MethodPost {
		PostCourseSubjects(w, r)
		return
	}
	http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
}

/************************************************************************
* Handles login
*
* status: ✅
************************************************************************/
func Login(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse
	var user models.User

	err := user.RequestToStruct(r.Body)

	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	token, err := user.Login()

	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	data := map[string]interface{}{
		"AuthToken": token,
		"User":      user,
	}

	httpResponse.Data = data
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Handles signup
*
* status: ✅
************************************************************************/
func Signup(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse
	var user models.User

	err := user.RequestToStruct(r.Body)

	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	token, err := user.Signup()

	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	data := map[string]interface{}{
		"AuthToken": token,
		"User":      user,
	}

	httpResponse.Success = false
	httpResponse.Data = data
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Handles email verification
*
* status: ✅
************************************************************************/
func VerifyEmail(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse
	var user models.User

	// Create struct to receive the code
	var requestBody struct {
		Code string `json:"code"`
	}

	err := json.NewDecoder(r.Body).Decode(&requestBody)
	if err != nil {
		httpResponse.Error = "Invalid request format"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if len(requestBody.Code) == 0 {
		httpResponse.Error = "verification code is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	token, err := user.VerifyEmail(requestBody.Code)

	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	data := map[string]interface{}{
		"AuthToken": token,
		"User":      user,
	}

	httpResponse.Data = data
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Handles forgot password functionality by sending a temporary password
* to the user's email address. The user can then use this temporary
* password to log in and change their password.
*
* status: ✅
************************************************************************/
func ForgotPassword(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse
	var user models.User

	err := user.ForgotPassword(r.Body)

	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]string{
		"message": "Password reset email sent successfully",
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Handles password change functionality. Requires authentication and
* current password verification before allowing the user to set a new password.
*
* status: ✅
************************************************************************/
func ChangePassword(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse
	var user models.User

	// Get authenticated user from context
	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	err := user.ChangePassword(r.Body, authUser.Id)

	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]string{
		"message": "Password changed successfully",
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Updates user profile (first name, last name, username, email, avatar)
* status: ✅
************************************************************************/
func UpdateProfile(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse
	var user models.User

	// Parse request body
	err := user.RequestToStruct(r.Body)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("Invalid request data: %v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	// Get authenticated user from context
	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	// Preserve existing values if not provided in the request
	if user.FirstName == "" {
		user.FirstName = authUser.FirstName
	}
	if user.LastName == "" {
		user.LastName = authUser.LastName
	}
	if user.Username == "" {
		user.Username = authUser.Username
	}
	if user.Email == "" {
		user.Email = authUser.Email
	}
	if user.Avatar == "" {
		user.Avatar = authUser.Avatar
	}

	// Call the Update method from the user model
	err = user.Update(authUser.Id)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	// Generate a new token with the updated profile data
	updatedAuthUser := models.AuthUser{
		FirstName: user.FirstName,
		LastName:  user.LastName,
		Username:  user.Username,
		Email:     user.Email,
		Avatar:    user.Avatar,
		Status:    authUser.Status,
		Id:        authUser.Id,
	}
	token, err := updatedAuthUser.GenerateJWT()
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]interface{}{
		"AuthToken": token,
		"User":      user,
	}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Dispatches chat requests to the correct method handler.
************************************************************************/
func ChatHandler(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		GetChatMessages(w, r)
	case http.MethodPost:
		CreateChatMessage(w, r)
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

// ListChatModels returns models accessible to the configured OpenAI account.
func ListChatModels(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	items, err := lib.NewOpenAIService().ListModels(r.Context())
	if err != nil {
		log.Printf("could not load assistant models: %v", err)
		sendJobResponse(w, http.StatusBadGateway, nil, "Could not load OpenAI models. Check the server configuration and try again.")
		return
	}
	sendJobResponse(w, http.StatusOK, items, "")
}

// ListChatConversations returns the user's private conversations for a lesson.
func ListChatConversations(w http.ResponseWriter, r *http.Request) {
	if rawID := r.URL.Query().Get("bookId"); rawID != "" {
		id, err := strconv.ParseInt(rawID, 10, 64)
		if err != nil || id <= 0 {
			sendJobResponse(w, http.StatusBadRequest, nil, "Invalid book ID")
			return
		}
		items, err := models.BookChatConversations(r.Context(), libraryUser(r), id)
		if err != nil {
			sendJobResponse(w, http.StatusBadRequest, nil, "Could not load book conversations")
			return
		}
		sendJobResponse(w, http.StatusOK, items, "")
		return
	}
	course := strings.TrimSpace(r.URL.Query().Get("course"))
	if course == "" {
		sendJobResponse(w, http.StatusBadRequest, nil, "course is required")
		return
	}
	conversations, err := models.ListChatConversations(libraryUser(r), course)
	if err != nil {
		sendJobResponse(w, http.StatusBadRequest, nil, "Could not load conversations")
		return
	}
	sendJobResponse(w, http.StatusOK, conversations, "")
}

// ChatTokenCount reports the prospective request's input usage without saving it.
func ChatTokenCount(w http.ResponseWriter, r *http.Request) {
	var payload struct {
		BookID         int64  `json:"bookId"`
		Course         string `json:"course"`
		Chapter        string `json:"chapter"`
		Content        string `json:"content"`
		ConversationID string `json:"conversationId"`
		Model          string `json:"model"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil || payload.BookID < 0 || (payload.BookID == 0 && strings.TrimSpace(payload.Course) == "") {
		sendJobResponse(w, http.StatusBadRequest, nil, "Invalid token count request")
		return
	}
	var usage *models.ChatTokenUsage
	var err error
	if payload.BookID > 0 {
		usage, err = models.BookChatTokenCount(r.Context(), libraryUser(r), payload.BookID, payload.Content, payload.ConversationID, payload.Model)
	} else {
		usage, err = models.ChatTokenCount(r.Context(), libraryUser(r), payload.Course, payload.Chapter, payload.Content, payload.ConversationID, payload.Model)
	}
	if err != nil {
		sendJobResponse(w, http.StatusBadGateway, nil, "Could not count chat tokens")
		return
	}
	sendJobResponse(w, http.StatusOK, usage, "")
}

/************************************************************************
* Returns all chat messages for a course in chronological order.
************************************************************************/
func GetChatMessages(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}
	if rawID := r.URL.Query().Get("bookId"); rawID != "" {
		id, err := strconv.ParseInt(rawID, 10, 64)
		if err != nil || id <= 0 {
			sendJobResponse(w, http.StatusBadRequest, nil, "Invalid book ID")
			return
		}
		messages, err := models.BookChatMessages(r.Context(), authUser.Id, id, r.URL.Query().Get("conversationId"))
		if err != nil {
			sendJobResponse(w, http.StatusBadRequest, nil, "Could not load book chat history")
			return
		}
		sendJobResponse(w, http.StatusOK, messages, "")
		return
	}

	course := strings.TrimSpace(r.URL.Query().Get("course"))
	if course == "" {
		httpResponse.Error = "course is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	messages, err := models.GetChatMessagesByCourse(authUser.Id, course, r.URL.Query().Get("conversationId"))
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = messages
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Saves a user chat message and returns the AI assistant's response.
************************************************************************/
func CreateChatMessage(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var payload struct {
		BookID         int64  `json:"bookId"`
		Course         string `json:"course"`
		Chapter        string `json:"chapter"`
		Content        string `json:"content"`
		ConversationID string `json:"conversationId"`
		Model          string `json:"model"`
	}

	if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
		httpResponse.Error = "Invalid request data"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if payload.BookID < 0 || (payload.BookID == 0 && payload.Course == "") || strings.TrimSpace(payload.Content) == "" {
		httpResponse.Error = "course and content are required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if payload.Chapter == "" {
		payload.Chapter = "generic"
	}

	var msg *models.ChatMessage
	var err error
	if payload.BookID > 0 {
		msg, err = models.AskBookChat(r.Context(), authUser.Id, payload.BookID, payload.Content, payload.ConversationID, payload.Model)
	} else {
		msg, err = models.AskChat(r.Context(), authUser.Id, payload.Course, payload.Chapter, payload.Content, payload.ConversationID, payload.Model)
	}
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = msg
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Dispatches notes requests to the correct method handler.
************************************************************************/
func NotesHandler(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		GetNotes(w, r)
	case http.MethodPost:
		CreateNote(w, r)
	default:
		w.WriteHeader(http.StatusMethodNotAllowed)
	}
}

/************************************************************************
* Returns all notes for a course. Notes are course-wide for the course's
* participants (owner and collaborators), each enriched with its author.
************************************************************************/
func GetNotes(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	course := strings.TrimSpace(r.URL.Query().Get("course"))
	if course == "" {
		httpResponse.Error = "course is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	_, courseId, _, err := models.ResolveCourseAccess(authUser.Id, course)
	if err != nil {
		httpResponse.Error = "course not found"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	notes, err := models.GetCourseNotesWithAuthors(courseId, !models.IsVicarious(r.Context()))
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	for i := range notes {
		if models.IsVicarious(r.Context()) || notes[i].UserID != authUser.Id {
			notes[i].Body = garden.RedactMentions(notes[i].Body)
			notes[i].Comment = garden.RedactMentions(notes[i].Comment)
		}
	}
	httpResponse.Data = notes
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Creates a new note for a course. Both the owner and collaborators can add
* notes; the note is stored against the owner's course with the caller as
* its author.
************************************************************************/
func CreateNote(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	course := strings.TrimSpace(r.URL.Query().Get("course"))
	if course == "" {
		httpResponse.Error = "course is required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var note models.Note
	if err := json.NewDecoder(r.Body).Decode(&note); err != nil {
		httpResponse.Error = "Invalid request data"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	_, courseId, _, err := models.ResolveCourseAccess(authUser.Id, course)
	if err != nil {
		httpResponse.Error = "course not found"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if utf8.RuneCountInString(note.Color) > 255 || utf8.RuneCountInString(note.Comment) > 10000 {
		httpResponse.Error = "Note color or comment is too long"
		httpResponse.Send(w)
		return
	}
	if strings.TrimSpace(note.Body) != "" {
		note.Body = autoCorrectNote(r.Context(), courseNoteContext(r.Context(), courseId), false, 0, note.Body)
	}
	id, err := models.CreateNoteForCourse(authUser.Id, courseId, note)
	if err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	note.ID = id
	note.UserID = authUser.Id
	note.CourseID = courseId
	httpResponse.Data = note
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Updates an existing note.
************************************************************************/
func UpdateNoteHandler(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	noteID, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		httpResponse.Error = "invalid note id"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	var note models.NoteUpdate
	if err := json.NewDecoder(r.Body).Decode(&note); err != nil {
		httpResponse.Error = "Invalid request data"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if (note.Color != nil && utf8.RuneCountInString(*note.Color) > 255) || (note.Comment != nil && utf8.RuneCountInString(*note.Comment) > 10000) {
		httpResponse.Error = "Note color or comment is too long"
		httpResponse.Send(w)
		return
	}
	if note.Body != nil && strings.TrimSpace(*note.Body) != "" {
		corrected := autoCorrectNote(r.Context(), courseNoteContextByNoteID(r.Context(), authUser.Id, noteID), false, noteID, *note.Body)
		note.Body = &corrected
	}
	if err := models.UpdateNote(authUser.Id, noteID, note); err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = note
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

/************************************************************************
* Deletes a note.
************************************************************************/
func DeleteNoteHandler(w http.ResponseWriter, r *http.Request) {
	var httpResponse models.HttpResponse

	authUser, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		httpResponse.Error = "Authentication required"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	noteID, err := strconv.Atoi(r.PathValue("id"))
	if err != nil {
		httpResponse.Error = "invalid note id"
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	if err := models.DeleteNote(authUser.Id, noteID); err != nil {
		httpResponse.Error = fmt.Sprintf("%v", err)
		httpResponse.Success = false
		httpResponse.Data = nil
		httpResponse.Send(w)
		return
	}

	httpResponse.Data = map[string]string{"message": "Note deleted"}
	httpResponse.Success = true
	httpResponse.Error = nil
	httpResponse.Send(w)
}

func parseIntList(s string) []int {
	parts := strings.Split(s, ",")
	out := make([]int, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p == "" {
			continue
		}
		if n, err := strconv.Atoi(p); err == nil {
			out = append(out, n)
		}
	}
	return out
}

func containsInt(list []int, value int) bool {
	for _, v := range list {
		if v == value {
			return true
		}
	}
	return false
}

/************************************************************************
* Transform accepts images, PDFs or raw text and converts them into a
* single audiobook MP3. Progress is streamed back as Server-Sent Events.
*********************************************************************/
func Transform(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	req, err := models.NewAudiobookRequestFromHTTP(r)
	if err != nil {
		http.Error(w, fmt.Sprintf("%v", err), http.StatusBadRequest)
		return
	}

	originalText := req.Text

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")

	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming unsupported", http.StatusInternalServerError)
		return
	}

	sendEvent := func(event string, data interface{}) {
		payload, _ := json.Marshal(data)
		fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, payload)
		flusher.Flush()
	}

	language := interface{}(nil)
	if req.Language != "" {
		language = req.Language
	}

	sendEvent("status", map[string]interface{}{
		"requestId": req.RequestID,
		"status":    "started",
		"bookTitle": req.BookTitle,
		"voice":     req.Voice,
		"language":  language,
		"hasText":   originalText != "",
		"fileCount": len(req.Files),
	})

	req.OnProgress = func(step, totalSteps, progress int, message string, current *models.StepProgress) {
		sendEvent("progress", map[string]interface{}{
			"step":               step,
			"totalSteps":         totalSteps,
			"progress":           progress,
			"message":            message,
			"currentStepProcess": current,
		})
	}

	result, err := req.Run()
	if err != nil {
		req.Cleanup()
		sendEvent("error", map[string]string{"message": fmt.Sprintf("%v", err)})
		return
	}

	sendEvent("complete", result)
}

/************************************************************************
* DownloadAudiobook serves the generated MP3 file for a finished transform.
*********************************************************************/
func DownloadAudiobook(w http.ResponseWriter, r *http.Request) {
	requestID := r.PathValue("requestId")
	filename := r.PathValue("filename")
	if requestID == "" || filename == "" {
		http.Error(w, "requestId and filename are required", http.StatusBadRequest)
		return
	}

	requestID = filepath.Base(requestID)
	filename = filepath.Base(filename)

	filePath := filepath.Join("src", "content", "api_requests", requestID, "done", filename, filename+".mp3")
	info, err := os.Stat(filePath)
	if err != nil {
		http.Error(w, "file not found", http.StatusNotFound)
		return
	}

	w.Header().Set("Content-Type", "audio/mpeg")
	w.Header().Set("Content-Length", strconv.FormatInt(info.Size(), 10))
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s.mp3\"", filename))
	http.ServeFile(w, r, filePath)
}
