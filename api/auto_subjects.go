package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"zapohteh/internal/lib"
	"zapohteh/internal/models"
)

const maxAutoSubjects = 5

// classifySubjects queries only siblings at each level and returns leaf IDs.
func classifySubjects(ctx context.Context, user uint, item string) ([]int, error) {
	subjects, err := models.ListSubjects(user)
	if err != nil {
		return nil, err
	}
	branches := make([]lib.SubjectBranch, 0, len(subjects))
	for _, s := range subjects {
		description := []rune(s.Description)
		if len(description) > 300 {
			description = description[:300]
		}
		branches = append(branches, lib.SubjectBranch{ID: s.ID, ParentID: s.ParentID, Name: s.Name, Description: string(description)})
	}
	service := lib.NewOpenAIService()
	return lib.SelectSubjectLeaves(branches, maxAutoSubjects, func(path string, options []lib.SubjectCandidate, limit int) ([]int, error) {
		return service.SelectSubjectCandidates(ctx, item, path, options, limit)
	})
}

// AutoBookSubjectsHandler runs independently after a book has been saved.
func AutoBookSubjectsHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	user := libraryUser(r)
	var title, author, date string
	err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT title,author,publication_date FROM books WHERE id=? AND user_id=?`, id, user).Scan(&title, &author, &date)
	if errors.Is(err, sql.ErrNoRows) {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load book")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	defer cancel()
	ids, err := classifySubjects(ctx, user, fmt.Sprintf("Book title: %s\nAuthor: %s\nPublication date: %s", title, author, date))
	if err != nil {
		sendJobResponse(w, 502, nil, "Book saved, but automatic subject selection failed")
		return
	}
	tx, err := RouterConfig.DB.Conn.BeginTx(ctx, nil)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save suggested subjects")
		return
	}
	defer tx.Rollback()
	for _, subjectID := range ids {
		_, err = tx.ExecContext(ctx, `INSERT IGNORE INTO book_subject_memberships(user_id,book_id,subject_id) SELECT b.user_id,b.id,s.id FROM books b JOIN subjects s ON s.user_id=b.user_id WHERE b.id=? AND b.user_id=? AND s.id=?`, id, user, subjectID)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not save suggested subjects")
			return
		}
	}
	if err := tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not save suggested subjects")
		return
	}
	sendJobResponse(w, 200, map[string]any{"subjectIds": ids}, "")
}

func lessonClassificationDetails(research models.Research, input courseJobInput) string {
	contextText := input.Input
	if input.Source != "ai" {
		contextText = research.SourceContent
	}
	runes := []rune(contextText)
	if len(runes) > 6000 {
		contextText = string(runes[:6000])
	}
	return fmt.Sprintf("Type: %s\nTitle: %s\nContext: %s\nChapters: %s", input.Source, research.Title, contextText, strings.Join(research.Chapters, ", "))
}
