package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"zapohteh/internal/garden"
	"zapohteh/internal/imagecompression"
	"zapohteh/internal/lib"
	"zapohteh/internal/models"
	"zapohteh/internal/utils"
)

type libraryExcerpt struct {
	ID             int64         `json:"id"`
	Content        string        `json:"content"`
	PageReference  string        `json:"pageReference"`
	HighlightID    sql.NullInt64 `json:"-"`
	HighlightColor string        `json:"highlightColor"`
	Comment        string        `json:"comment"`
	IsPrivate      bool          `json:"isPrivate"`
}

var libraryImageToTextRunning sync.Map
var libraryImageToTextSlots = make(chan struct{}, 2)

func libraryExcerptBook(w http.ResponseWriter, r *http.Request) (int64, bool) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Book not found")
		return 0, false
	}
	var found int64
	err = RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT id FROM books WHERE id=? AND user_id=? AND review_required=0", id, libraryUser(r)).Scan(&found)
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
		rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT e.id, e.content, e.page_reference, e.highlight_id, COALESCE(h.color,''), e.comment_text, e.is_private FROM book_excerpts e LEFT JOIN highlights h ON h.id=e.highlight_id AND h.user_id=e.user_id WHERE e.user_id=? AND e.book_id=? AND (e.is_private=0 OR ?=1) ORDER BY e.id DESC`, user, bookID, !models.IsVicarious(r.Context()))
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load excerpts")
			return
		}
		defer rows.Close()
		excerpts := []map[string]any{}
		for rows.Next() {
			var item libraryExcerpt
			if err := rows.Scan(&item.ID, &item.Content, &item.PageReference, &item.HighlightID, &item.HighlightColor, &item.Comment, &item.IsPrivate); err != nil {
				sendJobResponse(w, 500, nil, "Could not read excerpts")
				return
			}
			var highlightID any
			if item.HighlightID.Valid {
				highlightID = item.HighlightID.Int64
			}
			excerpts = append(excerpts, map[string]any{"id": item.ID, "content": item.Content, "pageReference": item.PageReference, "highlightId": highlightID, "highlightColor": item.HighlightColor, "comment": item.Comment, "isPrivate": item.IsPrivate})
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
	var photo []byte
	if r.Method == http.MethodDelete {
		tx, txErr := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
		if txErr != nil {
			sendJobResponse(w, 500, nil, "Could not save excerpt")
			return
		}
		defer tx.Rollback()
		var locked int64
		if err = tx.QueryRowContext(r.Context(), `SELECT id FROM book_excerpts WHERE id=? AND user_id=? AND book_id=? FOR UPDATE`, excerptID, user, bookID).Scan(&locked); err == nil {
			err = garden.RetireSource(r.Context(), tx, garden.Identity{UserID: int64(user), App: "zapohteh", SourceType: "book_excerpt", SourceKey: strconv.FormatInt(excerptID, 10)})
		}
		if err == nil {
			result, err = tx.ExecContext(r.Context(), "DELETE FROM book_excerpts WHERE id=? AND user_id=? AND book_id=?", excerptID, user, bookID)
		}
		if err == nil {
			err = tx.Commit()
		}
	} else {
		var input struct {
			Content       string `json:"content"`
			PageReference string `json:"pageReference"`
			HighlightID   *int64 `json:"highlightId"`
			IsPrivate     *bool  `json:"isPrivate"`
			Comment       string `json:"comment"`
		}
		mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if r.Method == http.MethodPost && mediaType == "multipart/form-data" {
			r.Body = http.MaxBytesReader(w, r.Body, 11<<20)
			if err := r.ParseMultipartForm(1 << 20); err != nil {
				if r.MultipartForm != nil {
					r.MultipartForm.RemoveAll()
				}
				sendJobResponse(w, 400, nil, "Upload one JPEG or PNG image up to 10 MB")
				return
			}
			defer r.MultipartForm.RemoveAll()
			if len(r.MultipartForm.File) != 1 || len(r.MultipartForm.File["file"]) != 1 {
				sendJobResponse(w, 400, nil, "Choose exactly one excerpt image")
				return
			}
			input.Content, input.PageReference = r.FormValue("content"), r.FormValue("pageReference")
			input.Comment = r.FormValue("comment")
			if value := r.FormValue("isPrivate"); value != "" {
				private, parseErr := strconv.ParseBool(value)
				if parseErr != nil {
					sendJobResponse(w, 400, nil, "Invalid privacy setting")
					return
				}
				input.IsPrivate = &private
			}
			if value := r.FormValue("highlightId"); value != "" {
				id, parseErr := strconv.ParseInt(value, 10, 64)
				if parseErr != nil || id < 0 {
					sendJobResponse(w, 400, nil, "Invalid highlight category")
					return
				}
				input.HighlightID = &id
			}
			file, _, fileErr := r.FormFile("file")
			if fileErr != nil {
				sendJobResponse(w, 400, nil, "Could not read excerpt image")
				return
			}
			photo, fileErr = io.ReadAll(io.LimitReader(file, (10<<20)+1))
			file.Close()
			if fileErr != nil {
				sendJobResponse(w, 400, nil, "Could not read excerpt image")
				return
			}
			photo, fileErr = libraryPNG(photo)
			if fileErr != nil {
				sendJobResponse(w, 400, nil, fileErr.Error())
				return
			}
			photo, _, _, fileErr = imagecompression.Process(r.Context(), photo, ".png", "attachment")
			if fileErr != nil {
				sendJobResponse(w, 502, nil, "Could not compress excerpt photo: "+fileErr.Error())
				return
			}
		} else if !libraryJSON(w, r, &input) {
			return
		}
		input.Content, input.PageReference = strings.TrimSpace(input.Content), strings.TrimSpace(input.PageReference)
		input.Comment = strings.TrimSpace(input.Comment)
		if input.Content == "" || utf8.RuneCountInString(input.Content) > 10000 || len(input.Content) > 40000 || utf8.RuneCountInString(input.PageReference) > 100 {
			sendJobResponse(w, 400, nil, "Enter an excerpt up to 10,000 characters and a page reference up to 100 characters")
			return
		}
		if utf8.RuneCountInString(input.Comment) > 10000 || len(input.Comment) > 40000 {
			sendJobResponse(w, 400, nil, "Enter a footnote up to 10,000 characters")
			return
		}
		if input.HighlightID != nil && *input.HighlightID != 0 {
			var found int64
			if *input.HighlightID < 0 {
				sendJobResponse(w, 400, nil, "Invalid highlight category")
				return
			}
			err := RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT id FROM highlights WHERE id=? AND user_id=?`, *input.HighlightID, user).Scan(&found)
			if errors.Is(err, sql.ErrNoRows) {
				sendJobResponse(w, 400, nil, "Highlight category is unavailable")
				return
			}
			if err != nil {
				sendJobResponse(w, 500, nil, "Could not check highlight category")
				return
			}
		}
		if r.Method == http.MethodPost && photo == nil {
			ctx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
			polished, polishErr := lib.NewOpenAIService().PolishExcerpt(ctx, input.Content)
			cancel()
			if polishErr != nil {
				log.Printf("could not polish book excerpt: %v", polishErr)
				sendJobResponse(w, 502, nil, "Could not polish excerpt with AI. Your draft has not been saved; please try again.")
				return
			}
			input.Content = polished
		}
		if r.Method == http.MethodPost && strings.TrimSpace(input.Comment) != "" {
			input.Comment = autoCorrectNote(r.Context(), excerptNoteContext(r.Context(), user, bookID, input.Content), true, 0, input.Comment)
		}
		isPrivate := false
		if input.IsPrivate != nil {
			isPrivate = *input.IsPrivate
		}
		if r.Method == http.MethodPost && photo != nil {
			librarySaveExcerptPhoto(w, r, bookID, input.Content, input.PageReference, input.HighlightID, isPrivate, input.Comment, photo)
			return
		} else if r.Method == http.MethodPost {
			tx, txErr := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
			if txErr != nil {
				sendJobResponse(w, 500, nil, "Could not save excerpt")
				return
			}
			defer tx.Rollback()
			result, err = tx.ExecContext(r.Context(), "INSERT INTO book_excerpts(user_id,book_id,content,page_reference,highlight_id,is_private,comment_text) SELECT user_id,id,?,?,NULLIF(?,0),?,? FROM books WHERE id=? AND user_id=?", input.Content, input.PageReference, input.HighlightID, isPrivate, input.Comment, bookID, user)
			if err == nil {
				excerptID, err = result.LastInsertId()
			}
			if err == nil && excerptID > 0 {
				var graphID int64
				graphID, err = garden.EnsureNumeric(r.Context(), tx, int64(user), "zapohteh", "book_excerpt", excerptID)
				if err == nil && input.Comment != "" {
					err = garden.SyncField(r.Context(), tx, int64(user), graphID, "comment_text", input.Comment)
				}
			}
			if err != nil {
				if errors.Is(err, garden.ErrUnavailable) {
					sendJobResponse(w, 400, nil, "Reference unavailable or excerpt could not be saved")
				} else {
					sendJobResponse(w, 500, nil, "Could not save excerpt")
				}
				return
			}
			if err = tx.Commit(); err != nil {
				sendJobResponse(w, 500, nil, "Could not save excerpt")
				return
			}
			sendJobResponse(w, 200, map[string]int64{"id": excerptID}, "")
			return
		} else {
			tx, txErr := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
			if txErr != nil {
				sendJobResponse(w, 500, nil, "Could not save excerpt")
				return
			}
			defer tx.Rollback()
			var locked int64
			err = tx.QueryRowContext(r.Context(), `SELECT id FROM book_excerpts WHERE id=? AND user_id=? AND book_id=? FOR UPDATE`, excerptID, user, bookID).Scan(&locked)
			if err == nil {
				var graphID int64
				graphID, err = garden.EnsureNumeric(r.Context(), tx, int64(user), "zapohteh", "book_excerpt", excerptID)
				if err == nil {
					var comment string
					err = tx.QueryRowContext(r.Context(), `SELECT comment_text FROM book_excerpts WHERE id=? AND user_id=?`, excerptID, user).Scan(&comment)
					if err == nil {
						err = garden.SyncField(r.Context(), tx, int64(user), graphID, "comment_text", comment)
					}
				}
			}
			if err == nil {
				result, err = tx.ExecContext(r.Context(), "UPDATE book_excerpts SET content=?,page_reference=?,highlight_id=CASE WHEN ? THEN NULLIF(?,0) ELSE highlight_id END,is_private=COALESCE(?,is_private) WHERE id=? AND user_id=? AND book_id=?", input.Content, input.PageReference, input.HighlightID != nil, input.HighlightID, input.IsPrivate, excerptID, user, bookID)
			}
			if err == nil {
				err = tx.Commit()
			}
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
	if r.Method == http.MethodDelete {
		dir, dirErr := utils.BookExcerptDir(user, bookID)
		if dirErr == nil {
			for _, ext := range []string{".png", ".webp"} {
				if err := os.Remove(filepath.Join(dir, fmt.Sprintf("%d%s", excerptID, ext))); err != nil && !os.IsNotExist(err) {
					dirErr = err
				}
			}
		}
		if dirErr != nil && !os.IsNotExist(dirErr) {
			log.Printf("could not remove excerpt photo for book %d excerpt %d: %v", bookID, excerptID, dirErr)
		}
		if root, err := utils.AttachmentDir(); err == nil {
			for _, ext := range []string{".png", ".webp"} {
				path := filepath.Join(root, fmt.Sprintf("user_%d", user), fmt.Sprintf("book_%d", bookID), "excerpts", fmt.Sprintf("%d%s", excerptID, ext))
				if err := os.Remove(path); err != nil && !os.IsNotExist(err) {
					log.Printf("could not remove legacy excerpt photo %s: %v", path, err)
				}
			}
		}
	}
	sendJobResponse(w, 200, map[string]int64{"id": excerptID}, "")
}

