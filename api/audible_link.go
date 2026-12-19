package api

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"zapohteh/internal/garden"
	"zapohteh/internal/utils"
)

var audibleLinkWorkers sync.Map

func AudibleLinkStartHandler(w http.ResponseWriter, r *http.Request) {
	var input struct {
		URL    string `json:"url"`
		Title  string `json:"title"`
		Author string `json:"author"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192)).Decode(&input); err != nil {
		sendJobResponse(w, 400, nil, "Invalid link request")
		return
	}
	input.URL, input.Title, input.Author = strings.TrimSpace(input.URL), strings.TrimSpace(input.Title), strings.TrimSpace(input.Author)
	parsed, err := url.Parse(input.URL)
	if err != nil || parsed.Hostname() == "" || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.User != nil || len(input.URL) > 4096 || utf8.RuneCountInString(input.Title) > 500 || utf8.RuneCountInString(input.Author) > 500 {
		sendJobResponse(w, 400, nil, "Enter a valid HTTP(S) link and a title and author of at most 500 characters")
		return
	}
	if _, _, err := narrationService(); err != nil {
		sendJobResponse(w, 503, nil, err.Error())
		return
	}
	var random [16]byte
	if _, err := rand.Read(random[:]); err != nil {
		sendJobResponse(w, 500, nil, "Could not initialize narration")
		return
	}
	id := hex.EncodeToString(random[:])
	if _, err := RouterConfig.DB.Conn.Exec(`INSERT INTO audible_link_jobs(id,user_id,url,title,author,error,warning) VALUES(?,?,?,?,?,'','')`, id, libraryUser(r), input.URL, input.Title, input.Author); err != nil {
		sendJobResponse(w, 500, nil, "Could not start link narration")
		return
	}
	launchAudibleLink(id)
	sendJobResponse(w, 202, map[string]string{"id": id}, "")
}

func AudibleLinkDismissHandler(w http.ResponseWriter, r *http.Request) {
	result, err := RouterConfig.DB.Conn.Exec(`UPDATE audible_link_jobs SET dismissed=1 WHERE id=? AND user_id=? AND status IN ('completed','failed') AND dismissed=0`, r.PathValue("id"), libraryUser(r))
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not dismiss link narration")
		return
	}
	count, err := result.RowsAffected()
	if err != nil || count != 1 {
		sendJobResponse(w, 404, nil, "Finished link narration not found")
		return
	}
	sendJobResponse(w, 200, nil, "")
}

func StartAudibleLinkWorkers() {
	go func() {
		for {
			rows, err := RouterConfig.DB.Conn.Query(`SELECT id FROM audible_link_jobs WHERE status='running'`)
			if err == nil {
				var ids []string
				for rows.Next() {
					var id string
					if rows.Scan(&id) == nil {
						ids = append(ids, id)
					}
				}
				if err = rows.Err(); err != nil {
					log.Printf("Link narration recovery: %v", err)
				}
				rows.Close()
				for _, id := range ids {
					launchAudibleLink(id)
				}
			} else {
				log.Printf("Link narration recovery: %v", err)
			}
			time.Sleep(5 * time.Second)
		}
	}()
}

func launchAudibleLink(id string) {
	if _, loaded := audibleLinkWorkers.LoadOrStore(id, true); loaded {
		return
	}
	go func() {
		defer audibleLinkWorkers.Delete(id)
		if err := runAudibleLink(id); err != nil {
			log.Printf("Link narration %s: %v", id, err)
			if _, updateErr := RouterConfig.DB.Conn.Exec(`UPDATE audible_link_jobs SET status='failed',phase='failed',error=?,remaining_seconds=NULL WHERE id=? AND status='running'`, err.Error(), id); updateErr != nil {
				log.Printf("Link narration failure update: %v", updateErr)
			}
		}
	}()
}

func runAudibleLink(id string) error {
	db := RouterConfig.DB.Conn
	var user uint
	var source, title, author string
	if err := db.QueryRow(`SELECT user_id,url,title,author FROM audible_link_jobs WHERE id=? AND status='running'`, id).Scan(&user, &source, &title, &author); err != nil {
		return err
	}
	endpoint, key, err := narrationService()
	if err != nil {
		return err
	}
	client := &http.Client{Timeout: 60 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	request := func(method, path string, body io.Reader) (*http.Response, error) {
		req, err := http.NewRequest(method, endpoint+path, body)
		if err != nil {
			return nil, err
		}
		req.Header.Set("X-API-Key", key)
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		return client.Do(req)
	}
	payload, err := json.Marshal(map[string]interface{}{"jobId": id, "url": source})
	if err != nil {
		return err
	}
	response, err := request(http.MethodPost, "/api/narrations", bytes.NewReader(payload))
	if err != nil {
		return fmt.Errorf("could not reach Tanjreen narration API")
	}
	io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
	response.Body.Close()
	if response.StatusCode != http.StatusAccepted {
		return fmt.Errorf("Tanjreen could not start link narration (HTTP %d)", response.StatusCode)
	}
	var job struct {
		Status           string `json:"status"`
		Phase            string `json:"phase"`
		Progress         int    `json:"progress"`
		RemainingSeconds *int64 `json:"remainingSeconds"`
		FileSize         int64  `json:"fileSize"`
		Title            string `json:"title"`
		Truncated        bool   `json:"truncated"`
	}
	deadline := time.Now().Add(12 * time.Hour)
	for time.Now().Before(deadline) {
		response, err = request(http.MethodGet, "/api/narrations/"+id, nil)
		if err != nil {
			time.Sleep(3 * time.Second)
			continue
		}
		decodeErr := json.NewDecoder(io.LimitReader(response.Body, 65536)).Decode(&job)
		response.Body.Close()
		if response.StatusCode != 200 || decodeErr != nil {
			return fmt.Errorf("could not read Tanjreen narration status (HTTP %d)", response.StatusCode)
		}
		if job.Status == "failed" {
			return fmt.Errorf("Tanjreen narration failed; open the link and try again")
		}
		if job.Status == "completed" {
			break
		}
		if job.Status != "running" {
			return fmt.Errorf("Tanjreen returned an invalid narration state")
		}
		if _, err := db.Exec(`UPDATE audible_link_jobs SET phase=?,progress=GREATEST(progress,?),remaining_seconds=? WHERE id=? AND status='running'`, job.Phase, max(0, min(95, job.Progress)), job.RemainingSeconds, id); err != nil {
			return err
		}
		time.Sleep(time.Second)
	}
	if job.Status != "completed" {
		return fmt.Errorf("narration timed out; please try again")
	}
	if job.FileSize <= 0 || job.FileSize > 2<<30 {
		return fmt.Errorf("Tanjreen returned an invalid MP3 size")
	}
	narratedText, err := fetchNarratedText(request, id)
	if err != nil {
		return err
	}
	if _, err := db.Exec(`UPDATE audible_link_jobs SET phase='saving',progress=98,remaining_seconds=NULL WHERE id=?`, id); err != nil {
		return err
	}
	client.Timeout = 30 * time.Minute
	response, err = request(http.MethodGet, "/api/narrations/"+id+"/audio", nil)
	if err != nil {
		return fmt.Errorf("could not download narration")
	}
	defer response.Body.Close()
	if response.StatusCode != 200 || !strings.HasPrefix(response.Header.Get("Content-Type"), "audio/") {
		return fmt.Errorf("Tanjreen did not return the finished MP3")
	}
	dir, err := audibleDir(user)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	// The job ID is random and unique, making recovery after an interrupted save idempotent.
	path := filepath.Join(dir, id)
	tmp, err := os.CreateTemp(dir, ".link-narration-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	first := make([]byte, 512)
	n, readErr := io.ReadFull(response.Body, first)
	if (readErr != nil && readErr != io.ErrUnexpectedEOF) || audibleMediaType(first[:n]) != "audio/mpeg" {
		tmp.Close()
		return fmt.Errorf("Tanjreen returned invalid MP3 audio")
	}
	_, err = tmp.Write(first[:n])
	var copied int64
	if err == nil {
		copied, err = io.Copy(tmp, io.LimitReader(response.Body, job.FileSize-int64(n)+1))
	}
	closeErr := tmp.Close()
	if err != nil || closeErr != nil || int64(n)+copied != job.FileSize {
		return fmt.Errorf("could not save complete narration")
	}
	if err := os.Rename(tmp.Name(), path); err != nil {
		return err
	}
	keep := false
	defer func() {
		if !keep {
			_ = os.Remove(path)
		}
	}()
	if title == "" {
		title = strings.TrimSpace(job.Title)
	}
	if title == "" {
		parsed, _ := url.Parse(source)
		title = parsed.Hostname()
	}
	title = utils.ImportedTitleCase(title)
	if len([]rune(title)) > 500 {
		title = string([]rune(title)[:500])
	}
	warning := ""
	if job.Truncated {
		warning = "Tanjreen truncated this page to 100,000 characters before narration."
	}
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var existing sql.NullInt64
	if err := tx.QueryRow(`SELECT audible_id FROM audible_link_jobs WHERE id=? AND status='running' FOR UPDATE`, id).Scan(&existing); err != nil {
		return err
	}
	if !existing.Valid {
		result, err := tx.Exec(`INSERT INTO audibles(user_id,title,author,material_type,storage_key,media_type,narrated_text) VALUES(?,?,?,'article',?,'audio/mpeg',?)`, user, title, author, id, narratedText)
		if err != nil {
			return err
		}
		existing.Int64, err = result.LastInsertId()
		if err != nil {
			return err
		}
		if _, err := garden.EnsureNumeric(context.Background(), tx, int64(user), "zapohteh", "audible", existing.Int64); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`UPDATE audible_link_jobs SET status='completed',phase='completed',progress=100,title=?,audible_id=?,warning=?,url='',error='',remaining_seconds=NULL WHERE id=?`, title, existing.Int64, warning, id); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		// A commit error can be ambiguous; retain the file if the row was saved.
		var saved int
		if db.QueryRow(`SELECT COUNT(*) FROM audibles WHERE storage_key=? AND user_id=?`, id, user).Scan(&saved) != nil || saved > 0 {
			keep = true
		}
		return err
	}
	keep = true
	return nil
}
