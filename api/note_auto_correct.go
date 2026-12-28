package api

import (
	"context"
	"database/sql"
	"log"
	"strings"
	"time"
	"unicode/utf8"

	"zapohteh/internal/lib"
	"zapohteh/internal/models"
)

// autoCorrectNote sends a single reader note to the AI for correction against
// the given source context and returns the corrected text. It reuses the same
// query as the former manual "Correct all" action. Correction is best-effort:
// empty notes, an unconfigured API key, or an AI failure all return the original
// text so a note is never lost to an outage.
func autoCorrectNote(ctx context.Context, contextText string, webSearch bool, id int, body string) string {
	if strings.TrimSpace(body) == "" {
		return body
	}
	service := lib.NewOpenAIService()
	if service.APIKey == "" {
		return body
	}
	if utf8.RuneCountInString(body) > maxCorrectionNoteRunes {
		body = string([]rune(body)[:maxCorrectionNoteRunes])
	}
	timeoutCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	corrections, err := service.CorrectNotes(timeoutCtx, contextText, []lib.NoteInput{{ID: id, Body: body}}, webSearch)
	if err != nil {
		log.Printf("note auto-correction failed for note %d: %v", id, err)
		return body
	}
	if len(corrections) > 0 && strings.TrimSpace(corrections[0].CorrectedBody) != "" {
		return corrections[0].CorrectedBody
	}
	return body
}

// courseNoteContext returns the full research content used to verify a course or
// Virtual note. It is shared with the original manual correction path.
func courseNoteContext(ctx context.Context, courseID int) string {
	var title string
	var owner uint
	if err := RouterConfig.DB.Conn.QueryRowContext(ctx, `SELECT title, user_id FROM courses WHERE id=?`, courseID).Scan(&title, &owner); err != nil {
		return ""
	}
	research := models.Research{Title: title, UserID: owner}
	content, err := research.ReadContent()
	if err != nil {
		return "Topic: " + title
	}
	return content
}

// courseNoteContextByNoteID resolves the course for an existing course note and
// returns its research content.
func courseNoteContextByNoteID(ctx context.Context, user uint, noteID int) string {
	var courseID int
	if err := RouterConfig.DB.Conn.QueryRowContext(ctx, `SELECT course_id FROM notes WHERE id=? AND user_id=?`, noteID, user).Scan(&courseID); err != nil {
		return ""
	}
	return courseNoteContext(ctx, courseID)
}

// bookNoteContext returns the book identity used to verify a book note. Books
// carry no stored body text, so callers enable web search alongside it.
func bookNoteContext(ctx context.Context, user uint, bookID int64) string {
	var title, author string
	if err := RouterConfig.DB.Conn.QueryRowContext(ctx, `SELECT title, COALESCE(author, '') FROM books WHERE id=? AND user_id=?`, bookID, user).Scan(&title, &author); err != nil {
		return ""
	}
	return "Title: " + title + "\nAuthor: " + author
}

// audibleNoteContext returns the audible identity and, when present, the full
// narration text used to verify an audible note. The bool reports whether web
// search should be enabled (true when no narration text is stored).
func audibleNoteContext(ctx context.Context, user uint, audibleID int64) (string, bool) {
	var title, author string
	var narrated sql.NullString
	if err := RouterConfig.DB.Conn.QueryRowContext(ctx, `SELECT title, COALESCE(author, ''), narrated_text FROM audibles WHERE id=? AND user_id=?`, audibleID, user).Scan(&title, &author, &narrated); err != nil {
		return "", true
	}
	if narrated.Valid && strings.TrimSpace(narrated.String) != "" {
		return "Title: " + title + "\nAuthor: " + author + "\n\n" + narrated.String, false
	}
	return "Title: " + title + "\nAuthor: " + author, true
}

// excerptNoteContext returns the book identity plus the quoted excerpt text used
// to verify a note written about an excerpt.
func excerptNoteContext(ctx context.Context, user uint, bookID int64, excerptText string) string {
	contextText := bookNoteContext(ctx, user, bookID)
	if strings.TrimSpace(excerptText) != "" {
		contextText = contextText + "\n\nExcerpt:\n" + excerptText
	}
	return contextText
}

// highlightNoteContext returns the research content plus the highlighted passage
// used to verify a note attached to a course highlight.
func highlightNoteContext(ctx context.Context, courseID int, quote string) string {
	contextText := courseNoteContext(ctx, courseID)
	if strings.TrimSpace(quote) != "" {
		if contextText == "" {
			contextText = "Highlighted passage:\n" + quote
		} else {
			contextText += "\n\nHighlighted passage:\n" + quote
		}
	}
	return contextText
}
