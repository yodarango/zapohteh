package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sort"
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
	Author            string `json:"author"`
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
	ID                 int64                   `json:"id"`
	Source             string                  `json:"source"`
	Title              string                  `json:"title"`
	Status             string                  `json:"status"`
	Phase              string                  `json:"phase"`
	Detail             string                  `json:"detail"`
	Chapters           []string                `json:"chapters"`
	Completed          []string                `json:"completed"`
	Warning            string                  `json:"warning"`
	Error              string                  `json:"error"`
	CourseTitle        string                  `json:"courseTitle"`
	NotifyEmail        bool                    `json:"notifyEmail"`
	NotificationStatus string                  `json:"notificationStatus"`
	TranslateTo        string                  `json:"translateTo,omitempty"`
	CleanText          bool                    `json:"cleanText,omitempty"`
	CreatedAt          string                  `json:"createdAt"`
	BookID             *int64                  `json:"bookId,omitempty"`
	StepErrors         map[string]string       `json:"stepErrors,omitempty"`
	Steps              map[string]creationStep `json:"steps,omitempty"`
	Duplicate          *bookDuplicate          `json:"duplicate,omitempty"`
	BookReference      string                  `json:"bookReference,omitempty"`
	BookHasCover       bool                    `json:"bookHasCover,omitempty"`
}

const jobColumns = `j.id, j.source, j.title, j.status, j.phase, j.detail, j.chapters_json, j.completed_json, j.warning, j.error, j.course_title, j.notify_email, COALESCE(n.status, ''), DATE_FORMAT(j.created_at, '%Y-%m-%d %H:%i:%s.%f'), j.input_json, j.result_book_id, j.checkpoint_json, j.upload_path`

type narrationQueueJob struct {
	ID               string `json:"id"`
	Type             string `json:"type"`
	Source           string `json:"source"`
	CourseTitle      string `json:"courseTitle"`
	Status           string `json:"status"`
	Phase            string `json:"phase"`
	Progress         int    `json:"progress"`
	RemainingSeconds *int64 `json:"remainingSeconds"`
	Error            string `json:"error"`
	CreatedAt        string `json:"createdAt"`
}

type audibleLinkQueueJob struct {
	ID               string `json:"id"`
	Type             string `json:"type"`
	Title            string `json:"title"`
	Status           string `json:"status"`
	Phase            string `json:"phase"`
	Progress         int    `json:"progress"`
	RemainingSeconds *int64 `json:"remainingSeconds"`
	Error            string `json:"error"`
	Warning          string `json:"warning"`
	AudibleID        *int64 `json:"audibleId,omitempty"`
	CreatedAt        string `json:"createdAt"`
}

