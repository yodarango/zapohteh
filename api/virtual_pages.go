package api

import (
	"encoding/json"
	"net/http"
	"strconv"

	"zapohteh/constants"
	"zapohteh/internal/models"
)

// VirtualPagesHandler serves the page/chapter payload for the e-book reader.
// offset/limit let the reader fetch large Virtuals a window at a time; without
// them the full document is returned for backward compatibility.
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
	offset := 0
	limit := 0
	if raw := r.URL.Query().Get("offset"); raw != "" {
		if n, parseErr := strconv.Atoi(raw); parseErr == nil && n >= 0 {
			offset = n
		}
	}
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if n, parseErr := strconv.Atoi(raw); parseErr == nil && n > 0 {
			limit = n
		}
	}
	var info *models.VirtualPageInfo
	if limit > 0 {
		info, err = models.LoadVirtualPageInfoRange(courseID, offset, limit)
	} else {
		info, err = models.LoadVirtualPageInfo(courseID)
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load Virtual pages")
		return
	}
	if lastPage, positionErr := models.GetVirtualReadingPosition(user.Id, courseID); positionErr == nil {
		info.LastPage = lastPage
	}
	sendJobResponse(w, 200, info, "")
}

// VirtualReadingPositionHandler saves the reader's last-read page for a Virtual.
func VirtualReadingPositionHandler(w http.ResponseWriter, r *http.Request) {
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
	var input struct {
		PageNumber int `json:"pageNumber"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&input); err != nil || input.PageNumber <= 0 {
		sendJobResponse(w, 400, nil, "Invalid page number")
		return
	}
	if err := models.SaveVirtualReadingPosition(user.Id, courseID, input.PageNumber); err != nil {
		sendJobResponse(w, 500, nil, "Could not save reading position")
		return
	}
	sendJobResponse(w, 200, map[string]int{"pageNumber": input.PageNumber}, "")
}