// The photo and row are created together; a failed transaction removes the file.
func librarySaveExcerptPhoto(w http.ResponseWriter, r *http.Request, bookID int64, content, pageReference string, highlightID *int64, isPrivate bool, comment string, photo []byte) {
	user := libraryUser(r)
	dir, err := utils.BookExcerptDir(user, bookID)
	if err != nil {
		sendJobResponse(w, 500, nil, "Private file storage is not configured correctly")
		return
	}
	tx, err := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save excerpt")
		return
	}
	defer tx.Rollback()
	var found int64
	if err := tx.QueryRowContext(r.Context(), "SELECT id FROM books WHERE id=? AND user_id=? FOR UPDATE", bookID, user).Scan(&found); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			sendJobResponse(w, 404, nil, "Book not found")
		} else {
			sendJobResponse(w, 500, nil, "Could not save excerpt")
		}
		return
	}
	result, err := tx.ExecContext(r.Context(), "INSERT INTO book_excerpts(user_id,book_id,content,page_reference,highlight_id,is_private,comment_text) VALUES(?,?,?,?,NULLIF(?,0),?,?)", user, bookID, content, pageReference, highlightID, isPrivate, comment)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save excerpt")
		return
	}
	id, err := result.LastInsertId()
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save excerpt")
		return
	}
	graphID, ensureErr := garden.EnsureSource(r.Context(), tx, garden.Identity{UserID: int64(user), App: "zapohteh", SourceType: "book_excerpt", SourceKey: strconv.FormatInt(id, 10)})
	if ensureErr == nil && comment != "" {
		ensureErr = garden.SyncField(r.Context(), tx, int64(user), graphID, "comment_text", comment)
	}
	if ensureErr != nil {
		if errors.Is(ensureErr, garden.ErrUnavailable) {
			sendJobResponse(w, 400, nil, "Reference unavailable or excerpt could not be saved")
		} else {
			sendJobResponse(w, 500, nil, "Could not save excerpt")
		}
		return
	}
	if err := os.MkdirAll(dir, 0700); err != nil {
		sendJobResponse(w, 500, nil, "Could not prepare private photo storage")
		return
	}
	path := filepath.Join(dir, fmt.Sprintf("%d.webp", id))
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not store excerpt photo")
		return
	}
	installed := false
	defer func() {
		if !installed {
			os.Remove(path)
		}
	}()
	_, writeErr := file.Write(photo)
	closeErr := file.Close()
	if writeErr != nil || closeErr != nil {
		sendJobResponse(w, 500, nil, "Could not store excerpt photo")
		return
	}
	if err := tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not save excerpt")
		return
	}
	installed = true
	sendJobResponse(w, 200, map[string]int64{"id": id}, "")
}

