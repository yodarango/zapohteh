package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"zapohteh/constants"
	"zapohteh/internal/lib"
	"zapohteh/internal/models"
	"zapohteh/internal/utils"
)

type courseJobInput struct {
	Source            string `json:"source"`
	Title             string `json:"title"`
	Input             string `json:"input"`
	URL               string `json:"url"`
	Level             string `json:"level"`
	Language          string `json:"language"`
	TranslateTo       string `json:"translateTo"`
	CleanText         bool   `json:"cleanText"`
	MaterialType      string `json:"materialType"`
	WritingStyle      string `json:"writingStyle"`
	SearchWeb         bool   `json:"searchWeb"`
	SubjectIDs        []int  `json:"subjectIds"`
	AutoSubjects      bool   `json:"autoSubjects"`
	NotifyEmail       bool   `json:"notifyEmail"`
	RequestKey        string `json:"requestKey"`
	TanjreenAudibleID int64  `json:"tanjreenAudibleId,omitempty"`
	OriginalFilename  string `json:"originalFilename,omitempty"`
}

// Prevent orphan cleanup from racing with a PDF upload before its job is recorded.
var jobUploadMutex sync.Mutex

type courseJob struct {
	ID                 int64    `json:"id"`
	Source             string   `json:"source"`
	Title              string   `json:"title"`
	Status             string   `json:"status"`
	Phase              string   `json:"phase"`
	Detail             string   `json:"detail"`
	Chapters           []string `json:"chapters"`
	Completed          []string `json:"completed"`
	Warning            string   `json:"warning"`
	Error              string   `json:"error"`
	CourseTitle        string   `json:"courseTitle"`
	NotifyEmail        bool     `json:"notifyEmail"`
	NotificationStatus string   `json:"notificationStatus"`
	TranslateTo        string   `json:"translateTo,omitempty"`
	CleanText          bool     `json:"cleanText,omitempty"`
	CreatedAt          string   `json:"createdAt"`
	BookID             *int64   `json:"bookId,omitempty"`
}

const jobColumns = `j.id, j.source, j.title, j.status, j.phase, j.detail, j.chapters_json, j.completed_json, j.warning, j.error, j.course_title, j.notify_email, COALESCE(n.status, ''), DATE_FORMAT(j.created_at, '%Y-%m-%d %H:%i:%s'), j.input_json, j.result_book_id`

func scanCourseJob(row interface{ Scan(...interface{}) error }) (courseJob, error) {
	var j courseJob
	var chapters, completed, inputJSON string
	err := row.Scan(&j.ID, &j.Source, &j.Title, &j.Status, &j.Phase, &j.Detail, &chapters, &completed, &j.Warning, &j.Error, &j.CourseTitle, &j.NotifyEmail, &j.NotificationStatus, &j.CreatedAt, &inputJSON, &j.BookID)
	if err != nil {
		return j, err
	}
	if err = json.Unmarshal([]byte(chapters), &j.Chapters); err != nil {
		return j, err
	}
	if err = json.Unmarshal([]byte(completed), &j.Completed); err != nil {
		return j, err
	}
	var input courseJobInput
	if err = json.Unmarshal([]byte(inputJSON), &input); err != nil {
		return j, err
	}
	j.TranslateTo = input.TranslateTo
	j.CleanText = input.CleanText
	return j, nil
}

func sendJobResponse(w http.ResponseWriter, status int, data interface{}, message string) {
	if status >= http.StatusBadRequest {
		log.Printf("API error response %d: %s", status, message)
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(models.HttpResponse{Success: message == "", Data: data, Error: message})
}

// jobUploadDir is outside the public content directory and must be on persistent storage.
func jobUploadDir() (string, error) {
	content, err := filepath.Abs(utils.ContentDir())
	if err != nil {
		return "", err
	}
	dir := strings.TrimSpace(os.Getenv("JOB_UPLOAD_DIR"))
	if dir == "" {
		dir = filepath.Join(filepath.Dir(content), ".course-job-uploads")
	}
	dir, err = filepath.Abs(dir)
	if err != nil {
		return "", err
	}
	rel, err := filepath.Rel(content, dir)
	if err != nil || rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator))) {
		return "", errors.New("JOB_UPLOAD_DIR must be outside CONTENT_DIR")
	}
	return dir, nil
}

