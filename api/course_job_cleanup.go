package api

import (
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"
)

type courseCleanupResult struct {
	content string
	err     string
}

type courseCleanupWaiter struct {
	tokenHash string
	result    chan courseCleanupResult
	progress  func(string, string)
	finished  bool
}

// Course jobs are interrupted on restart, so their callback waiters are only
// needed while the worker is alive. Tokens are never exposed to the browser.
var courseCleanupWaiters = struct {
	sync.Mutex
	jobs map[string]*courseCleanupWaiter
}{jobs: make(map[string]*courseCleanupWaiter)}

func cleanCourseJobText(title, content string, progress func(string, string)) (string, error) {
	key := strings.TrimSpace(os.Getenv("TANJREEN_API_KEY"))
	base := strings.TrimRight(strings.TrimSpace(os.Getenv("BASE_URL")), "/")
	endpoint := strings.TrimRight(strings.TrimSpace(os.Getenv("TANJREEN_API_URL")), "/")
	if endpoint == "" {
		endpoint = "https://tanjreen.shrood.app"
	}
	callbackURL, callbackErr := url.Parse(base)
	serviceURL, serviceErr := url.Parse(endpoint)
	if key == "" || callbackErr != nil || callbackURL.Host == "" || (callbackURL.Scheme != "http" && callbackURL.Scheme != "https") || serviceErr != nil || serviceURL.Host == "" || (serviceURL.Scheme != "http" && serviceURL.Scheme != "https") {
		return "", fmt.Errorf("configure TANJREEN_API_KEY, TANJREEN_API_URL and BASE_URL before cleaning PDF text")
	}
	random := make([]byte, 48)
	if _, err := rand.Read(random); err != nil {
		return "", fmt.Errorf("could not initialize PDF cleanup: %w", err)
	}
	id, token := hex.EncodeToString(random[:16]), hex.EncodeToString(random[16:])
	payload, err := json.Marshal(map[string]string{"jobId": id, "bookTitle": title, "content": content, "callbackUrl": base + "/api/virtual-cleanup/callback", "callbackToken": token})
	if err != nil || len(payload) > 8<<20 {
		return "", fmt.Errorf("extracted PDF text is too large for Tanjreen cleanup")
	}
	waiter := &courseCleanupWaiter{tokenHash: cleanupHash(token), result: make(chan courseCleanupResult, 1), progress: progress}
	courseCleanupWaiters.Lock()
	courseCleanupWaiters.jobs[id] = waiter
	courseCleanupWaiters.Unlock()
	defer func() {
		courseCleanupWaiters.Lock()
		delete(courseCleanupWaiters.jobs, id)
		courseCleanupWaiters.Unlock()
	}()
	req, err := http.NewRequest(http.MethodPost, endpoint+"/api/cleanup", bytes.NewReader(payload))
	if err != nil {
		return "", fmt.Errorf("could not prepare Tanjreen cleanup request")
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-API-Key", key)
	client := &http.Client{Timeout: 30 * time.Second, CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("could not reach Tanjreen cleanup API")
	}
	io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
	response.Body.Close()
	if response.StatusCode != http.StatusAccepted {
		return "", fmt.Errorf("Tanjreen rejected PDF cleanup (HTTP %d)", response.StatusCode)
	}
	timer := time.NewTimer(2 * time.Hour)
	defer timer.Stop()
	select {
	case result := <-waiter.result:
		if result.err != "" {
			return "", fmt.Errorf("Tanjreen could not clean the PDF text")
		}
		if strings.TrimSpace(result.content) == "" {
			return "", fmt.Errorf("Tanjreen returned empty cleaned text")
		}
		return result.content, nil
	case <-timer.C:
		return "", fmt.Errorf("Tanjreen PDF cleanup timed out after two hours")
	}
}

// handleCourseJobCleanupCallback returns false for existing Virtual cleanup jobs.
func handleCourseJobCleanupCallback(w http.ResponseWriter, r *http.Request, id, content, failure string, p *cleanupProgress) bool {
	courseCleanupWaiters.Lock()
	defer courseCleanupWaiters.Unlock()
	waiter := courseCleanupWaiters.jobs[id]
	if waiter == nil {
		return false
	}
	provided := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if subtle.ConstantTimeCompare([]byte(waiter.tokenHash), []byte(cleanupHash(provided))) != 1 {
		sendJobResponse(w, 401, nil, "Invalid cleanup callback credentials")
		return true
	}
	if waiter.finished {
		sendJobResponse(w, 200, nil, "")
		return true
	}
	if p != nil {
		if p.Phase != "cleaning" || p.CompletedChunks < 0 || p.TotalChunks < 0 || p.CompletedChunks > p.TotalChunks || p.TotalChunks > 1000000 || (p.RemainingSeconds != nil && (*p.RemainingSeconds < 0 || *p.RemainingSeconds > 31536000)) {
			sendJobResponse(w, 400, nil, "Invalid cleanup progress")
			return true
		}
		detail := "Cleaning extracted text with Tanjreen"
		if p.TotalChunks > 0 {
			detail = fmt.Sprintf("Cleaning extracted text with Tanjreen (%d of %d chunks)", p.CompletedChunks, p.TotalChunks)
		}
		waiter.progress("clean", detail)
	} else {
		waiter.finished = true
		select {
		case waiter.result <- courseCleanupResult{content: content, err: failure}:
		default:
		}
	}
	sendJobResponse(w, 200, nil, "")
	return true
}
