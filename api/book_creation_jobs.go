package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"zapohteh/constants"
	"zapohteh/internal/garden"
	"zapohteh/internal/imagecompression"
	"zapohteh/internal/lib"
	"zapohteh/internal/models"
	"zapohteh/internal/utils"
)

type bookCreationInput struct {
	RequestKey   string       `json:"requestKey"`
	Reference    string       `json:"reference"`
	Filename     string       `json:"filename"`
	AutoSubjects bool         `json:"autoSubjects"`
	AutoChapters bool         `json:"autoChapters"`
	Artistic     bool         `json:"artistic"`
	Book         *libraryBook `json:"book,omitempty"`
}

type bookCreationCheckpoint struct {
	Metadata           *lib.BookIdentification `json:"metadata,omitempty"`
	Chapters           []lib.BookChapter       `json:"chapters,omitempty"`
	ChaptersDone       bool                    `json:"chaptersDone"`
	OriginalID         string                  `json:"originalId,omitempty"`
	CoverID            string                  `json:"coverId,omitempty"`
	BookID             int64                   `json:"bookId,omitempty"`
	SubjectsDone       bool                    `json:"subjectsDone"`
	Warning            string                  `json:"warning,omitempty"`
	StepErrors         map[string]string       `json:"stepErrors,omitempty"`
	Steps              map[string]creationStep `json:"steps,omitempty"`
	NeedsReview        bool                    `json:"needsReview,omitempty"`
	Duplicate          *bookDuplicate          `json:"duplicate,omitempty"`
	DuplicateConfirmed bool                    `json:"duplicateConfirmed,omitempty"`
}

// bookDuplicate describes an earlier book (in the library or another active
// book job) that a newly identified book appears to match.
type bookDuplicate struct {
	ID              int64    `json:"id,omitempty"`
	JobID           int64    `json:"jobId,omitempty"`
	Title           string   `json:"title"`
	Author          string   `json:"author"`
	PublicationDate string   `json:"publicationDate,omitempty"`
	ISBN            string   `json:"isbn,omitempty"`
	MatchedOn       []string `json:"matchedOn,omitempty"`
}

// errBookCreationPaused signals that a book job stopped to wait for the user
// to confirm a possible duplicate. It is not a failure.
var errBookCreationPaused = errors.New("book creation paused for duplicate confirmation")

var bookRequestKey = regexp.MustCompile(`^[a-f0-9-]{36}$`)

func normalizeBookMatchText(value string) string {
	return strings.ToLower(strings.Join(strings.Fields(value), " "))
}

func normalizeBookMatchISBN(value string) string {
	return strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(strings.TrimSpace(value)))
}

func bookPublicationYear(value string) string {
	value = strings.TrimSpace(value)
	if len(value) < 4 {
		return ""
	}
	year := value[:4]
	for _, ch := range year {
		if ch < '0' || ch > '9' {
			return ""
		}
	}
	return year
}

const unidentifiedBookWarning = "This book was not found online, so its title and author could not be verified. Please review and correct them before continuing."

func appendBookWarning(existing, addition string) string {
	existing, addition = strings.TrimSpace(existing), strings.TrimSpace(addition)
	if addition == "" || strings.Contains(strings.ToLower(existing), strings.ToLower(addition)) {
		return existing
	}
	if existing == "" {
		return addition
	}
	return existing + " " + addition
}

func truncateBookRunes(value string, limit int) string {
	runes := []rune(value)
	if len(runes) <= limit {
		return value
	}
	return string(runes[:limit])
}

func fallbackBookTitle(input bookCreationInput) string {
	if reference := strings.TrimSpace(input.Reference); reference != "" {
		return truncateBookRunes(reference, 500)
	}
	if filename := strings.TrimSpace(input.Filename); filename != "" {
		name := strings.TrimSuffix(filepath.Base(filename), filepath.Ext(filename))
		name = strings.Join(strings.Fields(strings.NewReplacer("_", " ", "-", " ").Replace(name)), " ")
		if name != "" {
			return truncateBookRunes(name, 500)
		}
	}
	return "Untitled book"
}

// normalizeBookIdentification keeps a queued book usable when online
// identification cannot find an independently published or obscure title.
// The boolean reports whether fallback identity values were used.
func normalizeBookIdentification(m lib.BookIdentification, input bookCreationInput) (lib.BookIdentification, bool) {
	m.Title, m.Author = strings.TrimSpace(m.Title), strings.TrimSpace(m.Author)
	needsFallback := false
	if m.Title == "" || utf8.RuneCountInString(m.Title) > 500 {
		m.Title = fallbackBookTitle(input)
		needsFallback = true
	}
	if m.Author == "" || utf8.RuneCountInString(m.Author) > 500 {
		m.Author = "Unknown author"
		needsFallback = true
	}
	if needsFallback && !strings.Contains(strings.ToLower(m.Warning), "not found online") {
		m.Warning = appendBookWarning(m.Warning, unidentifiedBookWarning)
	}
	if !validLibraryPageCount(m.PageCount) {
		m.PageCount = 0
		m.Warning = appendBookWarning(m.Warning, "Page count could not be determined.")
	}
	m.ISBN = strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(strings.TrimSpace(m.ISBN)))
	if !validLibraryISBN(m.ISBN) {
		m.ISBN = ""
		m.Warning = appendBookWarning(m.Warning, "ISBN could not be verified.")
	}
	m.PublicationDate = strings.TrimSpace(m.PublicationDate)
	if !validLibraryDate(m.PublicationDate) {
		m.PublicationDate = ""
		m.Warning = appendBookWarning(m.Warning, "Publication date could not be verified.")
	}
	return m, needsFallback
}

