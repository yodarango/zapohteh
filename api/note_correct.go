package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"zapohteh/internal/lib"
	"zapohteh/internal/models"
)

const maxCorrectionNotes = 30
const maxCorrectionNoteRunes = 10000

type noteCorrectRequest struct {
	Kind    string `json:"kind"`
	NoteIDs []int  `json:"noteIds"`
}

// CorrectNoteHandler reviews one or more reader notes against their shared
// source context in a single AI call. The note IDs must all belong to the same
// resource; the resource is derived from the kind: "course", "book" or
// "audible". Only the note owner may trigger the (paid) correction.
func CorrectNoteHandler(w http.ResponseWriter, r *http.Request) {
	user := libraryUser(r)
	if r.Method != http.MethodPost {
		sendJobResponse(w, http.StatusMethodNotAllowed, nil, "Method not allowed")
		return
	}
	var input noteCorrectRequest
	if !libraryJSON(w, r, &input) {
		return
	}
	if len(input.NoteIDs) == 0 || len(input.NoteIDs) > maxCorrectionNotes {
		sendJobResponse(w, 400, nil, "Provide between 1 and 30 note ids")
		return
	}
	seen := make(map[int]bool, len(input.NoteIDs))
	ids := make([]int, 0, len(input.NoteIDs))
	for _, id := range input.NoteIDs {
		if id <= 0 || seen[id] {
			continue
		}
		seen[id] = true
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		sendJobResponse(w, 400, nil, "Provide valid note ids")
		return
	}
	sort.Ints(ids)

	notes, contextText, webSearch, err := loadNotesForCorrection(r.Context(), user, input.Kind, ids)
	if err != nil {
		sendJobResponse(w, 500, nil, err.Error())
		return
	}
	if len(notes) == 0 {
		sendJobResponse(w, 404, nil, "Note not found")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
	defer cancel()
	corrections, err := lib.NewOpenAIService().CorrectNotes(ctx, contextText, notes, webSearch)
	if err != nil {
		sendJobResponse(w, 502, nil, "Could not correct notes with AI: "+err.Error())
		return
	}
	sendJobResponse(w, 200, corrections, "")
}

func loadNotesForCorrection(ctx context.Context, user uint, kind string, ids []int) ([]lib.NoteInput, string, bool, error) {
	switch kind {
	case "book":
		notes, err := loadBookNotesForCorrection(ctx, user, ids)
		if err != nil {
			return nil, "", false, err
		}
		var title, author string
		err = RouterConfig.DB.Conn.QueryRowContext(ctx, `SELECT b.title, COALESCE(b.author, '') FROM books b JOIN book_notes n ON n.book_id=b.id AND n.user_id=b.user_id WHERE n.user_id=? AND n.id=?`, user, ids[0]).Scan(&title, &author)
		if err != nil {
			return nil, "", false, errors.New("could not load book")
		}
		return notes, "Title: " + title + "\nAuthor: " + author, true, nil
	case "audible":
		notes, err := loadAudibleNotesForCorrection(ctx, user, ids)
		if err != nil {
			return nil, "", false, err
		}
		var title, author string
		var narrated sql.NullString
		err = RouterConfig.DB.Conn.QueryRowContext(ctx, `SELECT a.title, COALESCE(a.author, ''), a.narrated_text FROM audibles a JOIN audible_notes n ON n.audible_id=a.id AND n.user_id=a.user_id WHERE n.user_id=? AND n.id=?`, user, ids[0]).Scan(&title, &author, &narrated)
		if err != nil {
			return nil, "", false, errors.New("could not load audible")
		}
		if narrated.Valid && strings.TrimSpace(narrated.String) != "" {
			return notes, "Title: " + title + "\nAuthor: " + author + "\n\n" + narrated.String, false, nil
		}
		return notes, "Title: " + title + "\nAuthor: " + author, true, nil
	case "course":
		return loadCourseNotesForCorrection(ctx, user, ids)
	default:
		return nil, "", false, errors.New("unsupported note kind")
	}
}

func loadBookNotesForCorrection(ctx context.Context, user uint, ids []int) ([]lib.NoteInput, error) {
	return loadNotesByIDs(ctx, user, ids, `SELECT id, body FROM book_notes WHERE user_id=? AND id IN (`+placeholders(len(ids))+`)`)
}

func loadAudibleNotesForCorrection(ctx context.Context, user uint, ids []int) ([]lib.NoteInput, error) {
	return loadNotesByIDs(ctx, user, ids, `SELECT id, body FROM audible_notes WHERE user_id=? AND id IN (`+placeholders(len(ids))+`)`)
}

func loadCourseNotesForCorrection(ctx context.Context, user uint, ids []int) ([]lib.NoteInput, string, bool, error) {
	notes, err := loadNotesByIDs(ctx, user, ids, `SELECT n.id, n.body FROM notes n WHERE n.user_id=? AND n.id IN (`+placeholders(len(ids))+`)`)
	if err != nil {
		return nil, "", false, err
	}
	var title string
	var owner uint
	err = RouterConfig.DB.Conn.QueryRowContext(ctx, `SELECT c.title, c.user_id FROM courses c JOIN notes n ON n.course_id=c.id WHERE n.user_id=? AND n.id=?`, user, ids[0]).Scan(&title, &owner)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, "", false, errors.New("note not found")
		}
		return nil, "", false, err
	}
	research := models.Research{Title: title, UserID: owner}
	content, err := research.ReadContent()
	if err != nil {
		content = "Topic: " + title
	}
	return notes, content, false, nil
}

func placeholders(n int) string {
	return strings.TrimSuffix(strings.Repeat("?,", n), ",")
}

func loadNotesByIDs(ctx context.Context, user uint, ids []int, query string) ([]lib.NoteInput, error) {
	args := make([]any, 0, len(ids)+1)
	args = append(args, user)
	for _, id := range ids {
		args = append(args, id)
	}
	rows, err := RouterConfig.DB.Conn.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var notes []lib.NoteInput
	for rows.Next() {
		var n lib.NoteInput
		if err := rows.Scan(&n.ID, &n.Body); err != nil {
			return nil, err
		}
		if utf8.RuneCountInString(n.Body) > maxCorrectionNoteRunes {
			n.Body = string([]rune(n.Body)[:maxCorrectionNoteRunes])
		}
		notes = append(notes, n)
	}
	return notes, rows.Err()
}
