package models

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"zapohteh/internal/utils"
)

// MetadataChanges contains only fields actually changed by the user. A nil
// pointer leaves that field on linked items untouched.
type MetadataChanges struct {
	Title    *string
	Author   *string
	Subjects *[]int64
}

func MetadataSubjects(ctx context.Context, tx *sql.Tx, user uint, kind string, id int64) ([]int64, error) {
	query := ""
	switch kind {
	case "book":
		query = "SELECT subject_id FROM book_subject_memberships WHERE user_id=? AND book_id=? ORDER BY subject_id"
	case "audible":
		query = "SELECT subject_id FROM audible_subject_memberships WHERE user_id=? AND audible_id=? ORDER BY subject_id"
	case "course", "virtual":
		query = "SELECT cs.subject_id FROM course_subjects cs JOIN subjects s ON s.id=cs.subject_id WHERE s.user_id=? AND cs.course_id=? ORDER BY cs.subject_id"
	default:
		return nil, fmt.Errorf("invalid content kind")
	}
	rows, err := tx.QueryContext(ctx, query, user, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	ids := []int64{}
	for rows.Next() {
		var subject int64
		if err := rows.Scan(&subject); err != nil {
			return nil, err
		}
		ids = append(ids, subject)
	}
	return ids, rows.Err()
}

func SameMetadataSubjects(a, b []int64) bool {
	normalize := func(ids []int64) []int64 {
		set := map[int64]bool{}
		for _, id := range ids {
			set[id] = true
		}
		out := make([]int64, 0, len(set))
		for id := range set {
			out = append(out, id)
		}
		sort.Slice(out, func(i, j int) bool { return out[i] < out[j] })
		return out
	}
	a, b = normalize(a), normalize(b)
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// FileUndo reverses filesystem changes if the surrounding transaction fails.
type FileUndo struct{ actions []func() error }

func (u *FileUndo) Rollback() error {
	var errs []error
	for i := len(u.actions) - 1; i >= 0; i-- {
		if err := u.actions[i](); err != nil {
			errs = append(errs, err)
		}
	}
	u.actions = nil
	return errors.Join(errs...)
}

func (u *FileUndo) move(oldPath, newPath string) error {
	if oldPath == newPath {
		return nil
	}
	info, err := os.Lstat(oldPath)
	if os.IsNotExist(err) {
		if _, destErr := os.Lstat(newPath); destErr == nil {
			return fmt.Errorf("destination already exists: %s", newPath)
		} else if !os.IsNotExist(destErr) {
			return destErr
		}
		return nil
	}
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return fmt.Errorf("cannot rename a symbolic link: %s", oldPath)
	}
	if dest, err := os.Lstat(newPath); err == nil {
		if os.SameFile(info, dest) {
			parent := filepath.Dir(oldPath)
			temporary, err := os.MkdirTemp(parent, ".lesson-rename-")
			if err != nil {
				return err
			}
			if err = os.Remove(temporary); err != nil {
				return err
			}
			if err = os.Rename(oldPath, temporary); err != nil {
				return err
			}
			if err = os.Rename(temporary, newPath); err != nil {
				_ = os.Rename(temporary, oldPath)
				return err
			}
			u.actions = append(u.actions, func() error { return os.Rename(newPath, oldPath) })
			return nil
		}
		return fmt.Errorf("destination already exists: %s", newPath)
	} else if !os.IsNotExist(err) {
		return err
	}
	if err := os.Rename(oldPath, newPath); err != nil {
		return err
	}
	u.actions = append(u.actions, func() error { return os.Rename(newPath, oldPath) })
	return nil
}

func (u *FileUndo) rewriteMarkdown(folder, oldPath, newPath string) error {
	if _, err := os.Stat(folder); os.IsNotExist(err) {
		return nil
	} else if err != nil {
		return err
	}
	return filepath.WalkDir(folder, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".md") {
			return nil
		}
		if entry.Type()&os.ModeSymlink != 0 {
			return fmt.Errorf("cannot rewrite symbolic link: %s", path)
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		updated := strings.ReplaceAll(string(data), oldPath, newPath)
		if updated == string(data) {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		u.actions = append(u.actions, func() error { return os.WriteFile(path, data, info.Mode().Perm()) })
		return os.WriteFile(path, []byte(updated), info.Mode().Perm())
	})
}

// RenameLessonInTx updates title-dependent database and file references before
// commit. Callers must roll back files if this transaction does not commit.
func RenameLessonInTx(ctx context.Context, tx *sql.Tx, undo *FileUndo, user uint, id int64, oldTitle, newTitle string) error {
	if oldTitle == newTitle {
		return nil
	}
	if newTitle == "" || strings.EqualFold(newTitle, imagesDirName) || utils.SanitizeFilename(newTitle) != newTitle {
		return fmt.Errorf("linked course and Virtual titles must use letters, numbers, spaces, hyphens or underscores and fit within 100 bytes")
	}
	rows, err := tx.QueryContext(ctx, "SELECT title FROM courses WHERE user_id=? AND id<>?", user, id)
	if err != nil {
		return err
	}
	for rows.Next() {
		var title string
		if err = rows.Scan(&title); err != nil {
			break
		}
		if strings.EqualFold(utils.SanitizeFilename(title), newTitle) {
			err = fmt.Errorf("another course or Virtual already uses this title")
			break
		}
	}
	if err == nil {
		err = rows.Err()
	}
	rows.Close()
	if err != nil {
		return err
	}
	oldEncoded, newEncoded := encodePathSegments(oldTitle), encodePathSegments(newTitle)
	userDir := filepath.Join(utils.ContentDir(), fmt.Sprintf("user_%d", user))
	oldFolder, newFolder := filepath.Join(userDir, utils.SanitizeFilename(oldTitle)), filepath.Join(userDir, newTitle)
	if err = undo.move(oldFolder, newFolder); err != nil {
		return fmt.Errorf("cannot rename lesson folder: %w", err)
	}
	if err = undo.move(utils.CourseImageDir(user, oldTitle), utils.CourseImageDir(user, newTitle)); err != nil {
		return fmt.Errorf("cannot rename lesson images: %w", err)
	}
	oldLegacy, newLegacy := "/"+oldEncoded+"/images/", "/"+newEncoded+"/images/"
	for _, pair := range [][2]string{{oldLegacy, newLegacy}, {"/images/courses/" + oldEncoded + "/", "/images/courses/" + newEncoded + "/"}} {
		if err = undo.rewriteMarkdown(newFolder, pair[0], pair[1]); err != nil {
			return err
		}
		for _, q := range []string{
			"UPDATE course_chapters SET content=REPLACE(content,?,?) WHERE course_id=?",
			"UPDATE course_documents SET cleaned_content=REPLACE(cleaned_content,?,?), bibliography=REPLACE(bibliography,?,?) WHERE course_id=?",
			"UPDATE courses SET cover_image_path=REPLACE(cover_image_path,?,?) WHERE id=?",
		} {
			args := []any{pair[0], pair[1]}
			if strings.Contains(q, "bibliography=") {
				args = append(args, pair[0], pair[1])
			}
			args = append(args, id)
			if _, err = tx.ExecContext(ctx, q, args...); err != nil {
				return err
			}
		}
		if _, err = tx.ExecContext(ctx, "UPDATE audibles SET cover_image_path=REPLACE(cover_image_path,?,?) WHERE user_id=? AND cover_image_path LIKE CONCAT('%',?,'%')", pair[0], pair[1], user, pair[0]); err != nil {
			return err
		}
	}
	if _, err = tx.ExecContext(ctx, "UPDATE reading_progress SET course_title=? WHERE user_id=? AND course_title=?", newTitle, user, oldTitle); err != nil {
		return err
	}
	// Progress belongs to the viewer but is keyed by the owner's lesson title.
	// Do not move a collaborator's unrelated same-titled lesson's progress.
	if _, err = tx.ExecContext(ctx, `UPDATE reading_progress rp JOIN course_collaborators cc ON cc.user_id=rp.user_id AND cc.course_id=? AND cc.status='accepted' SET rp.course_title=? WHERE rp.course_title=? AND rp.user_id<>? AND NOT EXISTS (SELECT 1 FROM courses own WHERE own.user_id=rp.user_id AND own.title=?)`, id, newTitle, oldTitle, user, oldTitle); err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, "UPDATE courses SET title=? WHERE id=? AND user_id=?", newTitle, id, user)
	return err
}