// bookDuplicateReasons returns which identity fields match. A book matches when
// its ISBN matches, or when title, author and publication year all match.
func bookDuplicateReasons(m lib.BookIdentification, title, author, isbn, publicationDate string) []string {
	var reasons []string
	incomingISBN, otherISBN := normalizeBookMatchISBN(m.ISBN), normalizeBookMatchISBN(isbn)
	if incomingISBN != "" && incomingISBN == otherISBN {
		reasons = append(reasons, "ISBN")
	}
	incomingYear, otherYear := bookPublicationYear(m.PublicationDate), bookPublicationYear(publicationDate)
	if normalizeBookMatchText(m.Title) != "" && incomingYear != "" &&
		normalizeBookMatchText(m.Title) == normalizeBookMatchText(title) &&
		normalizeBookMatchText(m.Author) == normalizeBookMatchText(author) &&
		incomingYear == otherYear {
		reasons = append(reasons, "title, author and year")
	}
	return reasons
}

func bookDuplicateDetail(d *bookDuplicate) string {
	label := fmt.Sprintf("\"%s\"", d.Title)
	if strings.TrimSpace(d.Author) != "" {
		label += " by " + d.Author
	}
	if d.PublicationDate != "" {
		label += " (" + d.PublicationDate + ")"
	}
	detail := "Possible duplicate of " + label
	if len(d.MatchedOn) > 0 {
		detail += " — matches on " + strings.Join(d.MatchedOn, " and ")
	}
	return detail
}

