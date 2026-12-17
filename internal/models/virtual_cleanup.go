package models

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"zapohteh/internal/utils"
)

const cleanedVirtualContentFile = "cleaned-content.md"

// ReplaceVirtualContent atomically installs one document without parsing chapter headings.
// Chapter rows remain inactive, and a private backup keeps the original content.
func (r *Research) ReplaceVirtualContent(jobID, content string) error {
	if strings.TrimSpace(content) == "" {
		return fmt.Errorf("cleanup returned empty content")
	}
	original, err := r.ReadContent()
	if err != nil {
		return err
	}
	contentRoot, err := filepath.Abs(utils.ContentDir())
	if err != nil {
		return err
	}
	backupRoot := strings.TrimSpace(os.Getenv("VIRTUAL_CLEANUP_BACKUP_DIR"))
	if backupRoot == "" {
		backupRoot = filepath.Join(filepath.Dir(contentRoot), ".virtual-cleanup-backups")
	}
	backupRoot, err = filepath.Abs(backupRoot)
	if err != nil {
		return err
	}
	rel, err := filepath.Rel(contentRoot, backupRoot)
	if err != nil || rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator))) {
		return fmt.Errorf("VIRTUAL_CLEANUP_BACKUP_DIR must be outside CONTENT_DIR")
	}
	backup := filepath.Join(backupRoot, jobID)
	if err := os.MkdirAll(backup, 0700); err != nil {
		return err
	}
	if err := os.WriteFile(filepath.Join(backup, "content.original.md"), []byte(original), 0600); err != nil {
		return err
	}
	id, _, _, exists, err := r.storedDocument()
	if err != nil {
		return err
	}
	if !exists {
		migrated, err := MigrateLegacyCourse(r.UserID, r.Title, true)
		if err != nil {
			return err
		}
		if !migrated {
			return fmt.Errorf("course document not found")
		}
	}
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var documentID int
	if err := tx.QueryRow("SELECT course_id FROM course_documents WHERE course_id=? FOR UPDATE", id).Scan(&documentID); err != nil {
		return fmt.Errorf("course document not found: %w", err)
	}
	if _, err := tx.Exec("UPDATE course_documents SET cleaned_content=? WHERE course_id=?", content, id); err != nil {
		return err
	}
	if _, err := tx.Exec("UPDATE courses SET text_cleaned=TRUE WHERE id=?", id); err != nil {
		return err
	}
	return tx.Commit()
}
