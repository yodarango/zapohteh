package api

import (
	"database/sql"
	"errors"
	"net/http"
	"regexp"
	"strconv"
)

var readingSessionID = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// BookReadingTimeHandler keeps timer checkpoints independent of book metadata.
func BookReadingTimeHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	user := libraryUser(r)
	var exists int
	err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT 1 FROM books WHERE id=? AND user_id=? AND review_required=0`, id, user).Scan(&exists)
	if errors.Is(err, sql.ErrNoRows) {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load reading time")
		return
	}
	if r.Method == http.MethodPut {
		var input struct {
			SessionID string `json:"sessionId"`
			ElapsedMS *int64 `json:"elapsedMs"`
		}
		if !libraryJSONLimit(w, r, &input, 4096) {
			return
		}
		if !readingSessionID.MatchString(input.SessionID) || input.ElapsedMS == nil || *input.ElapsedMS < 0 || *input.ElapsedMS > 315360000000 {
			sendJobResponse(w, 400, nil, "Invalid reading time checkpoint")
			return
		}
		_, err = RouterConfig.DB.Conn.ExecContext(r.Context(), `INSERT INTO book_reading_sessions (user_id, book_id, session_id, elapsed_ms)
			VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE elapsed_ms=GREATEST(elapsed_ms, VALUES(elapsed_ms))`, user, id, input.SessionID, *input.ElapsedMS)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not save reading time")
			return
		}
		sendJobResponse(w, 200, map[string]any{"elapsedMs": *input.ElapsedMS}, "")
		return
	}
	var total int64
	err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT COALESCE(SUM(elapsed_ms), 0) FROM book_reading_sessions WHERE user_id=? AND book_id=?`, user, id).Scan(&total)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load reading time")
		return
	}
	sendJobResponse(w, 200, map[string]any{"elapsedMs": total}, "")
}