// findBookDuplicate looks for an earlier book of the same user: first among
// saved library books (excluding this job's own book), then among other book
// jobs that are still active, paused, failed or interrupted.
func findBookDuplicate(user uint, jobID int64, requestKey string, m lib.BookIdentification) (*bookDuplicate, error) {
	db := RouterConfig.DB.Conn
	title, isbn := normalizeBookMatchText(m.Title), normalizeBookMatchISBN(m.ISBN)
	rows, err := db.Query(`SELECT id,title,author,isbn,publication_date FROM books WHERE user_id=? AND (batch_key IS NULL OR batch_key<>?) AND ((?<>'' AND UPPER(REPLACE(REPLACE(isbn,'-',''),' ',''))=?) OR LOWER(TRIM(title))=?) ORDER BY id LIMIT 200`, user, requestKey, isbn, isbn, title)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id int64
		var otherTitle, otherAuthor, otherISBN, otherDate string
		if err := rows.Scan(&id, &otherTitle, &otherAuthor, &otherISBN, &otherDate); err != nil {
			rows.Close()
			return nil, err
		}
		if reasons := bookDuplicateReasons(m, otherTitle, otherAuthor, otherISBN, otherDate); len(reasons) > 0 {
			rows.Close()
			return &bookDuplicate{ID: id, Title: otherTitle, Author: otherAuthor, PublicationDate: otherDate, ISBN: otherISBN, MatchedOn: reasons}, nil
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	rows, err = db.Query(`SELECT id,input_json,checkpoint_json FROM course_jobs WHERE user_id=? AND source='book' AND id<>? AND dismissed=0 AND status IN ('queued','running','paused','failed','interrupted') ORDER BY id LIMIT 200`, user, jobID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		var inputJSON, checkpointJSON string
		if err := rows.Scan(&id, &inputJSON, &checkpointJSON); err != nil {
			return nil, err
		}
		var other bookCreationCheckpoint
		if json.Unmarshal([]byte(checkpointJSON), &other) != nil || other.Metadata == nil {
			var otherInput bookCreationInput
			if json.Unmarshal([]byte(inputJSON), &otherInput) != nil || otherInput.Book == nil {
				continue
			}
			other.Metadata = &lib.BookIdentification{Title: otherInput.Book.Title, Author: otherInput.Book.Author, ISBN: otherInput.Book.ISBN, PublicationDate: otherInput.Book.PublicationDate}
		}
		om := other.Metadata
		if reasons := bookDuplicateReasons(m, om.Title, om.Author, om.ISBN, om.PublicationDate); len(reasons) > 0 {
			return &bookDuplicate{JobID: id, Title: om.Title, Author: om.Author, PublicationDate: om.PublicationDate, ISBN: om.ISBN, MatchedOn: reasons}, nil
		}
	}
	return nil, rows.Err()
}

// BookCreationJobsHandler accepts one source per job. Files are durably stored
// before acknowledging the request; callers may submit as many jobs as needed.
func BookCreationJobsHandler(w http.ResponseWriter, r *http.Request) {
	user := libraryUser(r)
	var input bookCreationInput
	var uploadPath string
	if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/form-data") {
		jobUploadMutex.Lock()
		defer jobUploadMutex.Unlock()
		r.Body = http.MaxBytesReader(w, r.Body, 11<<20)
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			if r.MultipartForm != nil {
				_ = r.MultipartForm.RemoveAll()
			}
			sendJobResponse(w, 400, nil, "Choose a JPEG or PNG image up to 10 MB")
			return
		}
		defer r.MultipartForm.RemoveAll()
		file, header, err := r.FormFile("file")
		if err != nil {
			sendJobResponse(w, 400, nil, "A cover photograph is required")
			return
		}
		defer file.Close()
		data, err := io.ReadAll(io.LimitReader(file, (10<<20)+1))
		if err != nil {
			sendJobResponse(w, 400, nil, "Could not read cover photograph")
			return
		}
		if _, _, err = validateLibraryImage(data); err != nil {
			sendJobResponse(w, 400, nil, err.Error())
			return
		}
		input = bookCreationInput{RequestKey: r.FormValue("requestKey"), Filename: filepath.Base(header.Filename), AutoSubjects: r.FormValue("autoSubjects") == "true", AutoChapters: r.FormValue("autoChapters") == "true", Artistic: r.FormValue("artistic") == "true"}
		if !bookRequestKey.MatchString(input.RequestKey) {
			sendJobResponse(w, 400, nil, "Invalid request key")
			return
		}
		var existingID int64
		if RouterConfig.DB.Conn.QueryRow(`SELECT id FROM course_jobs WHERE user_id=? AND request_key=? AND source='book'`, user, input.RequestKey).Scan(&existingID) == nil {
			sendJobResponse(w, 202, map[string]int64{"id": existingID}, "")
			return
		}
		var uploadCount int
		if err := RouterConfig.DB.Conn.QueryRow(`SELECT COUNT(*) FROM course_jobs WHERE user_id=? AND source='book' AND upload_path<>'' AND status IN ('queued','running','paused','failed','interrupted') AND dismissed=0`, user).Scan(&uploadCount); err != nil || uploadCount >= 100 {
			sendJobResponse(w, 429, nil, "The queue already has 100 retained cover uploads; finish or dismiss jobs first")
			return
		}
		dir, err := jobUploadDir()
		if err != nil {
			sendJobResponse(w, 500, nil, "Upload storage is not configured safely")
			return
		}
		if err = os.MkdirAll(dir, 0700); err != nil {
			sendJobResponse(w, 500, nil, "Could not store upload")
			return
		}
		// Resolve symlinks using the same private-directory policy as PDF jobs.
		dir, err = filepath.EvalSymlinks(dir)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not resolve upload storage")
			return
		}
		content, err := filepath.Abs(utils.ContentDir())
		if err == nil {
			if resolved, e := filepath.EvalSymlinks(content); e == nil {
				content = resolved
			}
		}
		rel, relErr := filepath.Rel(content, dir)
		if err != nil || relErr != nil || rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))) {
			sendJobResponse(w, 500, nil, "Upload storage is not configured safely")
			return
		}
		tmp, err := os.CreateTemp(dir, "upload-book-*")
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not store upload")
			return
		}
		uploadPath = tmp.Name()
		defer func() {
			if uploadPath != "" {
				_ = os.Remove(uploadPath)
			}
		}()
		_, err = tmp.Write(data)
		if closeErr := tmp.Close(); err == nil {
			err = closeErr
		}
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not store upload")
			return
		}
	} else {
		if !libraryJSONLimit(w, r, &input, 16<<20) {
			return
		}
		input.Reference = strings.TrimSpace(input.Reference)
		if !bookRequestKey.MatchString(input.RequestKey) || (input.Reference == "") == (input.Book == nil) || utf8.RuneCountInString(input.Reference) > 10000 || input.Filename != "" {
			sendJobResponse(w, 400, nil, "Enter a reference and valid request key")
			return
		}
		if input.Book != nil {
			b := input.Book
			b.Title, b.Author = strings.TrimSpace(b.Title), strings.TrimSpace(b.Author)
			b.ISBN = strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(strings.TrimSpace(b.ISBN)))
			b.PublicationDate = strings.TrimSpace(b.PublicationDate)
			if b.Title == "" || b.Author == "" || utf8.RuneCountInString(b.Title) > 500 || utf8.RuneCountInString(b.Author) > 500 || len(b.Description) > 60000 || len(b.CategoryIDs) > 500 || len(b.ListIDs) > 500 || !validLibraryISBN(b.ISBN) || !validLibraryDate(b.PublicationDate) || (b.TotalPages != nil && !validLibraryPageCount(*b.TotalPages)) || (b.Chapters != nil && validateBookChapters(*b.Chapters) != nil) {
				sendJobResponse(w, 400, nil, "Invalid book details")
				return
			}
			if shelfErr := normalizeBookShelf(b); shelfErr != nil {
				sendJobResponse(w, 400, nil, shelfErr.Error())
				return
			}
			if shelfErr := validateBookShelf(r.Context(), RouterConfig.DB.Conn, user, b.ShelfID, b.ShelfSectionID); shelfErr != nil {
				sendJobResponse(w, 400, nil, shelfErr.Error())
				return
			}
			for _, imageID := range []string{b.CoverImageID, b.OriginalImageID} {
				if imageID == "" {
					continue
				}
				var found string
				if !lessonFileID.MatchString(imageID) || RouterConfig.DB.Conn.QueryRow(`SELECT id FROM library_images WHERE id=? AND user_id=?`, imageID, user).Scan(&found) != nil {
					sendJobResponse(w, 400, nil, "Selected image is unavailable")
					return
				}
			}
		}
	}
	data, err := json.Marshal(input)
	if err != nil {
		sendJobResponse(w, 400, nil, "Invalid job request")
		return
	}
	title := input.Reference
	if input.Book != nil {
		title = input.Book.Title
	}
	if title == "" {
		title = input.Filename
	}
	if runes := []rune(title); len(runes) > 255 {
		title = string(runes[:255])
	}
	result, err := RouterConfig.DB.Conn.Exec(`INSERT INTO course_jobs(user_id,request_key,source,title,input_json,upload_path) VALUES (?,?,'book',?,?,?)`, user, input.RequestKey, title, string(data), uploadPath)
	if err != nil {
		var id int64
		if RouterConfig.DB.Conn.QueryRow(`SELECT id FROM course_jobs WHERE user_id=? AND request_key=? AND source='book'`, user, input.RequestKey).Scan(&id) == nil {
			sendJobResponse(w, 202, map[string]int64{"id": id}, "")
			return
		}
		sendJobResponse(w, 500, nil, "Could not queue book")
		return
	}
	id, err := result.LastInsertId()
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not confirm job")
		return
	}
	uploadPath = ""
	sendJobResponse(w, 202, map[string]int64{"id": id}, "")
}