// LibraryExcerptCommentHandler updates only the comment, independently of quote edits.
func LibraryExcerptCommentHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	bookID, ok := libraryExcerptBook(w, r)
	if !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("excerptId"), 10, 64)
	if err != nil || id <= 0 {
		sendJobResponse(w, 404, nil, "Excerpt not found")
		return
	}
	var input struct {
		Comment *string `json:"comment"`
	}
	if !libraryJSON(w, r, &input) {
		return
	}
	if input.Comment == nil || utf8.RuneCountInString(*input.Comment) > 10000 || len(*input.Comment) > 40000 {
		sendJobResponse(w, 400, nil, "Enter a comment up to 10,000 characters")
		return
	}
	if strings.TrimSpace(*input.Comment) != "" {
		user := libraryUser(r)
		var excerptText string
		_ = RouterConfig.DB.Conn.QueryRowContext(r.Context(), `SELECT content FROM book_excerpts WHERE id=? AND user_id=? AND book_id=?`, id, user, bookID).Scan(&excerptText)
		corrected := autoCorrectNote(r.Context(), excerptNoteContext(r.Context(), user, bookID, excerptText), true, int(id), *input.Comment)
		input.Comment = &corrected
	}
	tx, err := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save comment")
		return
	}
	defer tx.Rollback()
	var locked int64
	if err := tx.QueryRowContext(r.Context(), `SELECT id FROM book_excerpts WHERE id=? AND user_id=? AND book_id=? FOR UPDATE`, id, libraryUser(r), bookID).Scan(&locked); err != nil {
		sendJobResponse(w, 404, nil, "Excerpt not found")
		return
	}
	result, err := tx.ExecContext(r.Context(), `UPDATE book_excerpts SET comment_text=? WHERE id=? AND user_id=? AND book_id=?`, *input.Comment, id, libraryUser(r), bookID)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save comment")
		return
	}
	count, err := result.RowsAffected()
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save comment")
		return
	}
	if count == 0 {
		sendJobResponse(w, 404, nil, "Excerpt not found")
		return
	}
	graphID, err := garden.EnsureSource(r.Context(), tx, garden.Identity{UserID: int64(libraryUser(r)), App: "zapohteh", SourceType: "book_excerpt", SourceKey: strconv.FormatInt(id, 10)})
	if err == nil {
		err = garden.SyncField(r.Context(), tx, int64(libraryUser(r)), graphID, "comment_text", *input.Comment)
	}
	if err != nil {
		sendJobResponse(w, 400, nil, "Reference unavailable or comment could not be saved")
		return
	}
	if err := tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not save comment")
		return
	}
	sendJobResponse(w, 200, map[string]string{"comment": *input.Comment}, "")
}

