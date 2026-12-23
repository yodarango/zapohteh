package api

import (
	"net/http"

	"zapohteh/constants"
	"zapohteh/internal/models"
)

type directoryUser struct {
	ID        int64   `json:"id"`
	FirstName string  `json:"first_name"`
	LastName  string  `json:"last_name"`
	Username  string  `json:"username"`
	Avatar    string  `json:"avatar"`
	Status    string  `json:"status"`
	CreatedAt string  `json:"created_at"`
	IsSelf    bool    `json:"is_self"`
	IsOnline  bool    `json:"is_online"`
	LastSeen  *string `json:"last_seen"`
	CanVisit  bool    `json:"can_visit"`
}

// UpdatePresence records server time for the authenticated account only.
func UpdatePresence(w http.ResponseWriter, r *http.Request) {
	user, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok || user == nil {
		sendJobResponse(w, http.StatusUnauthorized, nil, "Authentication required")
		return
	}
	if user.IsVicarious {
		sendJobResponse(w, http.StatusForbidden, nil, "Visiting another library does not update presence")
		return
	}
	_, err := RouterConfig.DB.Conn.ExecContext(r.Context(), `
		INSERT INTO user_presence (user_id, last_seen) VALUES (?, UTC_TIMESTAMP())
		ON DUPLICATE KEY UPDATE last_seen = GREATEST(last_seen, UTC_TIMESTAMP())`, user.Id)
	if err != nil {
		sendJobResponse(w, http.StatusInternalServerError, nil, "Could not update presence")
		return
	}
	sendJobResponse(w, http.StatusOK, nil, "")
}

// ListUsers exposes public profile information and Zapohteh-specific presence.
func ListUsers(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	viewer, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok || viewer == nil {
		sendJobResponse(w, http.StatusUnauthorized, nil, "Authentication required")
		return
	}
	visitAllowed := map[uint]bool{}
	if !viewer.IsVicarious {
		allowed, err := models.VisitAllowedOwners(r.Context(), viewer.Id)
		if err != nil {
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not load visitable profiles")
			return
		}
		visitAllowed = allowed
	}
	rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `
		SELECT u.id, u.first_name, u.last_name, u.username, COALESCE(u.avatar, ''),
		       u.status, DATE_FORMAT(u.created_at, '%Y-%m-%dT%H:%i:%sZ'),
		       COALESCE(p.last_seen >= UTC_TIMESTAMP() - INTERVAL 90 SECOND, FALSE),
		       DATE_FORMAT(p.last_seen, '%Y-%m-%dT%H:%i:%sZ')
		FROM users u LEFT JOIN user_presence p ON p.user_id = u.id
		WHERE u.status != 'deleted'
		ORDER BY u.created_at ASC, u.id ASC`)
	if err != nil {
		sendJobResponse(w, http.StatusInternalServerError, nil, "Could not load users")
		return
	}
	defer rows.Close()
	users := []directoryUser{}
	for rows.Next() {
		var user directoryUser
		if err := rows.Scan(&user.ID, &user.FirstName, &user.LastName, &user.Username,
			&user.Avatar, &user.Status, &user.CreatedAt, &user.IsOnline, &user.LastSeen); err != nil {
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not read users")
			return
		}
		user.IsSelf = uint64(user.ID) == uint64(viewer.Id)
		user.CanVisit = visitAllowed[uint(user.ID)]
		users = append(users, user)
	}
	if rows.Err() != nil {
		sendJobResponse(w, http.StatusInternalServerError, nil, "Could not load users")
		return
	}
	sendJobResponse(w, http.StatusOK, map[string]any{"users": users}, "")
}