// CreationJobCoverHandler serves the cover picture a user submitted for a book
// creation job so the queue can show a thumbnail. Reference-based jobs return no
// cover; the queue shows their reference text instead.
func CreationJobCoverHandler(w http.ResponseWriter, r *http.Request) {
	user := libraryUser(r)
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Image not found")
		return
	}
	var source, inputJSON, checkpointJSON, uploadPath string
	if err = RouterConfig.DB.Conn.QueryRow(`SELECT source,input_json,checkpoint_json,upload_path FROM course_jobs WHERE id=? AND user_id=? AND dismissed=0`, id, user).Scan(&source, &inputJSON, &checkpointJSON, &uploadPath); err != nil || source != "book" {
		sendJobResponse(w, 404, nil, "Image not found")
		return
	}
	var input bookCreationInput
	if json.Unmarshal([]byte(inputJSON), &input) != nil || input.Reference != "" {
		sendJobResponse(w, 404, nil, "Image not found")
		return
	}
	var data []byte
	// The raw upload is retained while the job is queued, running or failed.
	if uploadPath != "" {
		if raw, readErr := os.ReadFile(uploadPath); readErr == nil {
			data = raw
		}
	}
	// Once processed, the submitted picture is stored as a library image.
	if data == nil {
		var cp bookCreationCheckpoint
		if json.Unmarshal([]byte(checkpointJSON), &cp) == nil && cp.OriginalID != "" {
			if stored, loadErr := loadLibraryImage(r, cp.OriginalID); loadErr == nil {
				data = stored
			}
		}
	}
	if data == nil && input.Book != nil && input.Book.OriginalImageID != "" {
		if stored, loadErr := loadLibraryImage(r, input.Book.OriginalImageID); loadErr == nil {
			data = stored
		}
	}
	if len(data) == 0 {
		sendJobResponse(w, 404, nil, "Image not found")
		return
	}
	contentType := http.DetectContentType(data)
	if contentType != "image/png" && contentType != "image/webp" && contentType != "image/jpeg" {
		sendJobResponse(w, 500, nil, "Stored image has an unsupported format")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(data)
}

func CreationJobActionHandler(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Job not found")
		return
	}
	user := libraryUser(r)
	var result sql.Result
	switch r.PathValue("action") {
	case "retry":
		result, err = RouterConfig.DB.Conn.Exec(`UPDATE course_jobs SET checkpoint_json=CASE WHEN status='interrupted' THEN JSON_SET(checkpoint_json,'$.needsReview',true) ELSE checkpoint_json END,status='queued',phase='queued',detail='',error='',updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND dismissed=0 AND status IN ('failed','interrupted') AND (source<>'book' OR result_book_id IS NULL OR EXISTS (SELECT 1 FROM books WHERE books.id=course_jobs.result_book_id AND books.user_id=course_jobs.user_id AND books.review_required=1)) AND (source='book' OR NOT EXISTS (SELECT 1 FROM courses WHERE courses.creation_job_id=course_jobs.id AND courses.review_required=0))`, id, user)
	case "retry-step":
		var input struct {
			Step string `json:"step"`
		}
		if !libraryJSONLimit(w, r, &input, 1024) {
			return
		}
		var source, raw string
		if err = RouterConfig.DB.Conn.QueryRow(`SELECT source,checkpoint_json FROM course_jobs WHERE id=? AND user_id=? AND dismissed=0 AND status='failed'`, id, user).Scan(&source, &raw); err != nil {
			sendJobResponse(w, 409, nil, "Step retry is unavailable")
			return
		}
		var cp struct {
			Steps      map[string]creationStep `json:"steps"`
			StepErrors map[string]string       `json:"stepErrors"`
		}
		if json.Unmarshal([]byte(raw), &cp) != nil || (cp.Steps[input.Step].Status != "failed" && cp.StepErrors[input.Step] == "") {
			sendJobResponse(w, 409, nil, "Step is not failed")
			return
		}
		result, err = RouterConfig.DB.Conn.Exec(`UPDATE course_jobs SET status='queued',phase='queued',detail=?,error='',updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='failed' AND dismissed=0 AND (source<>'book' OR result_book_id IS NULL OR EXISTS (SELECT 1 FROM books WHERE id=course_jobs.result_book_id AND user_id=course_jobs.user_id AND review_required=1)) AND (source='book' OR NOT EXISTS (SELECT 1 FROM courses WHERE creation_job_id=course_jobs.id AND review_required=0))`, input.Step, id, user)
	case "proceed":
		result, err = RouterConfig.DB.Conn.Exec(`UPDATE course_jobs SET checkpoint_json=JSON_SET(checkpoint_json,'$.duplicateConfirmed',true),status='queued',phase='queued',detail='',error='',updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND source='book' AND dismissed=0 AND status='paused'`, id, user)
	case "cancel":
		result, err = RouterConfig.DB.Conn.Exec(`UPDATE course_jobs SET status='canceled',phase='canceled',detail='',updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status IN ('queued','paused')`, id, user)
	case "dismiss":
		result, err = RouterConfig.DB.Conn.Exec(`UPDATE course_jobs SET dismissed=1 WHERE id=? AND user_id=? AND status IN ('succeeded','failed','interrupted','canceled')`, id, user)
	default:
		sendJobResponse(w, 404, nil, "Action not found")
		return
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not update job")
		return
	}
	if count, _ := result.RowsAffected(); count != 1 {
		sendJobResponse(w, 409, nil, "Job not found or action unavailable")
		return
	}
	sendJobResponse(w, 200, nil, "")
}

