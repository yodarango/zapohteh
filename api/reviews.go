package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"math"
	"net/http"
	"strconv"

	"zapohteh/internal/models"
)

// Reviews are personal: an accepted collaborator can rate a shared lesson, but
// never read or overwrite another user's rating. Numeric FKs survive renaming.
func ContentReviewHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user := libraryUser(r)
	kind := r.PathValue("kind")
	if kind != "book" && kind != "course" && kind != "virtual" && kind != "audible" {
		sendJobResponse(w, 400, nil, "Unknown content type")
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	// Lesson readers still use title-based routes; resolve them once to the same
	// stable database ID used by catalog cards and the review foreign key.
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
	var rating float64
	firstCompletion := false
	if r.Method == http.MethodPut {
		var input struct {
			Rating *float64 `json:"rating"`
		}
		r.Body = http.MaxBytesReader(w, r.Body, 1024)
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		if decoder.Decode(&input) != nil || decoder.Decode(new(any)) != io.EOF || input.Rating == nil {
			sendJobResponse(w, 400, nil, "Send a numeric rating from 1.0 to 5.0 in increments of 0.1")
			return
		}
		rating = *input.Rating
		if math.IsNaN(rating) || math.IsInf(rating, 0) || rating < 1 || rating > 5 || math.Abs(rating*10-math.Round(rating*10)) > 1e-9 {
			sendJobResponse(w, 400, nil, "Rating must be from 1.0 to 5.0 in increments of 0.1")
			return
		}
		rating = math.Round(rating*10) / 10
	}
	tx, err := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load rating")
		return
	}
	defer tx.Rollback()
	column := "course_id"
	var found int64
	if kind == "book" {
		column = "book_id"
		err = tx.QueryRowContext(r.Context(), "SELECT id FROM books WHERE id=? AND user_id=? AND review_required=0 FOR SHARE", id, user).Scan(&found)
	} else if kind == "audible" {
		column = "audible_id"
		err = tx.QueryRowContext(r.Context(), "SELECT id FROM audibles WHERE id=? AND user_id=? FOR SHARE", id, user).Scan(&found)
	} else {
		sourceCondition := "c.source NOT IN ('doc','web')"
		if kind == "virtual" {
			sourceCondition = "c.source IN ('doc','web')"
		}
		err = tx.QueryRowContext(r.Context(), `SELECT c.id FROM courses c WHERE c.id=? AND `+sourceCondition+` AND (c.user_id=? OR EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id=c.id AND cc.user_id=? AND cc.status='accepted')) FOR SHARE`, id, user, user).Scan(&found)
	}
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			sendJobResponse(w, 404, nil, "Content not found")
		} else {
			sendJobResponse(w, 500, nil, "Could not verify content access")
		}
		return
	}
	if r.Method == http.MethodGet {
		err = tx.QueryRowContext(r.Context(), "SELECT rating FROM content_reviews WHERE user_id=? AND "+column+"=?", user, id).Scan(&rating)
		if errors.Is(err, sql.ErrNoRows) {
			sendJobResponse(w, 200, map[string]any{"rating": nil}, "")
			return
		}
	} else if r.Method == http.MethodDelete {
		_, err = tx.ExecContext(r.Context(), "DELETE FROM content_reviews WHERE user_id=? AND "+column+"=?", user, id)
	} else {
		_, err = tx.ExecContext(r.Context(), "INSERT INTO content_reviews (user_id,"+column+",rating) VALUES (?,?,?) ON DUPLICATE KEY UPDATE rating=VALUES(rating), updated_at=CURRENT_TIMESTAMP(6)", user, id, rating)
		if err == nil && kind == "course" {
			var result sql.Result
			result, err = tx.ExecContext(r.Context(), "INSERT IGNORE INTO asset_read_status (user_id,course_id) VALUES (?,?)", user, id)
			if err == nil {
				var count int64
				count, err = result.RowsAffected()
				firstCompletion = count == 1
			}
			if err == nil {
				_, err = tx.ExecContext(r.Context(), "INSERT IGNORE INTO lesson_completions (user_id,course_id) VALUES (?,?)", user, id)
			}
		}
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save rating")
		return
	}
	if err = tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not save rating")
		return
	}
	if r.Method == http.MethodDelete {
		sendJobResponse(w, 200, map[string]any{"rating": nil}, "")
		return
	}
	sendJobResponse(w, 200, map[string]any{"rating": rating, "completed": r.Method == http.MethodPut && kind == "course", "firstCompletion": firstCompletion, "id": id}, "")
}