// SyncLinkedMetadata propagates only changed fields, inside the initiating save.
func SyncLinkedMetadata(ctx context.Context, tx *sql.Tx, undo *FileUndo, user uint, kind string, id int64, changes MetadataChanges) error {
	if changes.Title == nil && changes.Author == nil && changes.Subjects == nil {
		return nil
	}
	targets, err := LinkedStatusTargets(ctx, tx, user, kind, id)
	if err != nil {
		return err
	}
	for _, target := range targets {
		if target.Kind == kind && target.ID == id {
			continue
		}
		switch target.Kind {
		case "book", "audible":
			table := "books"
			if target.Kind == "audible" {
				table = "audibles"
			}
			if changes.Title != nil {
				if _, err = tx.ExecContext(ctx, "UPDATE "+table+" SET title=? WHERE id=? AND user_id=?", *changes.Title, target.ID, user); err != nil {
					return err
				}
			}
			if changes.Author != nil {
				if target.Kind == "book" && strings.TrimSpace(*changes.Author) == "" {
					return fmt.Errorf("linked books require an author")
				}
				if _, err = tx.ExecContext(ctx, "UPDATE "+table+" SET author=? WHERE id=? AND user_id=?", *changes.Author, target.ID, user); err != nil {
					return err
				}
			}
		case "course", "virtual":
			if changes.Title != nil {
				var old string
				if err = tx.QueryRowContext(ctx, "SELECT title FROM courses WHERE id=? AND user_id=? FOR UPDATE", target.ID, user).Scan(&old); err != nil {
					return err
				}
				if err = RenameLessonInTx(ctx, tx, undo, user, target.ID, old, *changes.Title); err != nil {
					return err
				}
			}
			if changes.Author != nil && target.Kind == "virtual" {
				if _, err = tx.ExecContext(ctx, "UPDATE courses SET author=? WHERE id=? AND user_id=?", *changes.Author, target.ID, user); err != nil {
					return err
				}
			}
		}
		if changes.Subjects != nil {
			switch target.Kind {
			case "book":
				_, err = tx.ExecContext(ctx, "DELETE FROM book_subject_memberships WHERE user_id=? AND book_id=?", user, target.ID)
			case "audible":
				_, err = tx.ExecContext(ctx, "DELETE FROM audible_subject_memberships WHERE user_id=? AND audible_id=?", user, target.ID)
			case "course", "virtual":
				_, err = tx.ExecContext(ctx, "DELETE FROM course_subjects WHERE course_id=?", target.ID)
			}
			if err != nil {
				return err
			}
			seen := map[int64]bool{}
			for _, subject := range *changes.Subjects {
				if seen[subject] {
					continue
				}
				seen[subject] = true
				switch target.Kind {
				case "book":
					_, err = tx.ExecContext(ctx, "INSERT INTO book_subject_memberships(user_id,book_id,subject_id) VALUES(?,?,?)", user, target.ID, subject)
				case "audible":
					_, err = tx.ExecContext(ctx, "INSERT INTO audible_subject_memberships(user_id,audible_id,subject_id) VALUES(?,?,?)", user, target.ID, subject)
				case "course", "virtual":
					_, err = tx.ExecContext(ctx, "INSERT INTO course_subjects(course_id,subject_id) VALUES(?,?)", target.ID, subject)
				}
				if err != nil {
					return err
				}
			}
			if target.Kind == "audible" {
				var primary any
				if len(*changes.Subjects) > 0 {
					primary = (*changes.Subjects)[0]
				}
				if _, err = tx.ExecContext(ctx, "UPDATE audibles SET subject_id=? WHERE user_id=? AND id=?", primary, user, target.ID); err != nil {
					return err
				}
			}
		}
	}
	return nil
}
