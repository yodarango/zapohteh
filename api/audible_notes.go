package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"zapohteh/internal/models"
)

type audibleNote struct {
	ID             int64     `json:"id"`
	UserID         uint      `json:"userId"`
	AudibleID      int64     `json:"audibleId"`
	Body           string    `json:"body"`
	Color          string    `json:"color"`
	Comment        string    `json:"comment"`
	IsPrivate      bool      `json:"isPrivate"`
	CreatedAt      time.Time `json:"createdAt"`
	UpdatedAt      time.Time `json:"updatedAt"`
	AuthorUsername string    `json:"authorUsername"`
	AuthorAvatar   string    `json:"authorAvatar"`
}

// AudibleNotesHandler keeps audible notes private to the audible owner.
func AudibleNotesHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	audibleID, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || audibleID <= 0 {
		sendJobResponse(w, 404, nil, "Audible not found")
		return
	}
	user := libraryUser(r)
	var found int64
	err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT id FROM audibles WHERE id=? AND user_id=?`, audibleID, user).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		sendJobResponse(w, 404, nil, "Audible not found")
		return
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load audible")
		return
	}

	if r.Method == http.MethodGet {
		rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT n.id, n.user_id, n.audible_id, n.body, n.color, n.comment_text, n.is_private, n.created_at, n.updated_at, u.username, COALESCE(u.avatar, '')
			FROM audible_notes n JOIN users u ON u.id=n.user_id WHERE n.user_id=? AND n.audible_id=? ORDER BY n.updated_at DESC, n.id DESC`, user, audibleID)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load notes")
			return
		}
		defer rows.Close()
		notes := []audibleNote{}
		for rows.Next() {
			var note audibleNote
			if err := rows.Scan(&note.ID, &note.UserID, &note.AudibleID, &note.Body, &note.Color, &note.Comment, &note.IsPrivate, &note.CreatedAt, &note.UpdatedAt, &note.AuthorUsername, &note.AuthorAvatar); err != nil {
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
			contextText, webSearch := audibleNoteContext(r.Context(), user, audibleID)
			corrected := autoCorrectNote(r.Context(), contextText, webSearch, int(noteID), *input.Body)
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
		if err := tx.QueryRowContext(r.Context(), `SELECT id FROM audible_notes WHERE id=? AND user_id=? AND audible_id=? FOR UPDATE`, noteID, user, audibleID).Scan(&lockedID); err != nil {
			sendJobResponse(w, 404, nil, "Note or audible not found")
			return
		}
	}
	var result sql.Result
	if r.Method == http.MethodDelete {
		result, err = tx.ExecContext(r.Context(), `DELETE FROM audible_notes WHERE id=? AND user_id=? AND audible_id=?`, noteID, user, audibleID)
	} else {
		if r.Method == http.MethodPost {
			result, err = tx.ExecContext(r.Context(), `INSERT INTO audible_notes (user_id, audible_id, body, color, comment_text, is_private) VALUES (?, ?, COALESCE(?, ''), COALESCE(?, ''), COALESCE(?, ''), COALESCE(?, 0))`, user, audibleID, input.Body, input.Color, input.Comment, input.IsPrivate)
		} else {
			result, err = tx.ExecContext(r.Context(), `UPDATE audible_notes SET body=COALESCE(?, body), color=COALESCE(?, color), comment_text=COALESCE(?, comment_text), is_private=COALESCE(?, is_private) WHERE id=? AND user_id=? AND audible_id=?`, input.Body, input.Color, input.Comment, input.IsPrivate, noteID, user, audibleID)
		}
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save note")
		return
	}
	count, err := result.RowsAffected()
	if err != nil || count == 0 {
		sendJobResponse(w, 404, nil, "Note or audible not found")
		return
	}
	if r.Method == http.MethodPost {
		noteID, err = result.LastInsertId()
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not read saved note")
			return
		}
	}
	if err = tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not save note")
		return
	}
	if r.Method == http.MethodPost {
		var note audibleNote
		err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT n.id, n.user_id, n.audible_id, n.body, n.color, n.comment_text, n.is_private, n.created_at, n.updated_at, u.username, COALESCE(u.avatar, '') FROM audible_notes n JOIN users u ON u.id=n.user_id WHERE n.id=? AND n.user_id=? AND n.audible_id=?`, noteID, user, audibleID).Scan(&note.ID, &note.UserID, &note.AudibleID, &note.Body, &note.Color, &note.Comment, &note.IsPrivate, &note.CreatedAt, &note.UpdatedAt, &note.AuthorUsername, &note.AuthorAvatar)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not read saved note")
			return
		}
		sendJobResponse(w, 200, note, "")
		return
	}
	sendJobResponse(w, 200, map[string]int64{"id": noteID}, "")
}
