package models

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"zapohteh/internal/utils"
)

type storedChapter struct {
	Index    int
	Title    string
	Content  sql.NullString
	Sources  sql.NullString
	Imported bool
}

func (r *Research) storageCourseID() (int, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return 0, fmt.Errorf("database is not available")
	}
	title := r.Title
	if strings.TrimSpace(title) == "" {
		title = r.Topic
	}
	var id int
	err := ModelsRepo.DB.Conn.QueryRow("SELECT id FROM courses WHERE user_id=? AND title=?", r.UserID, utils.SanitizeFilename(title)).Scan(&id)
	if err != nil {
		return 0, fmt.Errorf("course not found: %w", err)
	}
	return id, nil
}

func (r *Research) storedDocument() (int, sql.NullString, sql.NullString, bool, error) {
	id, err := r.storageCourseID()
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return 0, sql.NullString{}, sql.NullString{}, false, nil
		}
		return 0, sql.NullString{}, sql.NullString{}, false, err
	}
	var bibliography, cleaned sql.NullString
	err = ModelsRepo.DB.Conn.QueryRow("SELECT bibliography, cleaned_content FROM course_documents WHERE course_id=?", id).Scan(&bibliography, &cleaned)
	if err == sql.ErrNoRows {
		return id, bibliography, cleaned, false, nil
	}
	if err != nil {
		return 0, bibliography, cleaned, false, err
	}
	return id, bibliography, cleaned, true, nil
}

func loadStoredChapters(id int) ([]storedChapter, error) {
	rows, err := ModelsRepo.DB.Conn.Query("SELECT chapter_index,title,content,sources,imported FROM course_chapters WHERE course_id=? ORDER BY chapter_index", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var chapters []storedChapter
	for rows.Next() {
		var c storedChapter
		if err := rows.Scan(&c.Index, &c.Title, &c.Content, &c.Sources, &c.Imported); err != nil {
			return nil, err
		}
		chapters = append(chapters, c)
	}
	return chapters, rows.Err()
}

func (r *Research) initializeChapters() error {
	id, err := r.storageCourseID()
	if err != nil {
		return err
	}
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec("INSERT INTO course_documents (course_id) VALUES (?)", id); err != nil {
		return fmt.Errorf("create course document: %w", err)
	}
	for i, title := range r.Chapters {
		if _, err = tx.Exec("INSERT INTO course_chapters (course_id,chapter_index,title) VALUES (?,?,?)", id, i+1, title); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (r *Research) saveChapter(index int, content string, sources []string, imported bool) error {
	id, err := r.storageCourseID()
	if err != nil {
		return err
	}
	var encoded interface{}
	if sources != nil {
		data, err := json.Marshal(sources)
		if err != nil {
			return err
		}
		encoded = string(data)
	}
	result, err := ModelsRepo.DB.Conn.Exec("UPDATE course_chapters SET content=?,sources=?,imported=? WHERE course_id=? AND chapter_index=?", content, encoded, imported, id, index)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		var found int
		if err := ModelsRepo.DB.Conn.QueryRow("SELECT COUNT(*) FROM course_chapters WHERE course_id=? AND chapter_index=?", id, index).Scan(&found); err != nil || found != 1 {
			return fmt.Errorf("chapter %d not found", index)
		}
	}
	return nil
}

// MigrateLegacyCourse copies a legacy file-based document without deleting its files.
// It refuses to overwrite an existing database document and runs as one transaction.
func MigrateLegacyCourse(userID uint, title string, apply bool) (bool, error) {
	r := Research{UserID: userID, Title: title}
	id, _, _, exists, err := r.storedDocument()
	if err != nil {
		return false, err
	}
	if exists {
		return false, nil
	}
	folder := r.folderPath()
	indexData, indexErr := os.ReadFile(filepath.Join(folder, chaptersFileName))
	cleaned, cleanErr := os.ReadFile(filepath.Join(folder, cleanedVirtualContentFile))
	if cleanErr != nil && !os.IsNotExist(cleanErr) {
		return false, cleanErr
	}
	if indexErr != nil && !os.IsNotExist(indexErr) {
		return false, indexErr
	}
	if os.IsNotExist(indexErr) && os.IsNotExist(cleanErr) {
		return false, nil
	}
	bib, bibErr := os.ReadFile(filepath.Join(folder, bibliographyFileName))
	if bibErr != nil && !os.IsNotExist(bibErr) {
		return false, bibErr
	}
	var chapters []storedChapter
	for _, line := range strings.Split(string(indexData), "\n") {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		done := strings.HasPrefix(line, donePrefix)
		name := strings.TrimSpace(strings.TrimPrefix(line, donePrefix))
		n := len(chapters) + 1
		path := chapterFilePath(folder, name, n)
		data, e := os.ReadFile(path)
		if e != nil && (!os.IsNotExist(e) || done) {
			return false, fmt.Errorf("chapter %d %q: %w", n, name, e)
		}
		c := storedChapter{Index: n, Title: name, Content: sql.NullString{String: string(data), Valid: e == nil}, Imported: path == filepath.Join(folder, fmt.Sprintf(importedChapterFilePattern, n))}
		source, e := os.ReadFile(filepath.Join(folder, fmt.Sprintf("%d_sources.json", n)))
		if e != nil && !os.IsNotExist(e) {
			return false, e
		}
		if e == nil {
			var entries []string
			if err := json.Unmarshal(source, &entries); err != nil {
				return false, err
			}
			c.Sources = sql.NullString{String: string(source), Valid: true}
		}
		chapters = append(chapters, c)
	}
	if !apply {
		return true, nil
	}
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	var bibliography, clean interface{}
	if bibErr == nil {
		bibliography = string(bib)
	}
	if cleanErr == nil {
		clean = string(cleaned)
	}
	if _, err = tx.Exec("INSERT INTO course_documents (course_id,bibliography,cleaned_content) VALUES (?,?,?)", id, bibliography, clean); err != nil {
		return false, err
	}
	if cleanErr == nil {
		if _, err = tx.Exec("UPDATE courses SET text_cleaned=TRUE WHERE id=?", id); err != nil {
			return false, err
		}
	}
	for _, c := range chapters {
		if _, err = tx.Exec("INSERT INTO course_chapters (course_id,chapter_index,title,content,sources,imported) VALUES (?,?,?,?,?,?)", id, c.Index, c.Title, c.Content, c.Sources, c.Imported); err != nil {
			return false, err
		}
	}
	if err = tx.Commit(); err != nil {
		return false, err
	}
	return true, nil
}
