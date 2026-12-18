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
const maxAutoBookSubjects = 3

type subjectQuerier interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

func bookSubjectIDs(ctx context.Context, q subjectQuerier, user uint, bookID int64) ([]int, error) {
	rows, err := q.QueryContext(ctx, `SELECT subject_id FROM book_subject_memberships WHERE user_id=? AND book_id=? ORDER BY subject_id`, user, bookID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []int{}
	for rows.Next() {
		var id int
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

func bookSubjectBranches(ctx context.Context, q subjectQuerier, user uint) ([]lib.SubjectBranch, error) {
	rows, err := q.QueryContext(ctx, `SELECT id,parent_id,name,COALESCE(description,'') FROM subjects WHERE user_id=? ORDER BY name,id`, user)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	branches := []lib.SubjectBranch{}
	for rows.Next() {
		var branch lib.SubjectBranch
		if err := rows.Scan(&branch.ID, &branch.ParentID, &branch.Name, &branch.Description); err != nil {
			return nil, err
		}
		branches = append(branches, branch)
	}
	return branches, rows.Err()
}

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
	var title, author, description, isbn, date string
	err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT title,author,description,isbn,publication_date FROM books WHERE id=? AND user_id=? AND review_required=0`, id, user).Scan(&title, &author, &description, &isbn, &date)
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
	branches, err := bookSubjectBranches(ctx, RouterConfig.DB.Conn, user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load subjects")
		return
	}
	existing, err := bookSubjectIDs(ctx, RouterConfig.DB.Conn, user, id)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load book subjects")
		return
	}
	ids, err := lib.NewOpenAIService().SelectBookSubjects(ctx, fmt.Sprintf("Book title: %s\nAuthor: %s\nDescription: %s\nISBN: %s\nPublication date: %s", title, author, description, isbn, date), branches, existing, maxAutoBookSubjects)
	if err != nil {
		sendJobResponse(w, 502, nil, "Book saved, but automatic subject selection failed")
		return
	}
	tx, err := libraryTransaction(r)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save suggested subjects")
		return
	}
	defer tx.Rollback()
	// The hierarchy or manual selections may have changed during the AI call.
	branches, err = bookSubjectBranches(ctx, tx, user)
	if err == nil {
		existing, err = bookSubjectIDs(ctx, tx, user, id)
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save suggested subjects")
		return
	}
	ids = lib.ValidBookSubjectLeaves(branches, existing, ids, maxAutoBookSubjects)
	for _, subjectID := range ids {
		_, err = tx.ExecContext(ctx, `INSERT IGNORE INTO book_subject_memberships(user_id,book_id,subject_id) SELECT b.user_id,b.id,s.id FROM books b JOIN subjects s ON s.user_id=b.user_id WHERE b.id=? AND b.user_id=? AND s.id=?`, id, user, subjectID)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not save suggested subjects")
			return
		}
	}
	if len(ids) > 0 {
		allSubjects, subjectErr := models.MetadataSubjects(ctx, tx, user, "book", id)
		if subjectErr == nil {
			subjectErr = models.SyncLinkedMetadata(ctx, tx, &models.FileUndo{}, user, "book", id, models.MetadataChanges{Subjects: &allSubjects})
		}
		if subjectErr != nil {
			sendJobResponse(w, 500, nil, "Could not synchronize suggested subjects")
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
