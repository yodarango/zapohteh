package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"strconv"

	"zapohteh/internal/models"
)

type bookProgressResult struct {
	Started         bool                        `json:"started"`
	Completed       bool                        `json:"completed"`
	FirstCompletion bool                        `json:"firstCompletion"`
	Targets         []models.LinkedStatusTarget `json:"targets,omitempty"`
}

// saveBookProgress keeps page numbers and linked completion changes in one transaction.
func saveBookProgress(ctx context.Context, tx *sql.Tx, user uint, id int64, currentPage int, totalPages *int) (bookProgressResult, error) {
	var result bookProgressResult
	var previousPage int
	var previousTotal sql.NullInt64
	err := tx.QueryRowContext(ctx, `SELECT current_page, total_pages, reading_started,
		EXISTS(SELECT 1 FROM asset_read_status WHERE user_id=? AND book_id=?)
		FROM books WHERE id=? AND user_id=? AND review_required=0 FOR UPDATE`, user, id, id, user).
		Scan(&previousPage, &previousTotal, &result.Started, &result.Completed)
	if err != nil {
		return result, err
	}
	totalChanged := previousTotal.Valid != (totalPages != nil) || (previousTotal.Valid && totalPages != nil && previousTotal.Int64 != int64(*totalPages))
	pageChanged := previousPage != currentPage
	changed := pageChanged || totalChanged
	finished := totalPages != nil && currentPage == *totalPages
	if changed && (pageChanged || currentPage > 0) {
		result.Started = true
	}
	if changed && finished != result.Completed {
		result.Targets, err = models.LinkedStatusTargets(ctx, tx, user, "book", id)
		if err != nil {
			return result, err
		}
		result.FirstCompletion, err = models.SetLinkedCompletion(ctx, tx, user, result.Targets, finished, models.LinkedStatusTarget{Kind: "book", ID: id})
		if err != nil {
			return result, err
		}
		result.Completed = finished
		result.Started = true
	}
	// SetLinkedCompletion resets pages when clearing status, so restore the user's selection.
	_, err = tx.ExecContext(ctx, "UPDATE books SET current_page=?, total_pages=?, started_at=CASE WHEN ? AND NOT reading_started THEN COALESCE(started_at,CURRENT_TIMESTAMP(6)) ELSE started_at END, reading_started=? WHERE id=? AND user_id=?", currentPage, totalPages, result.Started, result.Started, id, user)
	return result, err
}

// BookProgressHandler stores page numbers and synchronizes reading status.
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
	tx, err := libraryTransaction(r)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save reading progress")
		return
	}
	defer tx.Rollback()
	progress, err := saveBookProgress(r.Context(), tx, user, id, *input.CurrentPage, input.TotalPages)
	if errors.Is(err, sql.ErrNoRows) {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	if err != nil || tx.Commit() != nil {
		sendJobResponse(w, 500, nil, "Could not save reading progress")
		return
	}
	sendJobResponse(w, 200, map[string]any{"id": id, "started": progress.Started, "completed": progress.Completed, "firstCompletion": progress.FirstCompletion, "targets": progress.Targets, "currentPage": *input.CurrentPage, "totalPages": *input.TotalPages}, "")
}
