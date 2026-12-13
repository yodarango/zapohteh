package api

import (
	"database/sql"
	"errors"
	"net/http"
	"strconv"
)

// BookProgressHandler stores the page numbers for the owner's physical edition.
// Reaching the final page does not complete the book: the status button does that.
func BookProgressHandler(w http.ResponseWriter, r *http.Request) {
	var input struct {
		CurrentPage *int `json:"currentPage"`
		TotalPages  *int `json:"totalPages"`
	}
	if !libraryJSONLimit(w, r, &input, 4096) {
		return
	}
	if input.CurrentPage == nil || *input.CurrentPage < 0 || *input.CurrentPage > 1000000 || input.TotalPages == nil || *input.TotalPages < 1 || *input.TotalPages > 1000000 || *input.CurrentPage > *input.TotalPages {
		sendJobResponse(w, 400, nil, "Enter a total from 1 to 1,000,000 and a current page between 0 and the total")
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	user := libraryUser(r)
	tx, err := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save reading progress")
		return
	}
	defer tx.Rollback()
	var started bool
	err = tx.QueryRowContext(r.Context(), "SELECT reading_started FROM books WHERE id=? AND user_id=? AND review_required=0 FOR UPDATE", id, user).Scan(&started)
	if errors.Is(err, sql.ErrNoRows) {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	if err == nil {
		started = started || *input.CurrentPage > 0
		_, err = tx.ExecContext(r.Context(), "UPDATE books SET current_page=?, total_pages=?, reading_started=? WHERE id=? AND user_id=?", *input.CurrentPage, *input.TotalPages, started, id, user)
	}
	var completed bool
	if err == nil {
		err = tx.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM asset_read_status WHERE user_id=? AND book_id=?)", user, id).Scan(&completed)
	}
	if err != nil || tx.Commit() != nil {
		sendJobResponse(w, 500, nil, "Could not save reading progress")
		return
	}
	sendJobResponse(w, 200, map[string]any{"id": id, "started": started, "completed": completed, "currentPage": *input.CurrentPage, "totalPages": *input.TotalPages}, "")
}