func runBookCreationJob(id int64, user uint, payload, uploadPath string) (jobErr error) {
	var input bookCreationInput
	if err := json.Unmarshal([]byte(payload), &input); err != nil {
		return err
	}
	var checkpointJSON string
	var resultBookID sql.NullInt64
	if err := RouterConfig.DB.Conn.QueryRow(`SELECT checkpoint_json,result_book_id FROM course_jobs WHERE id=? AND user_id=?`, id, user).Scan(&checkpointJSON, &resultBookID); err != nil {
		return err
	}
	var cp bookCreationCheckpoint
	if err := json.Unmarshal([]byte(checkpointJSON), &cp); err != nil {
		return err
	}
	if cp.BookID == 0 && resultBookID.Valid {
		cp.BookID = resultBookID.Int64
	}
	if cp.StepErrors == nil {
		cp.StepErrors = make(map[string]string)
	}
	if cp.Steps == nil {
		cp.Steps = make(map[string]creationStep)
	}
	var selectedStep string
	if err := RouterConfig.DB.Conn.QueryRow(`SELECT detail FROM course_jobs WHERE id=? AND user_id=?`, id, user).Scan(&selectedStep); err != nil {
		return err
	}
	if cp.Metadata != nil {
		cp.Steps["identify"] = creationStep{Status: "succeeded"}
	}
	if cp.OriginalID != "" {
		cp.Steps["upload"] = creationStep{Status: "succeeded"}
	}
	if cp.ChaptersDone {
		cp.Steps["chapters"] = creationStep{Status: "succeeded"}
	}
	if cp.BookID != 0 {
		cp.Steps["save"] = creationStep{Status: "succeeded"}
	}
	if cp.SubjectsDone {
		cp.Steps["subjects"] = creationStep{Status: "succeeded"}
	}
	if cp.CoverID != "" {
		cp.Steps["cover"] = creationStep{Status: "succeeded"}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 45*time.Minute)
	defer cancel()
	req, _ := http.NewRequestWithContext(context.WithValue(ctx, constants.USER_CONTEXT_AUTH_KEY, &models.AuthUser{Id: user}), http.MethodGet, "/", nil)
	progress := func(phase, detail string) error {
		if cp.Steps[phase].Status == "running" {
			cp.Steps[phase] = creationStep{Status: "succeeded"}
		}
		for key, state := range cp.Steps {
			if key != phase && state.Status == "running" {
				cp.Steps[key] = creationStep{Status: "succeeded"}
			}
		}
		cp.Steps[phase] = creationStep{Status: "running"}
		delete(cp.StepErrors, phase)
		_, err := RouterConfig.DB.Conn.ExecContext(ctx, `UPDATE course_jobs SET phase=?,detail=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='running'`, phase, detail, id, user)
		return err
	}
	checkpoint := func() error {
		if cp.Metadata != nil {
			cp.Steps["identify"] = creationStep{Status: "succeeded"}
		}
		if cp.OriginalID != "" && uploadPath != "" {
			cp.Steps["upload"] = creationStep{Status: "succeeded"}
		}
		if cp.ChaptersDone {
			cp.Steps["chapters"] = creationStep{Status: "succeeded"}
		}
		if cp.BookID != 0 {
			cp.Steps["save"] = creationStep{Status: "succeeded"}
		}
		if cp.SubjectsDone {
			cp.Steps["subjects"] = creationStep{Status: "succeeded"}
		}
		if cp.CoverID != "" && input.Book == nil {
			cp.Steps["cover"] = creationStep{Status: "succeeded"}
		}
		for key, message := range cp.StepErrors {
			cp.Steps[key] = creationStep{Status: "failed", Error: message}
		}
		data, err := json.Marshal(cp)
		if err != nil {
			return err
		}
		_, err = RouterConfig.DB.Conn.ExecContext(ctx, `UPDATE course_jobs SET checkpoint_json=?,result_book_id=NULLIF(?,0),warning=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='running'`, string(data), cp.BookID, cp.Warning, id, user)
		return err
	}
	defer func() {
		if jobErr == nil || errors.Is(jobErr, errBookCreationPaused) {
			return
		}
		var phase string
		if err := RouterConfig.DB.Conn.QueryRow(`SELECT phase FROM course_jobs WHERE id=? AND user_id=?`, id, user).Scan(&phase); err != nil {
			return
		}
		if phase != "" && phase != "starting" && jobErr.Error() != "book saved for review; creation steps failed" {
			cp.StepErrors[phase] = jobErr.Error()
		}
		if jobErr.Error() == "book saved for review; creation steps failed" && cp.Steps[phase].Status == "running" {
			cp.Steps[phase] = creationStep{Status: "succeeded"}
		}
		cp.NeedsReview = true
		if err := checkpoint(); err != nil {
			jobErr = fmt.Errorf("%v; could not save failure: %w", jobErr, err)
		}
	}()
	service := lib.NewOpenAIService()
	if input.Book != nil && cp.Metadata == nil {
		b := input.Book
		cp.Metadata = &lib.BookIdentification{Title: b.Title, Author: b.Author, Description: b.Description, ISBN: b.ISBN, PublicationDate: b.PublicationDate}
		if b.TotalPages != nil {
			cp.Metadata.PageCount = *b.TotalPages
		}
		cp.OriginalID, cp.CoverID = b.OriginalImageID, b.CoverImageID
		if b.Chapters != nil && len(*b.Chapters) > 0 {
			cp.Chapters, cp.ChaptersDone = *b.Chapters, true
		}
		if err := checkpoint(); err != nil {
			return err
		}
	}
	if cp.OriginalID == "" && uploadPath != "" {
		if err := progress("upload", "Preparing cover photograph"); err != nil {
			return err
		}
		data, err := os.ReadFile(uploadPath)
		if err != nil {
			return fmt.Errorf("cover upload unavailable: %w", err)
		}
		_, ext, err := validateLibraryImage(data)
		if err != nil {
			return err
		}
		data, _, _, err = imagecompression.Process(ctx, data, ext, "attachment")
		if err != nil {
			return err
		}
		cp.OriginalID, err = storeLibraryImage(req, data, "photo")
		if err != nil {
			return err
		}
		if err = checkpoint(); err != nil {
			return err
		}
	}
	if cp.Metadata == nil {
		if err := progress("identify", "Identifying book and edition"); err != nil {
			return err
		}
		var m lib.BookIdentification
		var err error
		if uploadPath != "" {
			image, loadErr := loadLibraryImage(req, cp.OriginalID)
			if loadErr != nil {
				return loadErr
			}
			m, err = service.IdentifyBook(ctx, image)
		} else {
			m, err = service.IdentifyBookReference(ctx, input.Reference)
		}
		if err != nil {
			if ctx.Err() != nil {
				return err
			}
			m.Warning = appendBookWarning(m.Warning, err.Error())
		}
		var fallbackIdentity bool
		m, fallbackIdentity = normalizeBookIdentification(m, input)
		if fallbackIdentity {
			cp.NeedsReview = true
		}
		cp.Metadata, cp.Warning = &m, strings.TrimSpace(m.Warning)
		if err = checkpoint(); err != nil {
			return err
		}
	}
	m := cp.Metadata
	if cp.BookID == 0 && !cp.DuplicateConfirmed {
		duplicate, err := findBookDuplicate(user, id, input.RequestKey, *m)
		if err != nil {
			return err
		}
		if duplicate != nil {
			cp.Duplicate = duplicate
			if cp.Metadata != nil {
				cp.Steps["identify"] = creationStep{Status: "succeeded"}
			}
			if cp.OriginalID != "" && uploadPath != "" {
				cp.Steps["upload"] = creationStep{Status: "succeeded"}
			}
			data, err := json.Marshal(cp)
			if err != nil {
				return err
			}
			result, err := RouterConfig.DB.Conn.ExecContext(ctx, `UPDATE course_jobs SET status='paused',phase='duplicate',detail=?,checkpoint_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='running'`, bookDuplicateDetail(duplicate), string(data), id, user)
			if err != nil {
				return err
			}
			if count, _ := result.RowsAffected(); count != 1 {
				return fmt.Errorf("could not pause job for duplicate confirmation")
			}
			return errBookCreationPaused
		}
	}
	if input.AutoChapters && !cp.ChaptersDone && (selectedStep == "" || selectedStep == "chapters" || cp.StepErrors["chapters"] == "") {
		if err := progress("chapters", "Researching chapter summaries"); err != nil {
			return err
		}
		result, err := service.SuggestBookChapters(ctx, m.Title, m.Author, m.ISBN, m.PublicationDate)
		if err != nil {
			cp.StepErrors["chapters"] = err.Error()
			cp.NeedsReview = true
		} else {
			cp.Chapters, cp.ChaptersDone = result.Chapters, true
			delete(cp.StepErrors, "chapters")
			if result.Warning != "" {
				cp.Warning = strings.TrimSpace(cp.Warning + " " + result.Warning)
			}
		}
		if err = checkpoint(); err != nil {
			return err
		}
	}
	if cp.BookID == 0 {
		if err := progress("save", "Saving book for review"); err != nil {
			return err
		}
		chapters, err := json.Marshal(cp.Chapters)
		if err != nil {
			return err
		}
		if cp.Chapters == nil {
			chapters = []byte("[]")
		}
		tx, err := libraryTransaction(req)
		if err != nil {
			return err
		}
		var existing int64
		err = tx.QueryRowContext(ctx, `SELECT id FROM books WHERE user_id=? AND batch_key=?`, user, input.RequestKey).Scan(&existing)
		if err == sql.ErrNoRows {
			var result sql.Result
			coverID, review := cp.OriginalID, true
			var shelfID, shelfSectionID *int64
			if input.Book != nil {
				coverID = cp.CoverID
				shelfID, shelfSectionID = input.Book.ShelfID, input.Book.ShelfSectionID
			}
			result, err = tx.ExecContext(ctx, `INSERT INTO books(user_id,title,author,description,isbn,publication_date,shelf_id,shelf_section_id,cover_image_id,original_image_id,total_pages,review_required,batch_key,review_warning,chapter_summaries) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, user, m.Title, m.Author, m.Description, m.ISBN, m.PublicationDate, shelfID, shelfSectionID, nullableLibraryImage(coverID), nullableLibraryImage(cp.OriginalID), nullableLibraryPageCount(m.PageCount), review, input.RequestKey, cp.Warning, string(chapters))
			if err == nil {
				existing, err = result.LastInsertId()
				if err == nil {
					_, err = garden.EnsureNumeric(ctx, tx, int64(user), "zapohteh", "book", existing)
				}
			}
			if err == nil && input.Book != nil {
				for _, group := range []struct {
					table, membership, column string
					ids                       []int64
				}{{"subjects", "book_subject_memberships", "subject_id", input.Book.CategoryIDs}, {"book_lists", "book_list_memberships", "list_id", input.Book.ListIDs}} {
					for _, groupID := range group.ids {
						var found int64
						if err = tx.QueryRowContext(ctx, `SELECT id FROM `+group.table+` WHERE id=? AND user_id=?`, groupID, user).Scan(&found); err != nil {
							break
						}
						_, err = tx.ExecContext(ctx, `INSERT IGNORE INTO `+group.membership+` (user_id,book_id,`+group.column+`) VALUES(?,?,?)`, user, existing, groupID)
						if err != nil {
							break
						}
					}
					if err != nil {
						break
					}
				}
			}
		}
		if err == nil {
			_, err = tx.ExecContext(ctx, `UPDATE course_jobs SET result_book_id=? WHERE id=? AND user_id=?`, existing, id, user)
		}
		if err == nil {
			err = tx.Commit()
		} else {
			_ = tx.Rollback()
		}
		if err != nil {
			return err
		}
		cp.BookID = existing
		if err = checkpoint(); err != nil {
			return err
		}
	}
	if cp.ChaptersDone && input.AutoChapters && cp.BookID != 0 {
		chapters, err := json.Marshal(cp.Chapters)
		if err != nil {
			return err
		}
		if _, err = RouterConfig.DB.Conn.ExecContext(ctx, `UPDATE books SET chapter_summaries=? WHERE id=? AND user_id=? AND review_required=1`, string(chapters), cp.BookID, user); err != nil {
			return err
		}
	}
	if input.AutoSubjects && !cp.SubjectsDone && (selectedStep == "" || selectedStep == "subjects" || cp.StepErrors["subjects"] == "") {
		if err := progress("subjects", "Selecting subjects"); err != nil {
			return err
		}
		if err := classifyQueuedBook(ctx, req, user, cp.BookID, *m); err != nil {
			if cp.StepErrors == nil {
				cp.StepErrors = make(map[string]string)
			}
			cp.StepErrors["subjects"] = err.Error()
			cp.NeedsReview = true
		} else {
			cp.SubjectsDone = true
			delete(cp.StepErrors, "subjects")
		}
		if err := checkpoint(); err != nil {
			return err
		}
	}
	if input.Book != nil {
		if len(cp.StepErrors) > 0 {
			return fmt.Errorf("book saved for review; creation steps failed")
		}
		tx, err := RouterConfig.DB.Conn.BeginTx(ctx, nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		if !cp.NeedsReview {
			if _, err = tx.ExecContext(ctx, `UPDATE books SET review_required=0 WHERE id=? AND user_id=?`, cp.BookID, user); err != nil {
				return err
			}
		}
		for key, state := range cp.Steps {
			if state.Status == "running" {
				cp.Steps[key] = creationStep{Status: "succeeded"}
			}
		}
		if err = checkpoint(); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, `UPDATE course_jobs SET status='succeeded',phase='done',detail='Book saved',result_book_id=?,warning=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='running'`, cp.BookID, cp.Warning, id, user); err != nil {
			return err
		}
		return tx.Commit()
	}
	if cp.OriginalID == "" && (selectedStep == "" || selectedStep == "cover" || cp.StepErrors["cover"] == "") {
		if err := progress("cover", "Finding a likely web cover"); err != nil {
			return err
		}
		var err error
		webCover, webErr := findBookCover(ctx, m.Title, m.Author, m.ISBN)
		if webErr != nil {
			cp.Warning = appendBookWarning(cp.Warning, "No matching web cover was found online; an original AI cover will be generated.")
			if err = checkpoint(); err != nil {
				return err
			}
		} else {
			webCover, _, _, err = imagecompression.Process(ctx, webCover, ".png", "attachment")
			if err != nil {
				return err
			}
			cp.OriginalID, err = storeLibraryImage(req, webCover, "photo")
			if err != nil {
				return err
			}
			if err = checkpoint(); err != nil {
				return err
			}
		}
	}
	if cp.CoverID == "" && (selectedStep == "" || selectedStep == "cover" || cp.StepErrors["cover"] == "") {
		detail := "Reconstructing cover"
		if cp.OriginalID == "" {
			detail = "Creating cover"
		}
		if err := progress("cover", detail); err != nil {
			return err
		}
		var err error
		var referenceCover []byte
		if cp.OriginalID != "" {
			referenceCover, err = loadLibraryImage(req, cp.OriginalID)
			if err != nil {
				return err
			}
		}
		var data []byte
		var usedArtwork bool
		data, usedArtwork, err = service.ReconstructBookCover(ctx, referenceCover, m.Title, m.Author, input.Artistic)
		if err != nil {
			return err
		}
		data, err = libraryPNG(data)
		if err != nil {
			return err
		}
		data, _, _, err = imagecompression.Process(ctx, data, ".png", "cover")
		if err != nil {
			return err
		}
		kind := "reconstructed"
		if input.Artistic || usedArtwork {
			kind = "artistic"
		}
		if usedArtwork && !input.Artistic && cp.OriginalID != "" {
			cp.Warning = appendBookWarning(cp.Warning, "Original AI artwork was generated because the reference cover could not be reproduced safely.")
		}
		cp.CoverID, err = storeLibraryImage(req, data, kind)
		if err != nil {
			return err
		}
		if err = checkpoint(); err != nil {
			return err
		}
	}
	if cp.CoverID == "" {
		return fmt.Errorf("book saved for review; creation steps failed")
	}
	delete(cp.StepErrors, "cover")
	result, err := RouterConfig.DB.Conn.ExecContext(ctx, `UPDATE books SET original_image_id=?,cover_image_id=?,review_warning=? WHERE id=? AND user_id=? AND review_required=1 AND (original_image_id IS NULL OR original_image_id=?)`, cp.OriginalID, cp.CoverID, cp.Warning, cp.BookID, user, cp.OriginalID)
	if err != nil {
		return err
	}
	if count, _ := result.RowsAffected(); count != 1 {
		var exists int
		if err := RouterConfig.DB.Conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM books WHERE id=? AND user_id=? AND review_required=1 AND original_image_id=? AND cover_image_id=?`, cp.BookID, user, cp.OriginalID, cp.CoverID).Scan(&exists); err != nil || exists != 1 {
			return fmt.Errorf("book was changed or reviewed before cover was saved")
		}
	}
	if len(cp.StepErrors) > 0 {
		return fmt.Errorf("book saved for review; creation steps failed")
	}
	for key, state := range cp.Steps {
		if state.Status == "running" {
			cp.Steps[key] = creationStep{Status: "succeeded"}
		}
	}
	if err := checkpoint(); err != nil {
		return err
	}
	title := m.Title
	if runes := []rune(title); len(runes) > 255 {
		title = string(runes[:255])
	}
	tx, err := RouterConfig.DB.Conn.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if !cp.NeedsReview {
		if _, err = tx.ExecContext(ctx, `UPDATE books SET review_required=0 WHERE id=? AND user_id=?`, cp.BookID, user); err != nil {
			return err
		}
	}
	if _, err = tx.ExecContext(ctx, `UPDATE course_jobs SET status='succeeded',phase='done',detail='Book saved',title=?,result_book_id=?,warning=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=? AND status='running'`, title, cp.BookID, cp.Warning, id, user); err != nil {
		return err
	}
	return tx.Commit()
}

func classifyQueuedBook(ctx context.Context, req *http.Request, user uint, id int64, m lib.BookIdentification) error {
	branches, err := bookSubjectBranches(ctx, RouterConfig.DB.Conn, user)
	if err != nil {
		return err
	}
	existing, err := bookSubjectIDs(ctx, RouterConfig.DB.Conn, user, id)
	if err != nil {
		return err
	}
	ids, err := lib.NewOpenAIService().SelectBookSubjects(ctx, fmt.Sprintf("Book title: %s\nAuthor: %s\nDescription: %s\nISBN: %s\nPublication date: %s", m.Title, m.Author, m.Description, m.ISBN, m.PublicationDate), branches, existing, maxAutoBookSubjects)
	if err != nil {
		return err
	}
	tx, err := libraryTransaction(req)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	branches, err = bookSubjectBranches(ctx, tx, user)
	if err != nil {
		return err
	}
	existing, err = bookSubjectIDs(ctx, tx, user, id)
	if err != nil {
		return err
	}
	for _, subjectID := range lib.ValidBookSubjectLeaves(branches, existing, ids, maxAutoBookSubjects) {
		if _, err = tx.ExecContext(ctx, `INSERT IGNORE INTO book_subject_memberships(user_id,book_id,subject_id) SELECT b.user_id,b.id,s.id FROM books b JOIN subjects s ON s.user_id=b.user_id WHERE b.id=? AND b.user_id=? AND s.id=?`, id, user, subjectID); err != nil {
			return err
		}
	}
	return tx.Commit()
}
