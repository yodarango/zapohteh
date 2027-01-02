package models

import (
	"database/sql"
	"fmt"
	"strings"
	"unicode/utf8"
)

// VirtualPage is one page of a Virtual. For PDF imports page_number matches the
// source PDF page number (1-based); web imports use synthetic pages.
type VirtualPage struct {
	PageNumber int    `json:"pageNumber"`
	Content    string `json:"content"`
	WordCount  int    `json:"wordCount"`
	CharCount  int    `json:"charCount"`
}

// VirtualChapter is a table-of-contents entry that maps a chapter title to a
// range of stored pages.
type VirtualChapter struct {
	ChapterIndex int    `json:"chapterIndex"`
	Title        string `json:"title"`
	StartPage    int    `json:"startPage"`
	EndPage      int    `json:"endPage"`
}

// VirtualPageInfo is the lightweight header metadata returned by the reader API.
type VirtualPageInfo struct {
	PageCount    int              `json:"pageCount"`
	PDFPageCount *int             `json:"pdfPageCount"`
	TextCleaned  bool             `json:"textCleaned"`
	Revision     string           `json:"revision"`
	LastPage     int              `json:"lastPage"`
	Pages        []VirtualPage    `json:"pages"`
	Chapters     []VirtualChapter `json:"chapters"`
}

// virtualWordCount counts readable words the same way the library reading-time
// estimate does: image paths, Markdown link destinations, HTML tags and URLs are
// excluded so the stored number reflects the text a reader actually sees.
func virtualWordCount(content string) int {
	content = readingImages.ReplaceAllString(content, " ")
	content = readingLinks.ReplaceAllString(content, "$1")
	content = readingHTML.ReplaceAllString(content, " ")
	content = readingURLs.ReplaceAllString(content, " ")
	count := 0
	for _, word := range strings.Fields(content) {
		if strings.Trim(word, "#*_~`>|-+=[](){}") != "" {
			count++
		}
	}
	return count
}

// LoadVirtualPages returns the stored pages for a Virtual, ordered by page number.
func LoadVirtualPages(courseID int) ([]VirtualPage, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return nil, fmt.Errorf("database is not available")
	}
	rows, err := ModelsRepo.DB.Conn.Query(`SELECT page_number, content, word_count, char_count FROM virtual_pages WHERE course_id=? ORDER BY page_number`, courseID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var pages []VirtualPage
	for rows.Next() {
		var p VirtualPage
		if err := rows.Scan(&p.PageNumber, &p.Content, &p.WordCount, &p.CharCount); err != nil {
			return nil, err
		}
		pages = append(pages, p)
	}
	return pages, rows.Err()
}

// LoadVirtualPagesRange returns one contiguous window of pages ordered by page
// number, starting at offset (0-based) and containing at most limit pages.
func LoadVirtualPagesRange(courseID, offset, limit int) ([]VirtualPage, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return nil, fmt.Errorf("database is not available")
	}
	rows, err := ModelsRepo.DB.Conn.Query(`SELECT page_number, content, word_count, char_count FROM virtual_pages WHERE course_id=? ORDER BY page_number LIMIT ? OFFSET ?`, courseID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var pages []VirtualPage
	for rows.Next() {
		var p VirtualPage
		if err := rows.Scan(&p.PageNumber, &p.Content, &p.WordCount, &p.CharCount); err != nil {
			return nil, err
		}
		pages = append(pages, p)
	}
	return pages, rows.Err()
}

// LoadVirtualChapters returns the stored table-of-contents entries for a Virtual.
func LoadVirtualChapters(courseID int) ([]VirtualChapter, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return nil, fmt.Errorf("database is not available")
	}
	rows, err := ModelsRepo.DB.Conn.Query(`SELECT chapter_index, title, start_page, end_page FROM virtual_chapters WHERE course_id=? ORDER BY chapter_index`, courseID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var chapters []VirtualChapter
	for rows.Next() {
		var c VirtualChapter
		if err := rows.Scan(&c.ChapterIndex, &c.Title, &c.StartPage, &c.EndPage); err != nil {
			return nil, err
		}
		chapters = append(chapters, c)
	}
	return chapters, rows.Err()
}

