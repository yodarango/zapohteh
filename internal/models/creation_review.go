package models

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
)

// creationReviewLocked checks the common ID and title based mutation routes.
// Review and queue routes are intentionally exempt so an owner can recover.
func creationReviewLocked(r *http.Request, user uint) (bool, error) {
	path := r.URL.Path
	if strings.HasPrefix(path, "/api/creation-") || path == "/api/course-jobs" || strings.HasPrefix(path, "/api/virtual-cleanup/callback") {
		return false, nil
	}
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return false, fmt.Errorf("database unavailable")
	}
	db := ModelsRepo.DB.Conn
	query := r.URL.Query()
	for _, key := range []string{"topic", "course", "name"} {
		if title := strings.TrimSpace(query.Get(key)); title != "" {
			var count int
			if err := db.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM courses c WHERE c.title=? AND c.review_required=1 AND (c.user_id=? OR EXISTS (SELECT 1 FROM course_collaborators x WHERE x.course_id=c.id AND x.user_id=? AND x.status='accepted'))`, title, user, user).Scan(&count); err != nil {
				return false, err
			}
			if count > 0 {
				return true, nil
			}
		}
	}
	if strings.HasPrefix(path, "/api/courses/") {
		title := r.PathValue("id")
		var count int
		if err := db.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM courses WHERE user_id=? AND title=? AND review_required=1`, user, title).Scan(&count); err != nil {
			return false, err
		}
		if count > 0 {
			return true, nil
		}
	}
	if (strings.HasPrefix(path, "/api/completion/") || strings.HasPrefix(path, "/api/reviews/") || strings.HasPrefix(path, "/api/content-links/")) && (r.PathValue("kind") == "course" || r.PathValue("kind") == "virtual") {
		value := r.PathValue("id")
		var count int
		var err error
		if query.Get("byTitle") == "1" {
			err = db.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM courses c WHERE c.title=? AND c.review_required=1 AND (c.user_id=? OR EXISTS (SELECT 1 FROM course_collaborators x WHERE x.course_id=c.id AND x.user_id=? AND x.status='accepted'))`, value, user, user).Scan(&count)
		} else if id, e := strconv.ParseInt(value, 10, 64); e == nil {
			err = db.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM courses c WHERE c.id=? AND c.review_required=1 AND (c.user_id=? OR EXISTS (SELECT 1 FROM course_collaborators x WHERE x.course_id=c.id AND x.user_id=? AND x.status='accepted'))`, id, user, user).Scan(&count)
		}
		if err != nil {
			return false, err
		}
		if count > 0 {
			return true, nil
		}
	}
	if strings.HasPrefix(path, "/api/lesson-files/") || strings.HasPrefix(path, "/api/notes/") || strings.HasPrefix(path, "/api/course-highlights/") {
		var statement string
		switch {
		case strings.HasPrefix(path, "/api/lesson-files/"):
			statement = `SELECT COUNT(*) FROM lesson_files f JOIN courses c ON c.id=f.course_id WHERE f.id=? AND c.review_required=1 AND (c.user_id=? OR EXISTS (SELECT 1 FROM course_collaborators x WHERE x.course_id=c.id AND x.user_id=? AND x.status='accepted'))`
		case strings.HasPrefix(path, "/api/notes/"):
			statement = `SELECT COUNT(*) FROM notes n JOIN courses c ON c.id=n.course_id WHERE n.id=? AND c.review_required=1 AND (c.user_id=? OR EXISTS (SELECT 1 FROM course_collaborators x WHERE x.course_id=c.id AND x.user_id=? AND x.status='accepted'))`
		default:
			statement = `SELECT COUNT(*) FROM course_highlights h JOIN courses c ON c.id=h.course_id WHERE h.id=? AND c.review_required=1 AND (c.user_id=? OR EXISTS (SELECT 1 FROM course_collaborators x WHERE x.course_id=c.id AND x.user_id=? AND x.status='accepted'))`
		}
		var count int
		if err := db.QueryRowContext(r.Context(), statement, r.PathValue("id"), user, user).Scan(&count); err != nil {
			return false, err
		}
		if count > 0 {
			return true, nil
		}
	}
	if !strings.Contains(strings.ToLower(r.Header.Get("Content-Type")), "application/json") || r.Body == nil {
		return false, nil
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, 1<<20+1))
	if err != nil {
		return false, err
	}
	r.Body = io.NopCloser(io.MultiReader(bytes.NewReader(data), r.Body))
	if len(data) > 1<<20 {
		return false, nil
	}
	var body map[string]json.RawMessage
	if json.Unmarshal(data, &body) != nil {
		return false, nil
	}
	for _, key := range []string{"topic", "course", "courseTitle"} {
		var title string
		if json.Unmarshal(body[key], &title) != nil || title == "" {
			continue
		}
		var count int
		if err = db.QueryRowContext(r.Context(), `SELECT COUNT(*) FROM courses c WHERE c.title=? AND c.review_required=1 AND (c.user_id=? OR EXISTS (SELECT 1 FROM course_collaborators x WHERE x.course_id=c.id AND x.user_id=? AND x.status='accepted'))`, title, user, user).Scan(&count); err != nil {
			return false, err
		}
		if count > 0 {
			return true, nil
		}
	}
	return false, nil
}