// LibraryExcerptImageToTextHandler sends a validated excerpt photo to the AI vision
// model, which returns the highlighted passage and its page number. The draft is
// not stored here; the client sends the photo again when the excerpt is saved.
func LibraryExcerptImageToTextHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if _, ok := libraryExcerptBook(w, r); !ok {
		return
	}
	user := libraryUser(r)
	if _, loaded := libraryImageToTextRunning.LoadOrStore(user, true); loaded {
		sendJobResponse(w, 429, nil, "An excerpt image is already being processed")
		return
	}
	defer libraryImageToTextRunning.Delete(user)
	select {
	case libraryImageToTextSlots <- struct{}{}:
		defer func() { <-libraryImageToTextSlots }()
	default:
		sendJobResponse(w, 429, nil, "Image text extraction is busy; please try again")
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
	extraction, err := lib.NewOpenAIService().ExtractExcerptPhoto(r.Context(), data, "image/png")
	if err != nil {
		sendJobResponse(w, 502, nil, err.Error())
		return
	}
	if extraction.Text == "" || extraction.Page == "" {
		sendJobResponse(w, 422, nil, "Could not find the highlighted text and page number in the photo; try a clearer photo or enter the excerpt manually")
		return
	}
	if !utf8.ValidString(extraction.Text) || utf8.RuneCountInString(extraction.Text) > 10000 || len(extraction.Text) > 40000 {
		sendJobResponse(w, 400, nil, "Extracted text is too long; photograph a smaller passage")
		return
	}
	if utf8.RuneCountInString(extraction.Page) > 100 {
		sendJobResponse(w, 400, nil, "Detected page number is too long")
		return
	}
	sendJobResponse(w, 200, map[string]string{"text": extraction.Text, "pageReference": extraction.Page}, "")
}
