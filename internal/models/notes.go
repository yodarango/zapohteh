package models

import (
	"context"
	"database/sql"
	"fmt"
	"strconv"
	"time"

	"zapohteh/internal/garden"
)

func lessonNoteIdentity(user uint, id int64) garden.Identity {
	return garden.Identity{UserID: int64(user), App: "zapohteh", SourceType: "lesson_note", SourceKey: strconv.FormatInt(id, 10)}
}

func syncLessonNote(tx *sql.Tx, user uint, id int64) error {
	ctx := context.Background()
	var body, comment string
	if err := tx.QueryRowContext(ctx, `SELECT body, comment_text FROM notes WHERE id=? AND user_id=? FOR UPDATE`, id, user).Scan(&body, &comment); err != nil {
		return err
	}
	graphID, err := garden.EnsureSource(ctx, tx, lessonNoteIdentity(user, id))
	if err != nil {
		return err
	}
	if err = garden.SyncField(ctx, tx, int64(user), graphID, "body", body); err != nil {
		return err
	}
	return garden.SyncField(ctx, tx, int64(user), graphID, "comment_text", comment)
}

// Note represents a simple markdown note tied to a user and a course.
type Note struct {
	ID        int       `json:"id"`
	UserID    uint      `json:"userId"`
	CourseID  int       `json:"courseId"`
	Body      string    `json:"body"`
	Color     string    `json:"color"`
	Comment   string    `json:"comment"`
	IsPrivate bool      `json:"isPrivate"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// GetNotesByCourse returns all notes for a user and course title.
func GetNotesByCourse(userId uint, courseTitle string) ([]Note, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return nil, fmt.Errorf("database is not available")
	}
	rows, err := ModelsRepo.DB.Conn.Query(`
		SELECT n.id, n.user_id, n.course_id, n.body, n.color, n.comment_text, n.is_private, n.created_at, n.updated_at
		FROM notes n
		JOIN courses c ON c.id = n.course_id
		WHERE n.user_id = ? AND c.title = ?
		ORDER BY n.updated_at DESC
	`, userId, courseTitle)
	if err != nil {
		return nil, fmt.Errorf("failed to load notes: %w", err)
	}
	defer rows.Close()

	var notes []Note
	for rows.Next() {
		var n Note
		if err := rows.Scan(&n.ID, &n.UserID, &n.CourseID, &n.Body, &n.Color, &n.Comment, &n.IsPrivate, &n.CreatedAt, &n.UpdatedAt); err != nil {
			return nil, fmt.Errorf("failed to scan note: %w", err)
		}
		notes = append(notes, n)
	}
	return notes, nil
}

// CreateNote inserts a new note.
func CreateNote(userId uint, courseTitle string, note Note) (int, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return 0, fmt.Errorf("database is not available")
	}
	courseId, err := GetCourseID(userId, courseTitle)
	if err != nil {
		return 0, err
	}
	return CreateNoteForCourse(userId, courseId, note)
}

// CreateNoteForCourse inserts a new note against a known course id. Unlike
// CreateNote it never creates the course row, so it is safe for collaborators
// writing notes on someone else's course.
func CreateNoteForCourse(userId uint, courseId int, note Note) (int, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return 0, fmt.Errorf("database is not available")
	}
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	res, err := tx.Exec(`
		INSERT INTO notes (user_id, course_id, body, color, comment_text, is_private)
		VALUES (?, ?, ?, ?, ?, ?)
	`, userId, courseId, note.Body, note.Color, note.Comment, note.IsPrivate)
	if err != nil {
		return 0, fmt.Errorf("failed to create note: %w", err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return 0, fmt.Errorf("failed to get note id: %w", err)
	}
	if err = syncLessonNote(tx, userId, id); err != nil {
		return 0, err
	}
	if err = tx.Commit(); err != nil {
		return 0, err
	}
	return int(id), nil
}

// NoteUpdate contains fields to update; omitted fields are left unchanged.
type NoteUpdate struct {
	Body      *string `json:"body"`
	Color     *string `json:"color"`
	Comment   *string `json:"comment"`
	IsPrivate *bool   `json:"isPrivate"`
}

// UpdateNote updates an existing note owned by the user.
func UpdateNote(userId uint, noteID int, note NoteUpdate) error {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return fmt.Errorf("database is not available")
	}
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var locked int64
	if err := tx.QueryRow(`SELECT id FROM notes WHERE id=? AND user_id=? FOR UPDATE`, noteID, userId).Scan(&locked); err != nil {
		return fmt.Errorf("note not found or not owned by user")
	}
	res, err := tx.Exec(`
		UPDATE notes SET body = COALESCE(?, body), color = COALESCE(?, color), comment_text = COALESCE(?, comment_text), is_private = COALESCE(?, is_private)
		WHERE id = ? AND user_id = ?
	`, note.Body, note.Color, note.Comment, note.IsPrivate, noteID, userId)
	if err != nil {
		return fmt.Errorf("failed to update note: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("failed to check note update: %w", err)
	}
	if affected == 0 {
		return fmt.Errorf("note not found or not owned by user")
	}
	if err := syncLessonNote(tx, userId, int64(noteID)); err != nil {
		return err
	}
	return tx.Commit()
}

// DeleteNote removes a note owned by the user.
func DeleteNote(userId uint, noteID int) error {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return fmt.Errorf("database is not available")
	}
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var locked int64
	if err := tx.QueryRow(`SELECT id FROM notes WHERE id=? AND user_id=? FOR UPDATE`, noteID, userId).Scan(&locked); err != nil {
		return fmt.Errorf("note not found or not owned by user")
	}
	if err := garden.RetireSource(context.Background(), tx, lessonNoteIdentity(userId, int64(noteID))); err != nil {
		return err
	}
	res, err := tx.Exec(`
		DELETE FROM notes WHERE id = ? AND user_id = ?
	`, noteID, userId)
	if err != nil {
		return fmt.Errorf("failed to delete note: %w", err)
	}
	affected, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("failed to check note deletion: %w", err)
	}
	if affected == 0 {
		return fmt.Errorf("note not found or not owned by user")
	}
	return tx.Commit()
}