func CourseJobsHandler(w http.ResponseWriter, r *http.Request) {
	user := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	db := RouterConfig.DB.Conn
	if r.Method == http.MethodGet {
		rows, err := db.Query(`SELECT `+jobColumns+` FROM course_jobs j LEFT JOIN course_job_notifications n ON n.job_id=j.id WHERE j.user_id=? AND j.dismissed=0 ORDER BY CASE WHEN j.status IN ('queued','running') THEN 0 ELSE 1 END, CASE WHEN j.status IN ('queued','running') THEN j.id END ASC, j.id DESC`, user.Id)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load creation jobs")
			return
		}
		defer rows.Close()
		jobs := []courseJob{}
		for rows.Next() {
			j, err := scanCourseJob(rows)
			if err != nil {
				sendJobResponse(w, 500, nil, "Could not load creation jobs")
				return
			}
			jobs = append(jobs, j)
		}
		if rows.Err() != nil {
			sendJobResponse(w, 500, nil, "Could not load creation jobs")
			return
		}
		sendJobResponse(w, 200, jobs, "")
		return
	}
	if r.Method != http.MethodPost {
		sendJobResponse(w, 405, nil, "Method not allowed")
		return
	}
	var input courseJobInput
	var uploadPath string
	if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/form-data") {
		jobUploadMutex.Lock()
		defer jobUploadMutex.Unlock()
		r.Body = http.MaxBytesReader(w, r.Body, maxSourceUploadSize+(1<<20))
		if err := r.ParseMultipartForm(1 << 20); err != nil {
			sendJobResponse(w, 400, nil, "Invalid upload or file exceeds 25 MB")
			return
		}
		defer r.MultipartForm.RemoveAll()
		file, header, err := r.FormFile("file")
		if err != nil {
			sendJobResponse(w, 400, nil, "A PDF file is required")
			return
		}
		defer file.Close()
		if !isPDFFile(header) {
			sendJobResponse(w, 400, nil, "Only PDF files are supported")
			return
		}
		input = courseJobInput{Source: "doc", Title: r.FormValue("title"), Language: r.FormValue("language"), TranslateTo: r.FormValue("translateTo"), CleanText: r.FormValue("cleanText") == "true", MaterialType: r.FormValue("materialType"), WritingStyle: r.FormValue("writingStyle"), SubjectIDs: parseIntList(r.FormValue("subjectIds")), AutoSubjects: r.FormValue("autoSubjects") == "true", NotifyEmail: r.FormValue("notifyEmail") == "true", RequestKey: r.FormValue("requestKey")}
		input.OriginalFilename = sourcePDFFilename(header.Filename)
		if strings.TrimSpace(input.Title) == "" {
			input.Title = strings.TrimSuffix(header.Filename, filepath.Ext(header.Filename))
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
		resolvedDir, resolveErr := filepath.EvalSymlinks(dir)
		content, contentErr := filepath.Abs(utils.ContentDir())
		if contentErr == nil {
			if resolvedContent, err := filepath.EvalSymlinks(content); err == nil {
				content = resolvedContent
			}
		}
		rel, relErr := filepath.Rel(content, resolvedDir)
		if resolveErr != nil || contentErr != nil || relErr != nil || rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(os.PathSeparator))) {
			sendJobResponse(w, 500, nil, "Upload storage is not configured safely")
			return
		}
		dir = resolvedDir
		tmp, err := os.CreateTemp(dir, "upload-*.pdf")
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
		size, copyErr := io.Copy(tmp, io.LimitReader(file, maxSourceUploadSize+1))
		closeErr := tmp.Close()
		if copyErr != nil || closeErr != nil || size == 0 || size > maxSourceUploadSize {
			sendJobResponse(w, 400, nil, "Invalid upload or file exceeds 25 MB")
			return
		}
	} else {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		if err := json.NewDecoder(r.Body).Decode(&input); err != nil {
			sendJobResponse(w, 400, nil, "Invalid job request")
			return
		}
		if input.TanjreenAudibleID != 0 {
			sendJobResponse(w, 400, nil, "Invalid job request")
			return
		}
	}
	if input.Source == "doc" || input.Source == "web" {
		input.Title = utils.ImportedTitleCase(input.Title)
	}
	input.Title = utils.SanitizeFilename(input.Title)
	if len(input.RequestKey) < 16 || len(input.RequestKey) > 128 {
		sendJobResponse(w, 400, nil, "A valid request key is required")
		return
	}
	if input.Source != "ai" && input.Source != "doc" && input.Source != "web" {
		sendJobResponse(w, 400, nil, "Invalid source")
		return
	}
	if (input.Source != "ai" && !models.ValidVirtualMaterialType(input.MaterialType)) || (input.Source == "ai" && input.MaterialType != "") {
		sendJobResponse(w, 400, nil, "Choose a Virtual material type: book, article, essay, or blog")
		return
	}
	if input.TranslateTo != "" && (input.Source == "ai" || !models.ValidImportTranslationLanguage(input.TranslateTo)) {
		sendJobResponse(w, 400, nil, "Choose a supported translation language for a Virtual")
		return
	}
	if input.CleanText && input.Source != "doc" {
		sendJobResponse(w, 400, nil, "Text cleanup is only available for PDF imports")
		return
	}
	if input.Source == "doc" && uploadPath == "" {
		sendJobResponse(w, 400, nil, "A PDF file is required")
		return
	}
	if input.Source == "ai" && (input.Title == "" || strings.TrimSpace(input.Input) == "") {
		sendJobResponse(w, 400, nil, "Title and topic are required")
		return
	}
	if input.Source == "web" && strings.TrimSpace(input.URL) == "" {
		sendJobResponse(w, 400, nil, "A URL is required")
		return
	}
	payload, err := json.Marshal(input)
	if err != nil {
		sendJobResponse(w, 400, nil, "Invalid job request")
		return
	}
	res, err := db.Exec(`INSERT INTO course_jobs (user_id,request_key,source,title,input_json,upload_path,notify_email) VALUES (?,?,?,?,?,?,?)`, user.Id, input.RequestKey, input.Source, input.Title, string(payload), uploadPath, input.NotifyEmail)
	if err != nil {
		var existingID int64
		if lookupErr := db.QueryRow(`SELECT id FROM course_jobs WHERE user_id=? AND request_key=?`, user.Id, input.RequestKey).Scan(&existingID); lookupErr == nil {
			sendJobResponse(w, http.StatusAccepted, map[string]int64{"id": existingID}, "")
			return
		}
		var collision int
		if input.Title != "" && db.QueryRow(`SELECT COUNT(*) FROM course_jobs WHERE user_id=? AND active_title=LOWER(?) AND status IN ('queued','running')`, user.Id, input.Title).Scan(&collision) == nil && collision > 0 {
			sendJobResponse(w, 409, nil, "A creation job with this title is already active")
		} else {
			log.Printf("could not queue course job: %v", err)
			sendJobResponse(w, 500, nil, "Could not queue course")
		}
		return
	}
	id, err := res.LastInsertId()
	uploadPath = ""
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not confirm job")
		return
	}
	sendJobResponse(w, http.StatusAccepted, map[string]int64{"id": id}, "")
}

