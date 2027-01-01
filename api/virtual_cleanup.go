package api

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"fmt"
	"log"
	"net/http"
	"strings"
	"sync"

	"zapohteh/constants"
	"zapohteh/internal/models"
)

var virtualCleanupMu sync.Mutex

// cleanupProgress is retained so the route payload shape stays stable; local
// cleanup reports progress directly against the virtual_cleanups row.
type cleanupProgress struct {
	Phase            string `json:"phase"`
	CompletedChunks  int    `json:"completedChunks"`
	TotalChunks      int    `json:"totalChunks"`
	RemainingSeconds *int   `json:"remainingSeconds"`
}

func VirtualCleanupHandler(w http.ResponseWriter, r *http.Request) {
	user, ok := r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser)
	if !ok {
		sendJobResponse(w, 401, nil, "Authentication required")
		return
	}
	topic := r.URL.Query().Get("topic")
	owner, courseID, role, err := models.ResolveCourseAccess(user.Id, topic)
	if err != nil {
		sendJobResponse(w, 404, nil, "Virtual not found")
		return
	}
	source, err := models.CourseSourceByID(courseID)
	if err != nil || !models.IsVirtualSource(source) || role != models.CourseRoleOwner {
		sendJobResponse(w, 403, nil, "Only the owner can clean up a Virtual")
		return
	}
	virtualCleanupMu.Lock()
	defer virtualCleanupMu.Unlock()
	conn := models.ModelsRepo.DB.Conn
	textCleaned, err := models.VirtualTextCleaned(courseID)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not check cleanup status")
		return
	}
	if _, err := conn.Exec(`UPDATE virtual_cleanups SET status = 'failed', error = 'Cleanup timed out. Please try again.' WHERE course_id = ? AND status = 'running' AND created_at < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 2 HOUR)`, courseID); err != nil {
		sendJobResponse(w, 500, nil, "Could not check cleanup status")
		return
	}
	var id, status, message string
	var progress int
	var phase string
	var remaining sql.NullInt64
	err = conn.QueryRow(`SELECT id, status, error, progress, phase, remaining_seconds FROM virtual_cleanups WHERE course_id = ? ORDER BY (status = 'running') DESC, created_at DESC, id DESC LIMIT 1`, courseID).Scan(&id, &status, &message, &progress, &phase, &remaining)
	if err != nil && err != sql.ErrNoRows {
		sendJobResponse(w, 500, nil, "Could not check cleanup status")
		return
	}
	if r.Method == http.MethodGet || status == "running" {
		var remainingSeconds interface{}
		if remaining.Valid {
			remainingSeconds = remaining.Int64
		}
		sendJobResponse(w, 200, map[string]interface{}{"id": id, "status": status, "error": message, "progress": progress, "phase": phase, "remainingSeconds": remainingSeconds, "textCleaned": textCleaned}, "")
		return
	}
	research := models.Research{Title: topic, UserID: owner}
	content, err := research.ReadContent()
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not read Virtual content")
		return
	}
	if strings.TrimSpace(content) == "" {
		sendJobResponse(w, 400, nil, "This Virtual has no text to clean up")
		return
	}
	bibliography, err := research.ReadBibliography()
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not read Virtual bibliography")
		return
	}
	revision := models.ContentRevision(content, bibliography)
	pages, err := models.LoadVirtualPages(courseID)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not read Virtual pages")
		return
	}
	if len(pages) == 0 {
		// Legacy Virtuals predate the page model; clean their whole document as
		// one page so they still benefit from local cleanup.
		pages = []models.VirtualPage{{PageNumber: 1, Content: content}}
	}
	random := make([]byte, 16)
	if _, err := rand.Read(random); err != nil {
		sendJobResponse(w, 500, nil, "Could not initialize cleanup")
		return
	}
	id = hex.EncodeToString(random)
	if _, err := conn.Exec(`INSERT INTO virtual_cleanups (id, course_id, revision, token_hash, status, phase) VALUES (?, ?, ?, '', 'running', 'queued')`, id, courseID, revision); err != nil {
		sendJobResponse(w, 409, nil, "Could not start cleanup; another cleanup may be running")
		return
	}
	go runLocalVirtualCleanup(id, courseID, pages)
	sendJobResponse(w, http.StatusAccepted, map[string]interface{}{"id": id, "status": "running", "progress": 0, "phase": "queued", "remainingSeconds": nil, "textCleaned": textCleaned}, "")
}

// runLocalVirtualCleanup cleans each page locally and replaces the stored pages
// without ever contacting Tangereen.
func runLocalVirtualCleanup(id string, courseID int, pages []models.VirtualPage) {
	conn := models.ModelsRepo.DB.Conn
	fail := func(err error) {
		log.Printf("Virtual cleanup %s failed: %v", id, err)
		if _, updateErr := conn.Exec(`UPDATE virtual_cleanups SET status='failed', phase='failed', error=?, remaining_seconds=NULL WHERE id=? AND status='running'`, err.Error(), id); updateErr != nil {
			log.Printf("Virtual cleanup %s could not record failure: %v", id, updateErr)
		}
	}

	var pdfCount *int
	if err := conn.QueryRow(`SELECT pdf_page_count FROM virtuals WHERE course_id=?`, courseID).Scan(&pdfCount); err != nil {
		if err != sql.ErrNoRows {
			fail(err)
			return
		}
	}
	chapters, err := models.LoadVirtualChapters(courseID)
	if err != nil {
		fail(err)
		return
	}
	cleaned, err := models.CleanVirtualPages(pages, func(done, total int) {
		progress := 0
		if total > 0 {
			progress = done * 95 / total
		}
		phase := "cleaning"
		if done == total {
			progress, phase = 95, "finalizing"
		}
		if _, err := conn.Exec(`UPDATE virtual_cleanups SET progress=GREATEST(progress, ?), phase=? WHERE id=? AND status='running'`, progress, phase, id); err != nil {
			log.Printf("Virtual cleanup %s could not save progress: %v", id, err)
		}
	})
	if err != nil {
		fail(err)
		return
	}
	newContent := models.AssembleVirtualContent(cleaned)
	if strings.TrimSpace(newContent) == "" {
		fail(fmt.Errorf("cleanup returned empty content"))
		return
	}
	if err := models.SaveVirtualPages(courseID, cleaned, chapters, pdfCount, models.ContentRevision(newContent, "")); err != nil {
		fail(err)
		return
	}
	if err := models.MarkVirtualCleaned(courseID, true); err != nil {
		fail(err)
		return
	}
	// Cleaned content invalidates any previous word-index checkpoint.
	if _, err := conn.Exec(`DELETE FROM virtual_checkpoints WHERE course_id=?`, courseID); err != nil {
		log.Printf("Virtual cleanup %s could not reset checkpoints: %v", id, err)
	}
	if _, err := conn.Exec(`UPDATE virtual_cleanups SET status='completed', phase='completed', progress=100, error='', remaining_seconds=NULL WHERE id=? AND status='running'`, id); err != nil {
		log.Printf("Virtual cleanup %s could not record completion: %v", id, err)
	}
}

// VirtualCleanupCallback acknowledges any lingering external cleanup callback.
// Cleanup is now performed locally by runLocalVirtualCleanup, so no content is
// accepted from this endpoint.
func VirtualCleanupCallback(w http.ResponseWriter, r *http.Request) {
	sendJobResponse(w, 200, nil, "")
}
