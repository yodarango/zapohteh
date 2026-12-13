package models

import (
	"database/sql"
	"fmt"
	"regexp"
	"strings"
)

/**************************************************************************************
* Subject represents a topic area that a course can be attached to.
**************************************************************************************/
type Subject struct {
	ID          int    `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Color       string `json:"color"`
	ParentID    *int   `json:"parentId"`
}

var colorPattern = regexp.MustCompile(`^(#([0-9A-Fa-f]{3}){1,2}|rgb\([^)]+\)|rgba\([^)]+\)|cmyk\([^)]+\)|hsl\([^)]+\)|hsla\([^)]+\))$`)

/**************************************************************************************
* Validate checks that the subject has a name and a supported color format.
**************************************************************************************/
func (s *Subject) Validate() error {
	if strings.TrimSpace(s.Name) == "" {
		return fmt.Errorf("subject name is required")
	}
	if strings.TrimSpace(s.Color) == "" {
		return fmt.Errorf("subject color is required")
	}
	if !colorPattern.MatchString(strings.TrimSpace(s.Color)) {
		return fmt.Errorf("color must be in hex, rgb, cmyk, or hsl format")
	}
	return nil
}

/**************************************************************************************
* Create persists a new subject for a user to the database.
**************************************************************************************/
func (s *Subject) Create(userId uint) error {
	if err := s.Validate(); err != nil {
		return err
	}
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return fmt.Errorf("database is not available")
	}
	tx, err := subjectTransaction(userId)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = s.validateParent(tx, userId); err != nil {
		return err
	}
	_, err = tx.Exec(
		"INSERT INTO subjects (user_id, name, description, color, parent_id) VALUES (?, ?, ?, ?, ?)",
		userId,
		strings.TrimSpace(s.Name),
		strings.TrimSpace(s.Description),
		strings.TrimSpace(s.Color),
		s.ParentID,
	)
	if err != nil {
		return err
	}
	return tx.Commit()
}

func subjectTransaction(userID uint) (*sql.Tx, error) {
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return nil, err
	}
	var id uint
	if err = tx.QueryRow("SELECT id FROM users WHERE id=? FOR UPDATE", userID).Scan(&id); err != nil {
		tx.Rollback()
		return nil, err
	}
	return tx, nil
}

func (s *Subject) validateParent(tx *sql.Tx, userID uint) error {
	if s.ParentID == nil {
		return nil
	}
	parent := *s.ParentID
	seen := map[int]bool{}
	for {
		if parent <= 0 || parent == s.ID || seen[parent] {
			return fmt.Errorf("a subject cannot be nested inside itself or its descendants")
		}
		seen[parent] = true
		var next sql.NullInt64
		if err := tx.QueryRow("SELECT parent_id FROM subjects WHERE id=? AND user_id=?", parent, userID).Scan(&next); err != nil {
			return fmt.Errorf("parent subject is unavailable")
		}
		if !next.Valid {
			return nil
		}
		parent = int(next.Int64)
	}
}

/**************************************************************************************
* ListSubjects returns every subject belonging to a user.
**************************************************************************************/
func ListSubjects(userId uint) ([]Subject, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return []Subject{}, nil
	}
	rows, err := ModelsRepo.DB.Conn.Query(
		"SELECT id, name, COALESCE(description, ''), color, parent_id FROM subjects WHERE user_id = ? ORDER BY name",
		userId,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	subjects := []Subject{}
	for rows.Next() {
		var s Subject
		if err := rows.Scan(&s.ID, &s.Name, &s.Description, &s.Color, &s.ParentID); err != nil {
			return nil, err
		}
		subjects = append(subjects, s)
	}
	return subjects, rows.Err()
}

/**************************************************************************************
* Update modifies an existing subject that belongs to the authenticated user.
**************************************************************************************/
func (s *Subject) Update(userId uint) error {
	if err := s.Validate(); err != nil {
		return err
	}
	if s.ID == 0 {
		return fmt.Errorf("subject id is required")
	}
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return fmt.Errorf("database is not available")
	}
	tx, err := subjectTransaction(userId)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var found int
	if err = tx.QueryRow("SELECT id FROM subjects WHERE id=? AND user_id=?", s.ID, userId).Scan(&found); err != nil {
		return fmt.Errorf("subject not found or not authorized")
	}
	if err = s.validateParent(tx, userId); err != nil {
		return err
	}
	_, err = tx.Exec(
		"UPDATE subjects SET name = ?, description = ?, color = ?, parent_id = ? WHERE id = ? AND user_id = ?",
		strings.TrimSpace(s.Name),
		strings.TrimSpace(s.Description),
		strings.TrimSpace(s.Color),
		s.ParentID,
		s.ID,
		userId,
	)
	if err != nil {
		return err
	}
	return tx.Commit()
}

/**************************************************************************************
* Delete removes a subject that belongs to the authenticated user.
**************************************************************************************/
func (s *Subject) Delete(userId uint) error {
	if s.ID == 0 {
		return fmt.Errorf("subject id is required")
	}
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return fmt.Errorf("database is not available")
	}
	tx, err := subjectTransaction(userId)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var children int
	if err = tx.QueryRow("SELECT COUNT(*) FROM subjects WHERE parent_id=? AND user_id=?", s.ID, userId).Scan(&children); err != nil {
		return err
	}
	if children > 0 {
		return fmt.Errorf("move or delete subsubjects first")
	}
	if _, err = tx.Exec(`UPDATE audibles a SET subject_id=(SELECT MIN(m.subject_id) FROM audible_subject_memberships m WHERE m.user_id=a.user_id AND m.audible_id=a.id AND m.subject_id<>?) WHERE a.user_id=? AND a.subject_id=?`, s.ID, userId, s.ID); err != nil {
		return err
	}
	result, err := tx.Exec(
		"DELETE FROM subjects WHERE id = ? AND user_id = ?",
		s.ID,
		userId,
	)
	if err != nil {
		return err
	}
	rows, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if rows == 0 {
		return fmt.Errorf("subject not found or not authorized")
	}
	return tx.Commit()
}