func CourseJobHandler(w http.ResponseWriter, r *http.Request) {
	user := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		sendJobResponse(w, 404, nil, "Job not found")
		return
	}
	j, err := scanCourseJob(RouterConfig.DB.Conn.QueryRow(`SELECT `+jobColumns+` FROM course_jobs j LEFT JOIN course_job_notifications n ON n.job_id=j.id WHERE j.id=? AND j.user_id=?`, id, user.Id))
	if err == sql.ErrNoRows {
		sendJobResponse(w, 404, nil, "Job not found")
		return
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load job")
		return
	}
	sendJobResponse(w, 200, j, "")
}

// StartCourseJobWorkers must be called once per deployment, after database setup.
func StartCourseJobWorkers() error {
	db := RouterConfig.DB.Conn
	_, err := db.Exec(`UPDATE course_jobs SET status='interrupted', error=CASE WHEN source='book' THEN 'The server restarted during creation. Retry to continue from the last saved stage; an external AI request may be repeated.' ELSE 'The server restarted during creation. Partial content may remain; use a new title to try again.' END, updated_at=CURRENT_TIMESTAMP WHERE status='running'`)
	if err != nil {
		return err
	}
	if err := cleanupJobUploads(); err != nil {
		log.Printf("course upload cleanup: %v", err)
	}
	_, err = db.Exec(`UPDATE course_job_notifications SET status='pending' WHERE status='sending'`)
	if err != nil {
		return err
	}
	if _, err = db.Exec(`UPDATE collaboration_emails SET status='pending' WHERE status='sending'`); err != nil {
		return err
	}
	// Cleanup can wait for an external callback for a long time. Keep other
	// creation jobs moving while bounding concurrent processing.
	for i := 0; i < 3; i++ {
		go func() {
			for {
				if err := processCourseJob(); err != nil {
					log.Printf("course job worker: %v", err)
				}
				time.Sleep(2 * time.Second)
			}
		}()
	}
	go func() {
		for {
			if err := cleanupJobUploads(); err != nil {
				log.Printf("course upload cleanup: %v", err)
			}
			time.Sleep(time.Hour)
		}
	}()
	go func() {
		for {
			if err := processCourseNotification(); err != nil {
				log.Printf("course notification worker: %v", err)
			}
			if err := processCollaborationEmail(); err != nil {
				log.Printf("collaboration email worker: %v", err)
			}
			time.Sleep(5 * time.Second)
		}
	}()
	return nil
}

