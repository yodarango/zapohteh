package api

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"io"
	"net/http"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"
)

type libraryExcerpt struct {
	ID            int64  `json:"id"`
	Content       string `json:"content"`
	PageReference string `json:"pageReference"`
}

var libraryOCRRunning sync.Map
var libraryOCRSlots = make(chan struct{}, 2)

func libraryExcerptBook(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Book not found")
		return 0, false
	}
	var found int64
	err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT id FROM books WHERE id=? AND user_id=?", id, libraryUser(r)).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		sendJobResponse(w, 404, nil, "Book not found")
		return 0, false
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load book")
		return 0, false
	}
	return id, true
}

func LibraryExcerptsHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	bookID, ok := libraryExcerptBook(w, r)
	if !ok {
		return
	}
	user := libraryUser(r)
	if r.Method == http.MethodGet {
		rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), "SELECT id, content, page_reference FROM book_excerpts WHERE user_id=? AND book_id=? ORDER BY id DESC", user, bookID)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load excerpts")
			return
		}
		defer rows.Close()
		excerpts := []libraryExcerpt{}
		for rows.Next() {
			var item libraryExcerpt
			if err := rows.Scan(&item.ID, &item.Content, &item.PageReference); err != nil {
				sendJobResponse(w, 500, nil, "Could not read excerpts")
				return
			}
			excerpts = append(excerpts, item)
		}
		if rows.Err() != nil {
			sendJobResponse(w, 500, nil, "Could not read excerpts")
			return
		}
		sendJobResponse(w, 200, excerpts, "")
		return
	}

	var excerptID int64
	if r.Method != http.MethodPost {
		var err error
		excerptID, err = strconv.ParseInt(r.PathValue("excerptId"), 10, 64)
		if err != nil || excerptID <= 0 {
			sendJobResponse(w, 404, nil, "Excerpt not found")
			return
		}
	}
	var result sql.Result
	var err error
	if r.Method == http.MethodDelete {
		result, err = RouterConfig.DB.Conn.ExecContext(r.Context(), "DELETE FROM book_excerpts WHERE id=? AND user_id=? AND book_id=?", excerptID, user, bookID)
	} else {
		var input struct {
			Content       string `json:"content"`
			PageReference string `json:"pageReference"`
		}
		if !libraryJSON(w, r, &input) {
			return
		}
		input.Content, input.PageReference = strings.TrimSpace(input.Content), strings.TrimSpace(input.PageReference)
		if input.Content == "" || utf8.RuneCountInString(input.Content) > 10000 || len(input.Content) > 40000 || utf8.RuneCountInString(input.PageReference) > 100 {
			sendJobResponse(w, 400, nil, "Enter an excerpt up to 10,000 characters and a page reference up to 100 characters")
			return
		}
		if r.Method == http.MethodPost {
			result, err = RouterConfig.DB.Conn.ExecContext(r.Context(), "INSERT INTO book_excerpts(user_id,book_id,content,page_reference) SELECT user_id,id,?,? FROM books WHERE id=? AND user_id=?", input.Content, input.PageReference, bookID, user)
		} else {
			result, err = RouterConfig.DB.Conn.ExecContext(r.Context(), "UPDATE book_excerpts SET content=?,page_reference=? WHERE id=? AND user_id=? AND book_id=?", input.Content, input.PageReference, excerptID, user, bookID)
		}
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save excerpt")
		return
	}
	count, err := result.RowsAffected()
	if err != nil || count == 0 {
		sendJobResponse(w, 404, nil, "Excerpt or book not found")
		return
	}
	if r.Method == http.MethodPost {
		excerptID, err = result.LastInsertId()
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not read saved excerpt")
			return
		}
	}
	sendJobResponse(w, 200, map[string]int64{"id": excerptID}, "")
}

// OCR uses the same local Tesseract engine as the PDF importer. Images are
// validated and decoded before being passed on stdin; no image is stored.
func LibraryExcerptOCRHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if _, ok := libraryExcerptBook(w, r); !ok {
		return
	}
	user := libraryUser(r)
	if _, loaded := libraryOCRRunning.LoadOrStore(user, true); loaded {
		sendJobResponse(w, 429, nil, "An excerpt image is already being processed")
		return
	}
	defer libraryOCRRunning.Delete(user)
	select {
	case libraryOCRSlots <- struct{}{}:
		defer func() { <-libraryOCRSlots }()
	default:
		sendJobResponse(w, 429, nil, "Image text extraction is busy; please try again")
		return
	}
	if _, err := exec.LookPath("tesseract"); err != nil {
		sendJobResponse(w, 503, nil, "Image text extraction is unavailable; install Tesseract with English language data or enter the excerpt manually")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 11<<20)
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		if r.MultipartForm != nil {
			r.MultipartForm.RemoveAll()
		}
		sendJobResponse(w, 400, nil, "Upload one JPEG or PNG image up to 10 MB")
		return
	}
	defer r.MultipartForm.RemoveAll()
	file, _, err := r.FormFile("file")
	if err != nil {
		sendJobResponse(w, 400, nil, "Choose an image of the excerpt")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, (10<<20)+1))
	if err != nil {
		sendJobResponse(w, 400, nil, "Could not read image")
		return
	}
	data, err = libraryPNG(data)
	if err != nil {
		sendJobResponse(w, 400, nil, err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "tesseract", "stdin", "stdout", "-l", "eng", "--psm", "3")
	cmd.Stdin = bytes.NewReader(data)
	output, err := cmd.Output()
	if err != nil {
		if ctx.Err() != nil {
			sendJobResponse(w, 504, nil, "Image text extraction timed out or was cancelled")
		} else {
			sendJobResponse(w, 502, nil, "Could not extract text; check that Tesseract English data is installed or enter the excerpt manually")
		}
		return
	}
	text := strings.TrimSpace(string(output))
	if !utf8.ValidString(text) || utf8.RuneCountInString(text) > 10000 || len(text) > 40000 {
		sendJobResponse(w, 400, nil, "Extracted text is too long; photograph a smaller passage")
		return
	}
	if text == "" {
		sendJobResponse(w, 422, nil, "No text found; try a clearer, well-lit photo or enter the excerpt manually")
		return
	}
	sendJobResponse(w, 200, map[string]string{"text": text}, "")
}
