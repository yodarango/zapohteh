package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"

	"zapohteh/internal/models"
)

// AssetCompletionHandler keeps a per-user, reversible read status independent of
// checkpoint positions and of the historical first-completion record.
func AssetCompletionHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user := libraryUser(r)
	kind := r.PathValue("kind")
	if kind != "book" && kind != "course" && kind != "virtual" && kind != "audible" {
		sendJobResponse(w, 404, nil, "Content not found")
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if (kind == "course" || kind == "virtual") && r.URL.Query().Get("byTitle") == "1" {
		_, resolved, _, err := models.ResolveCourseAccess(user, r.PathValue("id"))
		if err != nil {
			sendJobResponse(w, 404, nil, "Content not found")
			return
		}
		id = int64(resolved)
	}
	if id <= 0 {
		sendJobResponse(w, 404, nil, "Content not found")
		return
	}
	tx, err := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load read status")
		return
	}
	defer tx.Rollback()
	column := "course_id"
	var found int64
	var started bool
	if kind == "book" {
		column = "book_id"
		err = tx.QueryRowContext(r.Context(), "SELECT id, reading_started FROM books WHERE id=? AND user_id=? AND review_required=0 FOR UPDATE", id, user).Scan(&found, &started)
	} else if kind == "audible" {
		column = "audible_id"
		err = tx.QueryRowContext(r.Context(), "SELECT id FROM audibles WHERE id=? AND user_id=? FOR SHARE", id, user).Scan(&found)
	} else {
		source := "c.source NOT IN ('doc','web')"
		if kind == "virtual" {
			source = "c.source IN ('doc','web')"
		}
		err = tx.QueryRowContext(r.Context(), `SELECT c.id FROM courses c WHERE c.id=? AND `+source+` AND (c.user_id=? OR EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id=c.id AND cc.user_id=? AND cc.status='accepted')) FOR SHARE`, id, user, user).Scan(&found)
	}
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			sendJobResponse(w, 404, nil, "Content not found")
		} else {
			sendJobResponse(w, 500, nil, "Could not verify content access")
		}
		return
	}
	completed := false
	first := false
	switch r.Method {
	case http.MethodGet:
		var count int
		err = tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM asset_read_status WHERE user_id=? AND "+column+"=?", user, id).Scan(&count)
		completed = count > 0
	case http.MethodPut:
		result, insertErr := tx.ExecContext(r.Context(), "INSERT IGNORE INTO asset_read_status (user_id,"+column+") VALUES (?,?)", user, id)
		err = insertErr
		if err == nil {
			count, e := result.RowsAffected()
			err = e
			first = count == 1
			completed = true
		}
		if err == nil && (kind == "course" || kind == "virtual") {
			_, err = tx.ExecContext(r.Context(), "INSERT IGNORE INTO lesson_completions (user_id,course_id) VALUES (?,?)", user, id)
		}
		if err == nil && kind == "book" {
			_, err = tx.ExecContext(r.Context(), "UPDATE books SET reading_started=1, current_page=COALESCE(total_pages,current_page) WHERE id=? AND user_id=?", id, user)
			started = true
		}
	case http.MethodPatch:
		if kind != "book" {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		_, err = tx.ExecContext(r.Context(), "UPDATE books SET reading_started=1 WHERE id=? AND user_id=?", id, user)
		started = true
		if err == nil {
			var count int
			err = tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM asset_read_status WHERE user_id=? AND book_id=?", user, id).Scan(&count)
			completed = count > 0
		}
	case http.MethodDelete:
		_, err = tx.ExecContext(r.Context(), "DELETE FROM asset_read_status WHERE user_id=? AND "+column+"=?", user, id)
		if err == nil && kind == "book" {
			_, err = tx.ExecContext(r.Context(), "UPDATE books SET reading_started=0, current_page=0 WHERE id=? AND user_id=?", id, user)
			started = false
		}
	default:
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	var currentPage int
	var totalPages *int
	if err == nil && kind == "book" {
		err = tx.QueryRowContext(r.Context(), "SELECT current_page,total_pages FROM books WHERE id=? AND user_id=?", id, user).Scan(&currentPage, &totalPages)
	}
	if err != nil || tx.Commit() != nil {
		sendJobResponse(w, 500, nil, "Could not save read status")
		return
	}
	sendJobResponse(w, 200, map[string]any{"completed": completed, "started": started, "currentPage": currentPage, "totalPages": totalPages, "firstCompletion": first, "id": id}, "")
}