func cleanupJobUploads() error {
	jobUploadMutex.Lock()
	defer jobUploadMutex.Unlock()
	db := RouterConfig.DB.Conn
	rows, err := db.Query(`SELECT id, upload_path FROM course_jobs WHERE upload_path<>'' AND ((source<>'book' AND status IN ('interrupted','failed','succeeded','canceled')) OR (source='book' AND (status IN ('succeeded','canceled') OR (dismissed=1 AND status IN ('failed','interrupted')))))`)
	if err != nil {
		return err
	}
	type upload struct {
		id   int64
		path string
	}
	var uploads []upload
	for rows.Next() {
		var u upload
		if err := rows.Scan(&u.id, &u.path); err != nil {
			rows.Close()
			return err
		}
		uploads = append(uploads, u)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	rows.Close()
	for _, u := range uploads {
		if err := os.Remove(u.path); err != nil && !os.IsNotExist(err) {
			log.Printf("course job %d upload cleanup: %v", u.id, err)
			continue
		}
		if _, err := db.Exec(`UPDATE course_jobs SET upload_path='' WHERE id=?`, u.id); err != nil {
			return err
		}
	}
	dir, err := jobUploadDir()
	if err != nil {
		return err
	}
	entries, err := os.ReadDir(dir)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasPrefix(entry.Name(), "upload-") {
			continue
		}
		info, err := entry.Info()
		if err != nil || time.Since(info.ModTime()) < 24*time.Hour {
			continue
		}
		path := filepath.Join(dir, entry.Name())
		var count int
		if err := db.QueryRow(`SELECT COUNT(*) FROM course_jobs WHERE upload_path=?`, path).Scan(&count); err != nil {
			return err
		}
		if count == 0 {
			if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
				log.Printf("orphan upload cleanup: %v", err)
			}
		}
	}
	return nil
}

