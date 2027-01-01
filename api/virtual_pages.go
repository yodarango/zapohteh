package api

import (
	"net/http"

	"zapohteh/constants"
	"zapohteh/internal/models"
)

// VirtualPagesHandler serves the page/chapter payload for the e-book reader.
func VirtualPagesHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		sendJobResponse(w, 401, nil, "Authentication required")
		return
	}
	topic := r.URL.Query().Get("topic")
	if topic == "" {
		sendJobResponse(w, 400, nil, "topic is required")
		return
	}
	_, courseID, _, err := models.ResolveCourseAccess(user.Id, topic)
	if err != nil {
		sendJobResponse(w, 404, nil, "Virtual not found")
		return
	}
	source, err := models.CourseSourceByID(courseID)
	if err != nil || !models.IsVirtualSource(source) {
		sendJobResponse(w, 404, nil, "Virtual not found")
		return
	}
	info, err := models.LoadVirtualPageInfo(courseID)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load Virtual pages")
		return
	}
	sendJobResponse(w, 200, info, "")
}