func scanCourseJob(row interface{ Scan(...interface{}) error }) (courseJob, error) {
	var j courseJob
	var chapters, completed, inputJSON, checkpointJSON, uploadPath string
	err := row.Scan(&j.ID, &j.Source, &j.Title, &j.Status, &j.Phase, &j.Detail, &chapters, &completed, &j.Warning, &j.Error, &j.CourseTitle, &j.NotifyEmail, &j.NotificationStatus, &j.CreatedAt, &inputJSON, &j.BookID, &checkpointJSON, &uploadPath)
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
	if j.Source == "book" {
		var checkpoint bookCreationCheckpoint
		if err := json.Unmarshal([]byte(checkpointJSON), &checkpoint); err != nil {
			return j, err
		}
		j.StepErrors = checkpoint.StepErrors
		j.Steps = checkpoint.Steps
		j.Duplicate = checkpoint.Duplicate
		// The queue shows a cover thumbnail for submitted pictures, or the
		// reference text for reference-based jobs, so the item is recognizable.
		var bookInput bookCreationInput
		_ = json.Unmarshal([]byte(inputJSON), &bookInput)
		j.BookReference = bookInput.Reference
		if bookInput.Reference == "" {
			manualCover := bookInput.Book != nil && bookInput.Book.OriginalImageID != ""
			j.BookHasCover = uploadPath != "" || checkpoint.OriginalID != "" || manualCover
		}
	} else {
		var checkpoint courseCreationCheckpoint
		if err := json.Unmarshal([]byte(checkpointJSON), &checkpoint); err != nil {
			return j, err
		}
		j.Steps = checkpoint.Steps
	}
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
		limit := 50
		offset := 0
		if raw := r.URL.Query().Get("limit"); raw != "" {
			if n, err := strconv.Atoi(raw); err == nil {
				if n < 1 {
					n = 50
				} else if n > 200 {
					n = 200
				}
				limit = n
			}
		}
		if raw := r.URL.Query().Get("offset"); raw != "" {
			if n, err := strconv.Atoi(raw); err == nil && n > 0 {
				offset = n
			}
		}
		rows, err := db.Query(`SELECT `+jobColumns+` FROM course_jobs j LEFT JOIN course_job_notifications n ON n.job_id=j.id WHERE j.user_id=? AND j.dismissed=0 ORDER BY CASE WHEN j.status IN ('queued','running','paused') THEN 0 ELSE 1 END, CASE WHEN j.status IN ('queued','running','paused') THEN j.id END ASC, j.id DESC`, user.Id)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load creation jobs")
			return
		}
		type queueEntry struct {
			job       interface{}
			createdAt string
			active    bool
		}
		jobs := []queueEntry{}
		for rows.Next() {
			j, err := scanCourseJob(rows)
			if err != nil {
				rows.Close()
				sendJobResponse(w, 500, nil, "Could not load creation jobs")
				return
			}
			jobs = append(jobs, queueEntry{j, j.CreatedAt, j.Status == "running" || j.Status == "queued" || j.Status == "paused"})
		}
		if rows.Err() != nil {
			rows.Close()
			sendJobResponse(w, 500, nil, "Could not load creation jobs")
			return
		}
		rows.Close()
		rows, err = db.Query(`SELECT v.id,c.source,c.title,v.status,v.phase,v.progress,v.remaining_seconds,v.error,DATE_FORMAT(v.created_at, '%Y-%m-%d %H:%i:%s.%f') FROM virtual_narrations v JOIN courses c ON c.id=v.course_id WHERE c.user_id=? AND v.dismissed=0`, user.Id)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load narration jobs")
			return
		}
		for rows.Next() {
			j := narrationQueueJob{Type: "narration"}
			if err := rows.Scan(&j.ID, &j.Source, &j.CourseTitle, &j.Status, &j.Phase, &j.Progress, &j.RemainingSeconds, &j.Error, &j.CreatedAt); err != nil {
				rows.Close()
				sendJobResponse(w, 500, nil, "Could not load narration jobs")
				return
			}
			if j.Status == "completed" {
				j.Status = "succeeded"
			}
			jobs = append(jobs, queueEntry{j, j.CreatedAt, j.Status == "running"})
		}
		if rows.Err() != nil {
			rows.Close()
			sendJobResponse(w, 500, nil, "Could not load narration jobs")
			return
		}
		rows.Close()
		rows, err = db.Query(`SELECT id,title,status,phase,progress,remaining_seconds,error,warning,audible_id,DATE_FORMAT(created_at,'%Y-%m-%d %H:%i:%s.%f') FROM audible_link_jobs WHERE user_id=? AND dismissed=0`, user.Id)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load link narration jobs")
			return
		}
		defer rows.Close()
		for rows.Next() {
			j := audibleLinkQueueJob{Type: "audible-link"}
			if err := rows.Scan(&j.ID, &j.Title, &j.Status, &j.Phase, &j.Progress, &j.RemainingSeconds, &j.Error, &j.Warning, &j.AudibleID, &j.CreatedAt); err != nil {
				sendJobResponse(w, 500, nil, "Could not load link narration jobs")
				return
			}
			if j.Status == "completed" {
				j.Status = "succeeded"
			}
			jobs = append(jobs, queueEntry{j, j.CreatedAt, j.Status == "running"})
		}
		if rows.Err() != nil {
			sendJobResponse(w, 500, nil, "Could not load link narration jobs")
			return
		}
		sort.SliceStable(jobs, func(i, j int) bool {
			if jobs[i].active != jobs[j].active {
				return jobs[i].active
			}
			if jobs[i].active {
				return jobs[i].createdAt < jobs[j].createdAt
			}
			return jobs[i].createdAt > jobs[j].createdAt
		})
		total := len(jobs)
		start := offset
		if start > total {
			start = total
		}
		end := start + limit
		if end > total {
			end = total
		}
		page := jobs[start:end]
		result := make([]interface{}, 0, len(page))
		for _, job := range page {
			result = append(result, job.job)
		}
		sendJobResponse(w, 200, map[string]any{
			"jobs":    result,
			"total":   total,
			"hasMore": end < total,
		}, "")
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
		input = courseJobInput{Source: "doc", Title: r.FormValue("title"), Author: r.FormValue("author"), Language: r.FormValue("language"), TranslateTo: r.FormValue("translateTo"), CleanText: r.FormValue("cleanText") == "true", MaterialType: r.FormValue("materialType"), WritingStyle: r.FormValue("writingStyle"), SubjectIDs: parseIntList(r.FormValue("subjectIds")), AutoSubjects: r.FormValue("autoSubjects") == "true", NotifyEmail: r.FormValue("notifyEmail") == "true", RequestKey: r.FormValue("requestKey")}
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
	input.Author = strings.TrimSpace(input.Author)
	if len([]rune(input.Author)) > 500 || (input.Source == "ai" && input.Author != "") {
		sendJobResponse(w, 400, nil, "Invalid author")
		return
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
	_, err := db.Exec(`UPDATE course_jobs SET status='interrupted', error='The server restarted during creation. Retry to continue from saved steps; an external request may be repeated.', updated_at=CURRENT_TIMESTAMP WHERE status='running'`)
	if err != nil {
		return err
	}
	if _, err = db.Exec(`UPDATE courses c JOIN course_jobs j ON j.id=c.creation_job_id SET c.review_required=1 WHERE j.status='interrupted'`); err != nil {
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
	rows, err := db.Query(`SELECT id, upload_path FROM course_jobs WHERE upload_path<>'' AND (status IN ('succeeded','canceled') OR (dismissed=1 AND status IN ('failed','interrupted')))`)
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
	if err != nil && errors.Is(err, errBookCreationPaused) {
		return nil
	}
	if err != nil {
		log.Printf("course job %d failed: %v", id, err)
		if source != "book" {
			if _, updateErr := db.Exec(`UPDATE courses SET review_required=1 WHERE creation_job_id=? AND user_id=?`, id, userID); updateErr != nil {
				return updateErr
			}
		}
		if _, updateErr := db.Exec(`UPDATE course_jobs SET status='failed', error=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`, err.Error(), id); updateErr != nil {
			return updateErr
		}
	}
	if uploadPath != "" && err == nil {
		if removeErr := os.Remove(uploadPath); removeErr != nil && !os.IsNotExist(removeErr) {
			log.Printf("course job %d: upload cleanup: %v", id, removeErr)
		} else {
			_, _ = db.Exec(`UPDATE course_jobs SET upload_path='' WHERE id=?`, id)
		}
	}
	return nil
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