func processCourseJob() error {
	db := RouterConfig.DB.Conn
	var id int64
	var userID uint
	var payload, uploadPath, source string
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	err = tx.QueryRow(`SELECT j.id,j.user_id,j.input_json,j.upload_path,j.source FROM course_jobs j JOIN users u ON u.id=j.user_id WHERE j.status='queued' AND NOT EXISTS (SELECT 1 FROM course_jobs active WHERE active.user_id=j.user_id AND active.status='running') AND NOT EXISTS (SELECT 1 FROM course_jobs earlier WHERE earlier.user_id=j.user_id AND earlier.status='queued' AND earlier.id<j.id) ORDER BY j.id LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&id, &userID, &payload, &uploadPath, &source)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE course_jobs SET status='running',phase='starting',updated_at=CURRENT_TIMESTAMP WHERE id=?`, id); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if source == "book" {
		err = runBookCreationJob(id, userID, payload, uploadPath)
	} else {
		var input courseJobInput
		err = json.Unmarshal([]byte(payload), &input)
		if err == nil {
			err = runCourseJob(id, userID, input, uploadPath)
		}
	}
	if err != nil {
		log.Printf("course job %d failed: %v", id, err)
		if _, updateErr := db.Exec(`UPDATE course_jobs SET status='failed', error=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`, err.Error(), id); updateErr != nil {
			return updateErr
		}
	}
	if uploadPath != "" && (source != "book" || err == nil) {
		if removeErr := os.Remove(uploadPath); removeErr != nil && !os.IsNotExist(removeErr) {
			log.Printf("course job %d: upload cleanup: %v", id, removeErr)
		} else {
			_, _ = db.Exec(`UPDATE course_jobs SET upload_path='' WHERE id=?`, id)
		}
	}
	return nil
}

