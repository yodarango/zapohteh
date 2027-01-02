package models

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"fmt"
	"zapohteh/internal/db"
	"zapohteh/internal/garden"
)

func IsVirtualSource(source string) bool {
	return source == CourseSourceDoc || source == CourseSourceWeb
}

func ValidVirtualMaterialType(materialType string) bool {
	switch materialType {
	case "book", "article", "essay", "blog":
		return true
	}
	return false
}

func VirtualMaterialTypeByID(id int) (string, error) {
	var materialType sql.NullString
	err := ModelsRepo.DB.Conn.QueryRow(`SELECT material_type FROM courses WHERE id = ?`, id).Scan(&materialType)
	return materialType.String, err
}

func CourseSourceByID(id int) (string, error) {
	var source string
	err := ModelsRepo.DB.Conn.QueryRow(`SELECT source FROM courses WHERE id = ?`, id).Scan(&source)
	return source, err
}

// The older AI endpoint can regenerate AI courses, but cannot take over a Virtual's title.
func ReserveAICourseTitle(userID uint, title string) error {
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.Exec(`INSERT INTO courses (user_id, title, source) VALUES (?, ?, 'ai')`, userID, title)
	if err != nil && !db.IsDuplicateKey(err) {
		return err
	}
	var source string
	var id int64
	if err := tx.QueryRow(`SELECT id, source FROM courses WHERE user_id = ? AND title = ? FOR UPDATE`, userID, title).Scan(&id, &source); err != nil {
		return err
	}
	if source != CourseSourceAI {
		return fmt.Errorf("a Virtual with this title already exists; please choose another title")
	}
	if _, err := garden.EnsureNumeric(context.Background(), tx, int64(userID), "zapohteh", "lesson", id); err != nil {
		return err
	}
	return tx.Commit()
}

func ContentRevision(content, bibliography string) string {
	return fmt.Sprintf("v1-%x", sha256.Sum256([]byte(fmt.Sprintf("%d:%s%s", len(content), content, bibliography))))
}

type VirtualCheckpoint struct {
	Revision  string `json:"revision"`
	WordIndex int    `json:"wordIndex"`
	WordCount int    `json:"wordCount"`
}

func (r *Research) checkpointPercent(checkpoint VirtualCheckpoint) int {
	if checkpoint.Revision == "" || checkpoint.WordIndex < 0 || checkpoint.WordCount <= checkpoint.WordIndex {
		return 0
	}
	content, err := r.ReadContent()
	if err != nil {
		return 0
	}
	bibliography, err := r.ReadBibliography()
	if err != nil || ContentRevision(content, bibliography) != checkpoint.Revision {
		return 0
	}
	return int(float64(checkpoint.WordIndex+1) * 100 / float64(checkpoint.WordCount))
}

func GetVirtualCheckpoint(userID uint, courseID int) (*VirtualCheckpoint, error) {
	var checkpoint VirtualCheckpoint
	err := ModelsRepo.DB.Conn.QueryRow(`SELECT revision, word_index, word_count FROM virtual_checkpoints WHERE user_id = ? AND course_id = ?`, userID, courseID).
		Scan(&checkpoint.Revision, &checkpoint.WordIndex, &checkpoint.WordCount)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return &checkpoint, err
}

func SaveVirtualCheckpoint(userID uint, courseID int, checkpoint VirtualCheckpoint) error {
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	_, err = tx.Exec(`INSERT IGNORE INTO virtual_start_dates (user_id,course_id,started_at)
		SELECT ?,?,CURRENT_TIMESTAMP(6) FROM DUAL WHERE NOT EXISTS (SELECT 1 FROM virtual_checkpoints WHERE user_id=? AND course_id=?)`, userID, courseID, userID, courseID)
	if err != nil {
		return err
	}
	_, err = tx.Exec(`INSERT INTO virtual_checkpoints (user_id, course_id, revision, word_index, word_count)
		VALUES (?, ?, ?, ?, ?)
		ON DUPLICATE KEY UPDATE revision = VALUES(revision), word_index = VALUES(word_index),
		word_count = VALUES(word_count), updated_at = CURRENT_TIMESTAMP`, userID, courseID, checkpoint.Revision, checkpoint.WordIndex, checkpoint.WordCount)
	if err != nil {
		return err
	}
	return tx.Commit()
}

// GetVirtualReadingPosition returns the saved 1-based page number for a Virtual,
// or 0 when the user has not saved a position yet.
func GetVirtualReadingPosition(userID uint, courseID int) (int, error) {
	var page int
	err := ModelsRepo.DB.Conn.QueryRow(`SELECT page_number FROM virtual_reading_positions WHERE user_id = ? AND course_id = ?`, userID, courseID).Scan(&page)
	if err == sql.ErrNoRows {
		return 0, nil
	}
	return page, err
}

// SaveVirtualReadingPosition records the user's last-read page for a Virtual.
func SaveVirtualReadingPosition(userID uint, courseID int, pageNumber int) error {
	if pageNumber <= 0 {
		return nil
	}
	_, err := ModelsRepo.DB.Conn.Exec(`INSERT INTO virtual_reading_positions (user_id, course_id, page_number)
		VALUES (?, ?, ?)
		ON DUPLICATE KEY UPDATE page_number = VALUES(page_number), updated_at = CURRENT_TIMESTAMP`, userID, courseID, pageNumber)
	return err
}
