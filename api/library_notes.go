package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"time"
	"unicode/utf8"

	"zapohteh/internal/models"
)

type bookNote struct {
	ID             int64     `json:"id"`
	UserID         uint      `json:"userId"`
	BookID         int64     `json:"bookId"`
	Body           string    `json:"body"`
	Color          string    `json:"color"`
	Comment        string    `json:"comment"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`
	AuthorUsername string    `json:"authorUsername"`
	AuthorAvatar   string    `json:"authorAvatar"`
}

// LibraryBookNotesHandler keeps book notes private to the book owner.
func LibraryBookNotesHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	bookID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || bookID <= 0 {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	user := libraryUser(r)
	var reviewRequired bool
	err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT review_required FROM books WHERE id=? AND user_id=?`, bookID, user).Scan(&reviewRequired)
	if errors.Is(err, sql.ErrNoRows) {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load book")
		return
	}
	if reviewRequired {
		sendJobResponse(w, 403, nil, "Mark this book as reviewed before adding notes")
		return
	}
	if r.Method == http.MethodGet {
		rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT n.id, n.user_id, n.book_id, n.body, n.color, n.comment_text, n.created_at, n.updated_at, u.username, COALESCE(u.avatar, '')
			FROM book_notes n JOIN users u ON u.id=n.user_id WHERE n.user_id=? AND n.book_id=? ORDER BY n.updated_at DESC, n.id DESC`, user, bookID)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load notes")
			return
		}
		defer rows.Close()
		notes := []bookNote{}
		for rows.Next() {
			var note bookNote
			if err := rows.Scan(&note.ID, &note.UserID, &note.BookID, &note.Body, &note.Color, &note.Comment, &note.CreatedAt, &note.UpdatedAt, &note.AuthorUsername, &note.AuthorAvatar); err != nil {
				sendJobResponse(w, 500, nil, "Could not read notes")
				return
			}
			notes = append(notes, note)
		}
		if rows.Err() != nil {
			sendJobResponse(w, 500, nil, "Could not read notes")
			return
		}
		sendJobResponse(w, 200, notes, "")
		return
	}

	var noteID int64
	if r.Method != http.MethodPost {
		var err error
		noteID, err = strconv.ParseInt(r.PathValue("noteId"), 10, 64)
		if err != nil || noteID <= 0 {
			sendJobResponse(w, 404, nil, "Note not found")
			return
		}
	}
	var result sql.Result
	if r.Method == http.MethodDelete {
		result, err = RouterConfig.DB.Conn.ExecContext(r.Context(), `DELETE FROM book_notes WHERE id=? AND user_id=? AND book_id=?`, noteID, user, bookID)
	} else {
		var input models.NoteUpdate
		if !libraryJSON(w, r, &input) {
			return
		}
		if (input.Color != nil && utf8.RuneCountInString(*input.Color) > 255) || (input.Comment != nil && utf8.RuneCountInString(*input.Comment) > 10000) {
			sendJobResponse(w, 400, nil, "Note color or comment is too long")
			return
		}
		if r.Method == http.MethodPost {
			result, err = RouterConfig.DB.Conn.ExecContext(r.Context(), `INSERT INTO book_notes (user_id, book_id, body, color, comment_text) SELECT user_id, id, COALESCE(?, ''), COALESCE(?, ''), COALESCE(?, '') FROM books WHERE id=? AND user_id=? AND review_required=0`, input.Body, input.Color, input.Comment, bookID, user)
		} else {
			result, err = RouterConfig.DB.Conn.ExecContext(r.Context(), `UPDATE book_notes SET body=COALESCE(?, body), color=COALESCE(?, color), comment_text=COALESCE(?, comment_text) WHERE id=? AND user_id=? AND book_id=?`, input.Body, input.Color, input.Comment, noteID, user, bookID)
		}
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save note")
		return
	}
	count, err := result.RowsAffected()
	if err != nil || count == 0 {
		sendJobResponse(w, 404, nil, "Note or book not found")
		return
	}
	if r.Method == http.MethodPost {
		noteID, err = result.LastInsertId()
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not read saved note")
			return
		}
		var note bookNote
		err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT n.id, n.user_id, n.book_id, n.body, n.color, n.comment_text, n.created_at, n.updated_at, u.username, COALESCE(u.avatar, '') FROM book_notes n JOIN users u ON u.id=n.user_id WHERE n.id=? AND n.user_id=? AND n.book_id=?`, noteID, user, bookID).Scan(&note.ID, &note.UserID, &note.BookID, &note.Body, &note.Color, &note.Comment, &note.CreatedAt, &note.UpdatedAt, &note.AuthorUsername, &note.AuthorAvatar)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not read saved note")
			return
		}
		sendJobResponse(w, 200, note, "")
		return
	}
	sendJobResponse(w, 200, map[string]int64{"id": noteID}, "")
}