// SaveVirtualPages atomically replaces a Virtual's pages and chapters and refreshes
// the virtuals header (page counts and revision). Pass pdfPageCount=nil when the
// content has no true PDF pagination (web imports and translated text).
func SaveVirtualPages(courseID int, pages []VirtualPage, chapters []VirtualChapter, pdfPageCount *int, revision string) error {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return fmt.Errorf("database is not available")
	}
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.Exec(`DELETE FROM virtual_pages WHERE course_id=?`, courseID); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM virtual_chapters WHERE course_id=?`, courseID); err != nil {
		return err
	}
	for i := range pages {
		p := &pages[i]
		if p.PageNumber <= 0 {
			continue
		}
		p.WordCount = virtualWordCount(p.Content)
		p.CharCount = utf8.RuneCountInString(p.Content)
		if _, err := tx.Exec(`INSERT INTO virtual_pages (course_id, page_number, content, word_count, char_count) VALUES (?, ?, ?, ?, ?)`, courseID, p.PageNumber, p.Content, p.WordCount, p.CharCount); err != nil {
			return err
		}
	}
	for _, c := range chapters {
		if c.ChapterIndex <= 0 || strings.TrimSpace(c.Title) == "" || c.StartPage <= 0 || c.EndPage < c.StartPage {
			continue
		}
		if _, err := tx.Exec(`INSERT INTO virtual_chapters (course_id, chapter_index, title, start_page, end_page) VALUES (?, ?, ?, ?, ?)`, courseID, c.ChapterIndex, c.Title, c.StartPage, c.EndPage); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`UPDATE virtuals SET page_count=?, pdf_page_count=?, revision=? WHERE course_id=?`, len(pages), pdfPageCount, revision, courseID); err != nil {
		return err
	}
	return tx.Commit()
}

// EnsureVirtualRow creates the virtuals header row for a virtual course if it
// does not already exist, copying source/material_type from the parent course.
// New imports call this so freshly created Virtuals always have dedicated rows.
func EnsureVirtualRow(tx *sql.Tx, courseID int) error {
	var source, materialType sql.NullString
	if err := tx.QueryRow(`SELECT source, material_type FROM courses WHERE id=?`, courseID).Scan(&source, &materialType); err != nil {
		return err
	}
	if source.Valid && !IsVirtualSource(source.String) {
		return nil
	}
	if _, err := tx.Exec(`INSERT IGNORE INTO virtuals (course_id, source, material_type) VALUES (?, ?, NULLIF(?, ''))`, courseID, source.String, materialType.String); err != nil {
		return err
	}
	return nil
}

// VirtualTextCleaned reports whether a Virtual has finished local cleanup.
func VirtualTextCleaned(courseID int) (bool, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return false, fmt.Errorf("database is not available")
	}
	var cleaned bool
	err := ModelsRepo.DB.Conn.QueryRow(`SELECT text_cleaned FROM virtuals WHERE course_id=?`, courseID).Scan(&cleaned)
	if err == sql.ErrNoRows {
		err = ModelsRepo.DB.Conn.QueryRow(`SELECT text_cleaned FROM courses WHERE id=?`, courseID).Scan(&cleaned)
	}
	return cleaned, err
}

// MarkVirtualCleaned sets the local-cleanup flag on the Virtual and keeps the
// legacy courses.text_cleaned column in sync during the transition.
func MarkVirtualCleaned(courseID int, cleaned bool) error {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return fmt.Errorf("database is not available")
	}
	tx, err := ModelsRepo.DB.Conn.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`UPDATE virtuals SET text_cleaned=? WHERE course_id=?`, cleaned, courseID); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE courses SET text_cleaned=? WHERE id=?`, cleaned, courseID); err != nil {
		return err
	}
	return tx.Commit()
}

// isMissingTableError reports whether a database error means the virtual_pages
// tables are not present yet (e.g. the legacy SQLite test schema). The page
// model is a MySQL-only feature; import can complete without it in those cases.
func isMissingTableError(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "no such table") || strings.Contains(msg, "doesn't exist")
}

// AssembleVirtualContent joins a Virtual's pages into one document. It is used by
// ReadContent so chat, reading time, narration and revision checks keep working
// unchanged while the reader UI renders the pages individually.
func AssembleVirtualContent(pages []VirtualPage) string {
	var b strings.Builder
	for i, p := range pages {
		if i > 0 {
			b.WriteString("\n\n")
		}
		b.WriteString(strings.TrimSpace(p.Content))
	}
	return b.String()
}

// loadVirtualPageInfoHeader loads the reader metadata and table of contents
// that accompany every page window.
func loadVirtualPageInfoHeader(courseID int) (*VirtualPageInfo, error) {
	if ModelsRepo == nil || ModelsRepo.DB == nil || ModelsRepo.DB.Conn == nil {
		return nil, fmt.Errorf("database is not available")
	}
	info := &VirtualPageInfo{}
	var pdf sql.NullInt64
	var revision string
	if err := ModelsRepo.DB.Conn.QueryRow(`SELECT page_count, pdf_page_count, text_cleaned, revision FROM virtuals WHERE course_id=?`, courseID).Scan(&info.PageCount, &pdf, &info.TextCleaned, &revision); err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("virtual not found")
		}
		return nil, err
	}
	if pdf.Valid {
		n := int(pdf.Int64)
		info.PDFPageCount = &n
	}
	info.Revision = revision
	chapters, err := LoadVirtualChapters(courseID)
	if err != nil {
		return nil, err
	}
	info.Chapters = chapters
	return info, nil
}

// LoadVirtualPageInfo returns the full page/chapter payload for the reader API.
func LoadVirtualPageInfo(courseID int) (*VirtualPageInfo, error) {
	info, err := loadVirtualPageInfoHeader(courseID)
	if err != nil {
		return nil, err
	}
	pages, err := LoadVirtualPages(courseID)
	if err != nil {
		return nil, err
	}
	info.Pages = pages
	return info, nil
}

// LoadVirtualPageInfoRange returns the reader payload with only the requested
// page window so large Virtuals can be loaded incrementally.
func LoadVirtualPageInfoRange(courseID, offset, limit int) (*VirtualPageInfo, error) {
	info, err := loadVirtualPageInfoHeader(courseID)
	if err != nil {
		return nil, err
	}
	pages, err := LoadVirtualPagesRange(courseID, offset, limit)
	if err != nil {
		return nil, err
	}
	info.Pages = pages
	return info, nil
}
