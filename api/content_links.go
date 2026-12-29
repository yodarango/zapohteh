package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"

	"zapohteh/internal/models"
)

type contentLinkOption struct {
	ID    int64  `json:"id"`
	Kind  string `json:"kind"`
	Title string `json:"title"`
}
type contentLinks struct {
	Book    *int64 `json:"book"`
	Course  *int64 `json:"course"`
	Virtual *int64 `json:"virtual"`
	Audible *int64 `json:"audible"`
}

// ContentLinkGroupsHandler returns only the caller's linked items for card navigation.
func ContentLinkGroupsHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `
		SELECT b.id,b.title,c.id,c.title,v.id,v.title,a.id,a.title
		FROM content_links l
		LEFT JOIN books b ON b.id=l.book_id AND b.user_id=l.user_id AND b.review_required=0
		LEFT JOIN courses c ON c.id=l.course_id AND c.user_id=l.user_id AND c.review_required=0 AND c.source NOT IN ('doc','web')
		LEFT JOIN courses v ON v.id=l.virtual_id AND v.user_id=l.user_id AND v.review_required=0 AND v.source IN ('doc','web')
		LEFT JOIN audibles a ON a.id=l.audible_id AND a.user_id=l.user_id
		WHERE l.user_id=?`, libraryUser(r))
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load linked content")
		return
	}
	defer rows.Close()
	groups := [][]contentLinkOption{}
	for rows.Next() {
		var ids [4]sql.NullInt64
		var titles [4]sql.NullString
		if err := rows.Scan(&ids[0], &titles[0], &ids[1], &titles[1], &ids[2], &titles[2], &ids[3], &titles[3]); err != nil {
			sendJobResponse(w, 500, nil, "Could not load linked content")
			return
		}
		group := []contentLinkOption{}
		for i, kind := range []string{"book", "course", "virtual", "audible"} {
			if ids[i].Valid && titles[i].Valid {
				group = append(group, contentLinkOption{ID: ids[i].Int64, Kind: kind, Title: titles[i].String})
			}
		}
		if len(group) > 0 {
			groups = append(groups, group)
		}
	}
	if rows.Err() != nil {
		sendJobResponse(w, 500, nil, "Could not load linked content")
		return
	}
	sendJobResponse(w, 200, groups, "")
}

