package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"

	"zapohteh/constants"
	"zapohteh/internal/models"
)

func ProfileSharingHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok || user == nil {
		sendJobResponse(w, http.StatusUnauthorized, nil, "Authentication required")
		return
	}
	if r.Method == http.MethodGet {
		sharing, err := models.GetProfileSharing(user.Id)
		if err != nil {
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not load profile sharing")
			return
		}
		sendJobResponse(w, http.StatusOK, sharing, "")
		return
	}
	if r.Method != http.MethodPut {
		sendJobResponse(w, http.StatusMethodNotAllowed, nil, "Method not allowed")
		return
	}
	var input struct {
		Visibility string `json:"visibility"`
		ViewerIDs  []uint `json:"viewer_ids"`
	}
	if !libraryJSONLimit(w, r, &input, 1<<20) {
		return
	}
	switch input.Visibility {
	case models.ProfileVisibilityPrivate, models.ProfileVisibilitySelected, models.ProfileVisibilityAll:
	default:
		sendJobResponse(w, http.StatusBadRequest, nil, "Choose a valid profile visibility")
		return
	}
	if err := models.SaveProfileSharing(user.Id, input.Visibility, input.ViewerIDs); err != nil {
		sendJobResponse(w, http.StatusBadRequest, nil, "Could not save profile sharing")
		return
	}
	sharing, err := models.GetProfileSharing(user.Id)
	if err != nil {
		sendJobResponse(w, http.StatusInternalServerError, nil, "Could not load saved profile sharing")
		return
	}
	sendJobResponse(w, http.StatusOK, sharing, "")
}

// StartVicariousSession issues a short-lived read-only identity for an allowed visitor.
func StartVicariousSession(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	viewer, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok || viewer == nil {
		sendJobResponse(w, http.StatusUnauthorized, nil, "Authentication required")
		return
	}
	if viewer.IsVicarious {
		sendJobResponse(w, http.StatusForbidden, nil, "Finish the current library visit first")
		return
	}
	ownerID, err := strconv.ParseUint(r.PathValue("id"), 10, 64)
	if err != nil || ownerID == 0 {
		sendJobResponse(w, http.StatusNotFound, nil, "User not found")
		return
	}
	if uint(ownerID) == viewer.Id {
		sendJobResponse(w, http.StatusBadRequest, nil, "You cannot visit your own library")
		return
	}
	allowed, err := models.ProfileSharingAllows(r.Context(), viewer.Id, uint(ownerID))
	if err != nil {
		sendJobResponse(w, http.StatusInternalServerError, nil, "Could not verify profile sharing")
		return
	}
	if !allowed {
		sendJobResponse(w, http.StatusForbidden, nil, "This library is not available to visit")
		return
	}
	var owner models.AuthUser
	var status string
	err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `
		SELECT id, first_name, last_name, username, email, COALESCE(avatar, ''), status
		FROM users WHERE id=? AND status='active'
	`, uint(ownerID)).Scan(&owner.Id, &owner.FirstName, &owner.LastName, &owner.Username, &owner.Email, &owner.Avatar, &status)
	if errors.Is(err, sql.ErrNoRows) {
		sendJobResponse(w, http.StatusNotFound, nil, "User not found")
		return
	}
	if err != nil {
		sendJobResponse(w, http.StatusInternalServerError, nil, "Could not load user")
		return
	}
	owner.Status = models.Status(status)
	token, err := owner.GenerateVicariousJWT(viewer.Id, models.VicariousTokenLifetime)
	if err != nil {
		sendJobResponse(w, http.StatusInternalServerError, nil, "Could not start library visit")
		return
	}
	sendJobResponse(w, http.StatusOK, map[string]any{
		"AuthToken": token,
		"User":      owner,
		"ExpiresIn": int64(models.VicariousTokenLifetime.Seconds()),
	}, "")
}
