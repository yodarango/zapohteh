package api

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"unicode"

	"zapohteh/internal/utils"
)

// sourcePDFFilename keeps a safe display name; it is never used as a disk path.
func sourcePDFFilename(name string) string {
	name = filepath.Base(strings.ReplaceAll(name, `\`, "/"))
	name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) {
			return -1
		}
		return r
	}, name))
	extension := filepath.Ext(name)
	if strings.EqualFold(extension, ".pdf") {
		name = strings.TrimSuffix(name, extension)
	} else {
		extension = ".pdf"
	}
	name = strings.TrimSpace(name)
	if name == "" || name == "." {
		name = "Original"
	}
	runes := []rune(name)
	if len(runes) > 251 {
		name = string(runes[:251])
	}
	return name + extension
}

// saveSourcePDF installs an import as a normal private lesson attachment. Quota
// checks and course deletion are serialized using the same course row as uploads.
func saveSourcePDF(ctx context.Context, owner uint, title, filename string, source io.Reader) error {
	filename = sourcePDFFilename(filename)
	tx, err := RouterConfig.DB.Conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var courseID int
	if err = tx.QueryRowContext(ctx, `SELECT id FROM courses WHERE user_id=? AND title=? FOR UPDATE`, owner, title).Scan(&courseID); err != nil {
		return err
	}
	var count int
	var used int64
	if err = tx.QueryRowContext(ctx, `SELECT COUNT(*), COALESCE(SUM(size_bytes),0) FROM lesson_files WHERE course_id=?`, courseID).Scan(&count, &used); err != nil {
		return err
	}
	if count >= 100 {
		return fmt.Errorf("lesson attachment limit reached")
	}
	dir, err := utils.LessonAttachmentDir(owner, courseID)
	if err != nil {
		return err
	}
	if err = os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	var random [16]byte
	if _, err = rand.Read(random[:]); err != nil {
		return err
	}
	id := hex.EncodeToString(random[:])
	path := filepath.Join(dir, id)
	dest, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	installed := false
	defer func() {
		if !installed {
			_ = os.Remove(path)
		}
	}()
	size, copyErr := io.Copy(dest, io.LimitReader(source, maxSourceUploadSize+1))
	closeErr := dest.Close()
	if copyErr != nil {
		return copyErr
	}
	if closeErr != nil {
		return closeErr
	}
	if size == 0 || size > maxSourceUploadSize || used+size > 500<<20 {
		return fmt.Errorf("original PDF exceeds attachment limits")
	}
	if err = validateLessonFile(path, ".pdf"); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO lesson_files (id,course_id,uploaded_by,name,extension,size_bytes) VALUES (?,?,?,?,?,?)`, id, courseID, owner, filename, ".pdf", size); err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	installed = true
	return nil
}
