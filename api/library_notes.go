package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"zapohteh/internal/garden"
	"zapohteh/internal/models"
)

type bookNote struct {
	ID             int64     `json:"id"`
	UserID         uint      `json:"userId"`
	BookID         int64     `json:"bookId"`
	Body           string    `json:"body"`
	Color          string    `json:"color"`
	Comment        string    `json:"comment"`
	IsPrivate      bool      `json:"isPrivate"`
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
		rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT n.id, n.user_id, n.book_id, n.body, n.color, n.comment_text, n.is_private, n.created_at, n.updated_at, u.username, COALESCE(u.avatar, '')
			FROM book_notes n JOIN users u ON u.id=n.user_id WHERE n.user_id=? AND n.book_id=? AND (n.is_private=0 OR ?=1) ORDER BY n.updated_at DESC, n.id DESC`, user, bookID, !models.IsVicarious(r.Context()))
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load notes")
			return
		}
		defer rows.Close()
		notes := []bookNote{}
		for rows.Next() {
			var note bookNote
			if err := rows.Scan(&note.ID, &note.UserID, &note.BookID, &note.Body, &note.Color, &note.Comment, &note.IsPrivate, &note.CreatedAt, &note.UpdatedAt, &note.AuthorUsername, &note.AuthorAvatar); err != nil {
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
	// Decode and auto-correct the body before opening the transaction so the AI
	// call never holds a row lock.
	var input models.NoteUpdate
	if r.Method != http.MethodDelete {
		if !libraryJSON(w, r, &input) {
			return
		}
		if (input.Color != nil && utf8.RuneCountInString(*input.Color) > 255) || (input.Comment != nil && utf8.RuneCountInString(*input.Comment) > 10000) {
			sendJobResponse(w, 400, nil, "Note color or comment is too long")
			return
		}
		if input.Body != nil && strings.TrimSpace(*input.Body) != "" {
			corrected := autoCorrectNote(r.Context(), bookNoteContext(r.Context(), user, bookID), true, int(noteID), *input.Body)
			input.Body = &corrected
		}
	}
	tx, err := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save note")
		return
	}
	defer tx.Rollback()
	if r.Method != http.MethodPost {
		var lockedID int64
		if err := tx.QueryRowContext(r.Context(), `SELECT id FROM book_notes WHERE id=? AND user_id=? AND book_id=? FOR UPDATE`, noteID, user, bookID).Scan(&lockedID); err != nil {
			sendJobResponse(w, 404, nil, "Note or book not found")
			return
		}
	}
	identity := func(id int64) garden.Identity {
		return garden.Identity{UserID: int64(user), App: "zapohteh", SourceType: "book_note", SourceKey: strconv.FormatInt(id, 10)}
	}
	var result sql.Result
	if r.Method == http.MethodDelete {
		if err = garden.RetireSource(r.Context(), tx, identity(noteID)); err == nil {
			result, err = tx.ExecContext(r.Context(), `DELETE FROM book_notes WHERE id=? AND user_id=? AND book_id=?`, noteID, user, bookID)
		}
	} else {
		if r.Method == http.MethodPost {
			result, err = tx.ExecContext(r.Context(), `INSERT INTO book_notes (user_id, book_id, body, color, comment_text, is_private) SELECT user_id, id, COALESCE(?, ''), COALESCE(?, ''), COALESCE(?, ''), COALESCE(?, 0) FROM books WHERE id=? AND user_id=? AND review_required=0`, input.Body, input.Color, input.Comment, input.IsPrivate, bookID, user)
		} else {
			result, err = tx.ExecContext(r.Context(), `UPDATE book_notes SET body=COALESCE(?, body), color=COALESCE(?, color), comment_text=COALESCE(?, comment_text), is_private=COALESCE(?, is_private) WHERE id=? AND user_id=? AND book_id=?`, input.Body, input.Color, input.Comment, input.IsPrivate, noteID, user, bookID)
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
	}
	if r.Method != http.MethodDelete {
		var body, comment string
		if err = tx.QueryRowContext(r.Context(), `SELECT body, comment_text FROM book_notes WHERE id=? AND user_id=? FOR UPDATE`, noteID, user).Scan(&body, &comment); err == nil {
			var graphID int64
			graphID, err = garden.EnsureSource(r.Context(), tx, identity(noteID))
			if err == nil {
				err = garden.SyncField(r.Context(), tx, int64(user), graphID, "body", body)
			}
			if err == nil {
				err = garden.SyncField(r.Context(), tx, int64(user), graphID, "comment_text", comment)
			}
		}
		if err != nil {
			sendJobResponse(w, 400, nil, "Reference unavailable or note could not be saved")
			return
		}
	}
	if err = tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not save note")
		return
	}
	if r.Method == http.MethodPost {
		var note bookNote
		err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT n.id, n.user_id, n.book_id, n.body, n.color, n.comment_text, n.is_private, n.created_at, n.updated_at, u.username, COALESCE(u.avatar, '') FROM book_notes n JOIN users u ON u.id=n.user_id WHERE n.id=? AND n.user_id=? AND n.book_id=?`, noteID, user, bookID).Scan(&note.ID, &note.UserID, &note.BookID, &note.Body, &note.Color, &note.Comment, &note.IsPrivate, &note.CreatedAt, &note.UpdatedAt, &note.AuthorUsername, &note.AuthorAvatar)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not read saved note")
			return
		}
		sendJobResponse(w, 200, note, "")
		return
	}
	sendJobResponse(w, 200, map[string]int64{"id": noteID}, "")
}