// audibleLinkedFormats returns the book, course, and virtual items linked to
// each audible in audibleIDs, keyed by audible id. The audible itself is
// intentionally omitted so card links show only the other formats.
func audibleLinkedFormats(r *http.Request, audibleIDs []int64) (map[int64][]contentLinkOption, error) {
	out := make(map[int64][]contentLinkOption, len(audibleIDs))
	if len(audibleIDs) == 0 {
		return out, nil
	}
	args := make([]any, 0, len(audibleIDs)+1)
	args = append(args, libraryUser(r))
	for _, id := range audibleIDs {
		args = append(args, id)
	}
	rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT l.audible_id, b.id, b.title, c.id, c.title, v.id, v.title
		FROM content_links l
		LEFT JOIN books b ON b.id=l.book_id AND b.user_id=l.user_id AND b.review_required=0
		LEFT JOIN courses c ON c.id=l.course_id AND c.user_id=l.user_id AND c.review_required=0 AND c.source NOT IN ('doc','web')
		LEFT JOIN courses v ON v.id=l.virtual_id AND v.user_id=l.user_id AND v.review_required=0 AND v.source IN ('doc','web')
		WHERE l.user_id=? AND l.audible_id IN (`+libraryPlaceholders(len(audibleIDs))+`)`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var audibleID int64
		var ids [3]sql.NullInt64
		var titles [3]sql.NullString
		if err := rows.Scan(&audibleID, &ids[0], &titles[0], &ids[1], &titles[1], &ids[2], &titles[2]); err != nil {
			return nil, err
		}
		options := []contentLinkOption{}
		for i, kind := range []string{"book", "course", "virtual"} {
			if ids[i].Valid && titles[i].Valid {
				options = append(options, contentLinkOption{ID: ids[i].Int64, Kind: kind, Title: titles[i].String})
			}
		}
		if len(options) > 0 {
			out[audibleID] = options
		}
	}
	return out, rows.Err()
}

func linkColumn(kind string) string {
	switch kind {
	case "book":
		return "book_id"
	case "course":
		return "course_id"
	case "virtual":
		return "virtual_id"
	case "audible":
		return "audible_id"
	}
	return ""
}

func ContentLinksHandler(w http.ResponseWriter, r *http.Request) {
	user := libraryUser(r)
	kind := r.PathValue("kind")
	column := linkColumn(kind)
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if (kind == "course" || kind == "virtual") && r.URL.Query().Get("byTitle") == "1" {
		owner, resolved, _, err := models.ResolveCourseAccess(user, r.PathValue("id"))
		if err != nil || owner != user {
			sendJobResponse(w, 404, nil, "Content not found")
			return
		}
		id = int64(resolved)
	}
	if column == "" || id <= 0 {
		sendJobResponse(w, 404, nil, "Content not found")
		return
	}
	conn := RouterConfig.DB.Conn
	queries := map[string]string{
		"book":    "SELECT id,title FROM books WHERE user_id=? AND review_required=0 ORDER BY title",
		"course":  "SELECT id,title FROM courses WHERE user_id=? AND review_required=0 AND source NOT IN ('doc','web') ORDER BY title",
		"virtual": "SELECT id,title FROM courses WHERE user_id=? AND review_required=0 AND source IN ('doc','web') ORDER BY title",
		"audible": "SELECT id,title FROM audibles WHERE user_id=? ORDER BY title",
	}
	options := []contentLinkOption{}
	found := false
	valid := map[string]map[int64]bool{}
	for _, k := range []string{"book", "course", "virtual", "audible"} {
		valid[k] = map[int64]bool{}
		rows, err := conn.QueryContext(r.Context(), queries[k], user)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load content")
			return
		}
		for rows.Next() {
			var option contentLinkOption
			option.Kind = k
			if err = rows.Scan(&option.ID, &option.Title); err != nil {
				break
			}
			valid[k][option.ID] = true
			options = append(options, option)
			if k == kind && option.ID == id {
				found = true
			}
		}
		if err == nil {
			err = rows.Err()
		}
		rows.Close()
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load content")
			return
		}
	}
	if !found {
		sendJobResponse(w, 404, nil, "Content not found")
		return
	}
	var links contentLinks
	err := conn.QueryRowContext(r.Context(), "SELECT book_id,course_id,virtual_id,audible_id FROM content_links WHERE user_id=? AND "+column+"=?", user, id).Scan(&links.Book, &links.Course, &links.Virtual, &links.Audible)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		sendJobResponse(w, 500, nil, "Could not load links")
		return
	}
	if r.Method == http.MethodGet {
		sendJobResponse(w, 200, map[string]any{"links": links, "options": options}, "")
		return
	}
	var input contentLinks
	if !libraryJSON(w, r, &input) {
		return
	}
	values := map[string]*int64{"book": input.Book, "course": input.Course, "virtual": input.Virtual, "audible": input.Audible}
	values[kind] = &id
	for k, value := range values {
		if value != nil && !valid[k][*value] {
			sendJobResponse(w, 400, nil, "Selected content is unavailable")
			return
		}
	}
	tx, err := conn.BeginTx(r.Context(), nil)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save links")
		return
	}
	defer tx.Rollback()
	var groupID int64
	err = tx.QueryRowContext(r.Context(), "SELECT id FROM content_links WHERE user_id=? AND "+column+"=? FOR UPDATE", user, id).Scan(&groupID)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		sendJobResponse(w, 500, nil, "Could not save links")
		return
	}
	for k, value := range values {
		if value == nil || k == kind {
			continue
		}
		var other int64
		err = tx.QueryRowContext(r.Context(), "SELECT id FROM content_links WHERE "+linkColumn(k)+"=? FOR UPDATE", *value).Scan(&other)
		if err == nil && other != groupID {
			sendJobResponse(w, 409, nil, "Selected content already belongs to another linked group")
			return
		}
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			sendJobResponse(w, 500, nil, "Could not save links")
			return
		}
	}
	if groupID == 0 {
		_, err = tx.ExecContext(r.Context(), "INSERT INTO content_links (user_id,book_id,course_id,virtual_id,audible_id) VALUES (?,?,?,?,?)", user, values["book"], values["course"], values["virtual"], values["audible"])
	} else {
		_, err = tx.ExecContext(r.Context(), "UPDATE content_links SET book_id=?,course_id=?,virtual_id=?,audible_id=? WHERE id=? AND user_id=?", values["book"], values["course"], values["virtual"], values["audible"], groupID, user)
	}
	if err != nil {
		sendJobResponse(w, 409, nil, "Could not save links; content may already be linked")
		return
	}
	if err = models.ReconcileLinkedStatus(r.Context(), tx, user, kind, id); err != nil {
		sendJobResponse(w, 500, nil, "Could not synchronize linked content")
		return
	}
	targets, err := models.LinkedStatusTargets(r.Context(), tx, user, kind, id)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load linked content")
		return
	}
	if tx.Commit() != nil {
		sendJobResponse(w, 500, nil, "Could not save links")
		return
	}
	sendJobResponse(w, 200, map[string]any{"targets": targets}, "")
}