func runCourseJob(id int64, userID uint, input courseJobInput, uploadPath string) error {
	db := RouterConfig.DB.Conn
	update := func(query string, args ...interface{}) {
		args = append(args, id)
		if _, err := db.Exec(query, args...); err != nil {
			log.Printf("course job %d progress: %v", id, err)
		}
	}
	progress := func(phase, detail string) {
		update(`UPDATE course_jobs SET phase=?,detail=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`, phase, detail)
	}
	var importedCover string
	if input.TanjreenAudibleID != 0 {
		if err := db.QueryRow(`SELECT title,material_type,COALESCE(cover_image_path,'') FROM audibles WHERE id=? AND user_id=?`, input.TanjreenAudibleID, userID).Scan(&input.Title, &input.MaterialType, &importedCover); err != nil {
			return fmt.Errorf("could not load the imported audible: %w", err)
		}
		rows, err := db.Query(`SELECT subject_id FROM audible_subject_memberships WHERE user_id=? AND audible_id=? ORDER BY subject_id`, userID, input.TanjreenAudibleID)
		if err != nil {
			return fmt.Errorf("could not load audible subjects: %w", err)
		}
		input.SubjectIDs = nil
		for rows.Next() {
			var subject int
			if err = rows.Scan(&subject); err != nil {
				break
			}
			input.SubjectIDs = append(input.SubjectIDs, subject)
		}
		if err == nil {
			err = rows.Err()
		}
		rows.Close()
		if err != nil {
			return fmt.Errorf("could not load audible subjects: %w", err)
		}
		input.AutoSubjects = false
	}
	research := models.Research{Title: input.Title, Topic: input.Input, Level: input.Level, Language: input.Language, WritingStyle: input.WritingStyle, SearchWeb: input.SearchWeb, SubjectIDs: input.SubjectIDs, UserID: userID, SkipCoverGeneration: input.TanjreenAudibleID != 0}
	if input.Source != "ai" {
		research.SourceType = input.Source
		progress("extract", "Extracting source content")
		var err error
		extractProgress := func(phase, detail string) { progress("extract", detail) }
		if input.Source == "doc" {
			var data []byte
			data, err = os.ReadFile(uploadPath)
			if err == nil {
				if input.TanjreenAudibleID != 0 {
					research.SourceContent = string(data)
				} else {
					err = research.ExtractPDFSource(data, extractProgress)
				}
			}
		} else {
			err = research.ExtractWebSource(input.URL, extractProgress)
		}
		if err != nil {
			return err
		}
		if research.Title == "" {
			research.Title = research.SourceTitle
		}
		if research.Title == "" {
			research.Title = titleFromURL(input.URL)
		}
		research.Title = utils.SanitizeFilename(utils.ImportedTitleCase(research.Title))
		if research.Title == "" {
			research.Title = "Imported Lesson"
		}
		research.Topic = research.Title
		if input.CleanText {
			progress("clean", "Cleaning extracted text with Tanjreen")
			research.SourceContent, err = cleanCourseJobText(research.Title, research.SourceContent, progress)
			if err != nil {
				return err
			}
		}
		if input.TranslateTo != "" {
			research.Language = input.TranslateTo
		}
	}
	progress("reserve", "Reserving course title")
	if err := models.CreateImportedCourse(userID, research.Title, research.Language, input.Source, input.MaterialType); err != nil {
		return err
	}
	if input.Source == "doc" && input.TanjreenAudibleID == 0 {
		progress("reserve", "Saving original PDF to assets")
		file, err := os.Open(uploadPath)
		if err != nil {
			return fmt.Errorf("could not open original PDF for assets: %w", err)
		}
		name := input.OriginalFilename
		if name == "" {
			name = research.Title + ".pdf"
		}
		err = saveSourcePDF(context.Background(), userID, research.Title, name, file)
		closeErr := file.Close()
		if err != nil {
			return fmt.Errorf("could not save original PDF to assets: %w", err)
		}
		if closeErr != nil {
			return fmt.Errorf("could not close original PDF: %w", closeErr)
		}
	}
	if input.TanjreenAudibleID != 0 {
		if err := models.SetCoverImagePath(userID, research.Title, importedCover); err != nil {
			return err
		}
	}
	if input.Source == "web" {
		if err := research.SaveWebSourceImages(func(_ string, detail string) { progress("extract", detail) }); err != nil {
			return err
		}
	}
	if input.TranslateTo != "" {
		progress("translate", fmt.Sprintf("Translating into %s", input.TranslateTo))
		if err := research.TranslateSource(input.TranslateTo, func(current, total int) {
			progress("translate", fmt.Sprintf("Translating into %s (%d of %d)", input.TranslateTo, current, total))
		}); err != nil {
			return err
		}
	}
	chapters, completed := []string{}, []string{}
	research.OnChapters = func(items []string) {
		chapters = items
		encoded, _ := json.Marshal(chapters)
		update(`UPDATE course_jobs SET phase='research',chapters_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`, string(encoded))
	}
	research.OnChapterDone = func(chapter string) {
		completed = append(completed, chapter)
		encoded, _ := json.Marshal(completed)
		update(`UPDATE course_jobs SET completed_json=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`, string(encoded))
	}
	research.OnCoverImage = func(phase, detail string) {
		if phase == "error" {
			update(`UPDATE course_jobs SET phase='thumbnail',warning=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`, detail)
		} else {
			progress("thumbnail", "Creating thumbnail")
		}
	}
	progress("chapters", "Preparing chapters")
	if err := research.Run(); err != nil {
		return err
	}
	if input.CleanText {
		result, err := db.Exec(`UPDATE courses SET text_cleaned=TRUE WHERE user_id=? AND title=?`, userID, research.Title)
		if err != nil {
			return fmt.Errorf("could not record PDF cleanup: %w", err)
		}
		if count, err := result.RowsAffected(); err != nil || count != 1 {
			return fmt.Errorf("could not record PDF cleanup")
		}
	}
	if len(input.SubjectIDs) > 0 {
		if err := models.SetCourseSubjects(userID, research.Title, input.SubjectIDs); err != nil {
			return err
		}
	}
	if input.TanjreenAudibleID != 0 {
		tx, err := db.Begin()
		if err != nil {
			return err
		}
		defer tx.Rollback()
		result, err := tx.Exec(`INSERT INTO content_links (user_id,virtual_id,audible_id) SELECT ?,c.id,a.id FROM courses c JOIN audibles a ON a.user_id=c.user_id WHERE c.user_id=? AND c.title=? AND a.id=?`, userID, userID, research.Title, input.TanjreenAudibleID)
		if err != nil {
			return fmt.Errorf("virtual created but could not link it to the audible: %w", err)
		}
		if count, err := result.RowsAffected(); err != nil || count != 1 {
			return fmt.Errorf("virtual created but the audible could not be linked")
		}
		if err = models.ReconcileLinkedStatus(context.Background(), tx, userID, "audible", input.TanjreenAudibleID); err != nil {
			return err
		}
		if err = tx.Commit(); err != nil {
			return err
		}
	}
	if input.AutoSubjects {
		progress("subjects", "Selecting subjects with AI")
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
		ids, classifyErr := classifySubjects(ctx, userID, lessonClassificationDetails(research, input))
		cancel()
		if classifyErr == nil && len(ids) > 0 {
			tx, txErr := db.Begin()
			classifyErr = txErr
			if classifyErr == nil {
				for _, subjectID := range ids {
					_, classifyErr = tx.Exec(`INSERT IGNORE INTO course_subjects(course_id,subject_id) SELECT c.id,s.id FROM courses c JOIN subjects s ON s.user_id=c.user_id WHERE c.user_id=? AND c.title=? AND s.id=?`, userID, research.Title, subjectID)
					if classifyErr != nil {
						break
					}
				}
				if classifyErr == nil {
					classifyErr = tx.Commit()
				} else {
					tx.Rollback()
				}
			}
		}
		if classifyErr != nil {
			log.Printf("course job %d automatic subjects: %v", id, classifyErr)
			update(`UPDATE course_jobs SET warning=CONCAT(CASE WHEN warning='' THEN '' ELSE CONCAT(warning, ' ') END, 'Automatic subject selection failed; choose subjects manually.'),updated_at=CURRENT_TIMESTAMP WHERE id=?`)
		}
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec(`UPDATE course_jobs SET status='succeeded',phase='done',detail='',course_title=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`, research.Title, id); err != nil {
		return err
	}
	if input.NotifyEmail {
		if _, err = tx.Exec(`INSERT INTO course_job_notifications(job_id) VALUES (?)`, id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func processCourseNotification() error {
	db := RouterConfig.DB.Conn
	var id int64
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	err = tx.QueryRow(`SELECT job_id FROM course_job_notifications WHERE status='pending' AND next_attempt_at<=CURRENT_TIMESTAMP ORDER BY job_id LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&id)
	if err == sql.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	var email, firstName, title, source string
	if _, err := tx.Exec(`UPDATE course_job_notifications SET status='sending',attempts=attempts+1 WHERE job_id=?`, id); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	var attempts int
	if err = db.QueryRow(`SELECT u.email,u.first_name,j.course_title,j.source,n.attempts FROM course_jobs j JOIN users u ON u.id=j.user_id JOIN course_job_notifications n ON n.job_id=j.id WHERE j.id=?`, id).Scan(&email, &firstName, &title, &source, &attempts); err != nil {
		_, _ = db.Exec(`UPDATE course_job_notifications SET status='pending',next_attempt_at=DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE) WHERE job_id=?`, id)
		return err
	}
	err = lib.NewEmailService().SendCourseReadyEmail(email, firstName, title, models.IsVirtualSource(source))
	if err != nil {
		status := "pending"
		if attempts >= 3 {
			status = "failed"
		}
		_, updateErr := db.Exec(`UPDATE course_job_notifications SET status=?,last_error=?,next_attempt_at=DATE_ADD(CURRENT_TIMESTAMP, INTERVAL 5 MINUTE) WHERE job_id=?`, status, err.Error(), id)
		if updateErr != nil {
			return updateErr
		}
		return fmt.Errorf("job %d email: %w", id, err)
	}
	_, err = db.Exec(`UPDATE course_job_notifications SET status='sent',last_error='' WHERE job_id=?`, id)
	return err
}
