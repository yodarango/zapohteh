package api

import (
	"database/sql"
	"encoding/json"
	"io"
	"net/http"

	"zapohteh/constants"
	"zapohteh/internal/models"
)

// ContentFiltersHandler stores only the authenticated user's view preferences.
func ContentFiltersHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok || user == nil {
		sendJobResponse(w, http.StatusUnauthorized, nil, "Authentication required")
		return
	}
	kind := r.PathValue("kind")
	switch kind {
	case "courses", "virtuals", "audibles", "books":
	default:
		sendJobResponse(w, http.StatusBadRequest, nil, "Invalid content type")
		return
	}
	if r.Method == http.MethodGet {
		var raw []byte
		err := RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT filters FROM user_content_filters WHERE user_id=? AND content_type=?", user.Id, kind).Scan(&raw)
		if err == sql.ErrNoRows {
			sendJobResponse(w, http.StatusOK, nil, "")
			return
		}
		if err != nil || !json.Valid(raw) {
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not load saved filters")
			return
		}
		sendJobResponse(w, http.StatusOK, json.RawMessage(raw), "")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 16384)
	raw, err := io.ReadAll(r.Body)
	var value map[string]json.RawMessage
	if err != nil || json.Unmarshal(raw, &value) != nil || value == nil {
		sendJobResponse(w, http.StatusBadRequest, nil, "Filters must be a JSON object of at most 16 KB")
		return
	}
	_, err = RouterConfig.DB.Conn.ExecContext(r.Context(), `INSERT INTO user_content_filters (user_id, content_type, filters) VALUES (?, ?, ?)
		ON DUPLICATE KEY UPDATE filters = VALUES(filters)`, user.Id, kind, string(raw))
	if err != nil {
		sendJobResponse(w, http.StatusInternalServerError, nil, "Could not save filters")
		return
	}
	sendJobResponse(w, http.StatusOK, nil, "")
}
