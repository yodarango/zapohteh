package api

import (
	"net/http"
	"strings"
	"unicode/utf8"

	"zapohteh/internal/garden"
	"zapohteh/internal/models"
	"zapohteh/internal/utils"
)

type globalSearchResult struct {
	ID      int64  `json:"id"`
	Title   string `json:"title"`
	Source  string `json:"source"`
	BookID  int64  `json:"bookId,omitempty"`
	Chapter string `json:"chapter,omitempty"`
	Snippet string `json:"snippet"`
}

type titleSearchResult struct {
	ID     int64  `json:"id"`
	Type   string `json:"type"`
	Title  string `json:"title"`
	Ref    string `json:"ref,omitempty"`
	Source string `json:"source"`
	Author string `json:"author"`
}

// GlobalSearchHandler only returns the caller's content in currently accessible materials.
func GlobalSearchHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	term := strings.TrimSpace(r.URL.Query().Get("q"))
	if term == "" || !utf8.ValidString(term) || utf8.RuneCountInString(term) > 200 {
		sendJobResponse(w, http.StatusBadRequest, nil, "Enter a search term of up to 200 characters")
		return
	}
	user := libraryUser(r)
	var query string
	var args []any
	privateNote, privateHighlight, privateExcerpt := "", "", ""
	if models.IsVicarious(r.Context()) {
		privateNote = " AND n.is_private=0"
		privateHighlight = " AND ch.is_private=0"
		privateExcerpt = " AND e.is_private=0"
	}
	access := `(c.user_id = ? OR EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id = c.id AND cc.user_id = ? AND cc.status = 'accepted'))`
	switch r.URL.Query().Get("kind") {
	case "notes":
		query = `SELECT id, title, source, book_id, '', snippet FROM (
			SELECT n.id, c.title, c.source, 0 AS book_id, n.body AS snippet, n.updated_at
			FROM notes n JOIN courses c ON c.id=n.course_id
			WHERE n.user_id=? AND ` + access + ` AND LOCATE(LOWER(?), LOWER(n.body)) > 0` + privateNote + `
			UNION ALL
			SELECT n.id, b.title, '' AS source, b.id AS book_id, n.body AS snippet, n.updated_at
			FROM book_notes n JOIN books b ON b.id=n.book_id AND b.user_id=n.user_id
			WHERE n.user_id=? AND b.review_required=0 AND LOCATE(LOWER(?), LOWER(n.body)) > 0` + privateNote + `
		) AS matches ORDER BY updated_at DESC, id DESC LIMIT 6`
		args = []any{user, user, user, term, user, term}
	case "highlights":
		query = `SELECT ch.id, c.title, c.source, 0, ch.chapter,
			CASE WHEN LOCATE(LOWER(?), LOWER(ch.text)) > 0 THEN ch.text ELSE COALESCE(ch.note,'') END
			FROM course_highlights ch JOIN courses c ON c.id=ch.course_id
			JOIN highlights h ON h.id=ch.highlight_id AND h.user_id=ch.user_id
			WHERE ch.user_id=? AND ` + access + ` AND (LOCATE(LOWER(?), LOWER(ch.text)) > 0 OR LOCATE(LOWER(?), LOWER(COALESCE(ch.note,''))) > 0)` + privateHighlight + `
			ORDER BY ch.updated_at DESC, ch.id DESC LIMIT 6`
		args = []any{term, user, user, user, term, term}
	case "quotes":
		query = `SELECT e.id, b.title, '', b.id, e.page_reference, SUBSTRING(e.content, GREATEST(1, LOCATE(LOWER(?), LOWER(e.content)) - 80), 240)
			FROM book_excerpts e JOIN books b ON b.id=e.book_id AND b.user_id=e.user_id
			WHERE e.user_id=? AND LOCATE(LOWER(?), LOWER(e.content)) > 0` + privateExcerpt + ` ORDER BY e.updated_at DESC, e.id DESC LIMIT 6`
		args = []any{term, user, term}
	case "titles":
		results := []titleSearchResult{}
		needle := strings.ToLower(term)

		// Courses and Virtuals — titles and authors only, never body content.
		courseRows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT title, source, COALESCE(author,'') FROM courses WHERE user_id=? AND review_required=0`, user)
		if err != nil {
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not search your content")
			return
		}
		for courseRows.Next() {
			var title, source, author string
			if err := courseRows.Scan(&title, &source, &author); err != nil {
				courseRows.Close()
				sendJobResponse(w, http.StatusInternalServerError, nil, "Could not read search results")
				return
			}
			if !strings.Contains(strings.ToLower(title), needle) && !strings.Contains(strings.ToLower(author), needle) {
				continue
			}
			kind := "course"
			display := title
			if models.IsVirtualSource(source) {
				kind = "virtual"
				display = utils.ImportedTitleCase(title)
			} else {
				display = utils.ToTitleCase(title)
			}
			results = append(results, titleSearchResult{Type: kind, Title: display, Ref: title, Source: source, Author: author})
		}
		if err := courseRows.Err(); err != nil {
			courseRows.Close()
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not read search results")
			return
		}
		courseRows.Close()

		// Books — titles and authors only.
		bookRows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT id, title, COALESCE(author,'') FROM books WHERE user_id=? AND review_required=0`, user)
		if err != nil {
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not search your content")
			return
		}
		for bookRows.Next() {
			var id int64
			var title, author string
			if err := bookRows.Scan(&id, &title, &author); err != nil {
				bookRows.Close()
				sendJobResponse(w, http.StatusInternalServerError, nil, "Could not read search results")
				return
			}
			if !strings.Contains(strings.ToLower(title), needle) && !strings.Contains(strings.ToLower(author), needle) {
				continue
			}
			results = append(results, titleSearchResult{ID: id, Type: "book", Title: title, Author: author})
		}
		if err := bookRows.Err(); err != nil {
			bookRows.Close()
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not read search results")
			return
		}
		bookRows.Close()

		// Audibles — titles and authors only.
		audibleRows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT id, title, COALESCE(author,'') FROM audibles WHERE user_id=?`, user)
		if err != nil {
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not search your content")
			return
		}
		for audibleRows.Next() {
			var id int64
			var title, author string
			if err := audibleRows.Scan(&id, &title, &author); err != nil {
				audibleRows.Close()
				sendJobResponse(w, http.StatusInternalServerError, nil, "Could not read search results")
				return
			}
			if !strings.Contains(strings.ToLower(title), needle) && !strings.Contains(strings.ToLower(author), needle) {
				continue
			}
			results = append(results, titleSearchResult{ID: id, Type: "audible", Title: title, Author: author})
		}
		if err := audibleRows.Err(); err != nil {
			audibleRows.Close()
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not read search results")
			return
		}
		audibleRows.Close()

		// Garden tags created by this app are searchable by name; tags owned by
		// other apps remain unavailable here for now.
		for _, tag := range garden.Tags() {
			if tag.Group != "library" {
				continue
			}
			if strings.Contains(strings.ToLower(tag.Name), needle) || strings.Contains(strings.ToLower(tag.Description), needle) || strings.Contains(strings.ToLower(tag.Syntax), needle) {
				results = append(results, titleSearchResult{Type: "garden", Title: tag.Name, Source: tag.Group})
			}
		}
		sendJobResponse(w, http.StatusOK, results, "")
		return
	default:
		sendJobResponse(w, http.StatusBadRequest, nil, "Unknown search type")
		return
	}
	rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), query, args...)
	if err != nil {
		sendJobResponse(w, http.StatusInternalServerError, nil, "Could not search your content")
		return
	}
	defer rows.Close()
	results := []globalSearchResult{}
	for rows.Next() {
		var result globalSearchResult
		if err := rows.Scan(&result.ID, &result.Title, &result.Source, &result.BookID, &result.Chapter, &result.Snippet); err != nil {
			sendJobResponse(w, http.StatusInternalServerError, nil, "Could not read search results")
			return
		}
		result.Snippet = searchPreview(garden.RedactMentions(result.Snippet), term)
		results = append(results, result)
	}
	if rows.Err() != nil {
		sendJobResponse(w, http.StatusInternalServerError, nil, "Could not read search results")
		return
	}
	sendJobResponse(w, http.StatusOK, results, "")
}

// Redact before truncation so a preview cannot expose a partial marker.
func searchPreview(text, term string) string {
	runes := []rune(text)
	needle := []rune(strings.ToLower(term))
	folded := []rune(strings.ToLower(text))
	start := 0
	for i := 0; len(needle) > 0 && i+len(needle) <= len(folded); i++ {
		if string(folded[i:i+len(needle)]) == string(needle) {
			start = max(0, i-80)
			break
		}
	}
	if start > len(runes) {
		start = len(runes)
	}
	return string(runes[start:min(start+240, len(runes))])
}
