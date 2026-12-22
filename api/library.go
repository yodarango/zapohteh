package api

import (
	"bytes"
	"context"
	"crypto/rand"
	"database/sql"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"image"
	_ "image/jpeg"
	"image/png"
	"io"
	"log"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"zapohteh/constants"
	"zapohteh/internal/garden"
	"zapohteh/internal/imagecompression"
	"zapohteh/internal/lib"
	"zapohteh/internal/models"
	"zapohteh/internal/utils"
)

type libraryBook struct {
	ID              int64  `json:"id"`
	Title           string `json:"title"`
	Author          string `json:"author"`
	Description     string `json:"description"`
	ISBN            string `json:"isbn"`
	PublicationDate string `json:"publicationDate"`
	// Location keeps reading legacy free-text values; new assignments use ShelfID/ShelfSectionID.
	Location        string               `json:"location"`
	ShelfID         *int64               `json:"shelfId"`
	ShelfSectionID  *int64               `json:"shelfSectionId"`
	CoverImageID    string               `json:"coverImageId"`
	OriginalImageID string               `json:"originalImageId"`
	CoverKind       string               `json:"coverKind"`
	CategoryIDs     []int64              `json:"categoryIds"`
	ListIDs         []int64              `json:"listIds"`
	Chapters        *[]lib.BookChapter   `json:"chapters"`
	ReviewRequired  bool                 `json:"reviewRequired"`
	IsRead          bool                 `json:"isRead"`
	ReadingStarted  bool                 `json:"readingStarted"`
	CreatedAt       *time.Time           `json:"createdAt"`
	StartedAt       *time.Time           `json:"startedAt"`
	FinishedAt      *time.Time           `json:"finishedAt"`
	CurrentPage     int                  `json:"currentPage"`
	TotalPages      *int                 `json:"totalPages"`
	ReviewWarning   string               `json:"reviewWarning"`
	BatchKey        string               `json:"batchKey,omitempty"`
	Progress        *libraryBookProgress `json:"progress,omitempty"`
}

type libraryBookProgress struct {
	CurrentPage *int `json:"currentPage"`
	TotalPages  *int `json:"totalPages"`
}

type libraryGroup struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Color       string `json:"color"`
	Icon        string `json:"icon"`
	ParentID    *int64 `json:"parentId"`
}

type libraryShelfSection struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Position int    `json:"position"`
}

type libraryShelf struct {
	ID          int64                 `json:"id"`
	Name        string                `json:"name"`
	Description string                `json:"description"`
	Icon        string                `json:"icon"`
	Color       string                `json:"color"`
	Sections    []libraryShelfSection `json:"sections"`
}

type libraryShelfInput struct {
	Name        string                        `json:"name"`
	Description string                        `json:"description"`
	Icon        string                        `json:"icon"`
	Color       string                        `json:"color"`
	Sections    *[]libraryShelfSectionRequest `json:"sections"`
}

type libraryShelfSectionRequest struct {
	ID   *int64 `json:"id"`
	Name string `json:"name"`
}

var libraryColor = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

const libraryDefaultIconColor = "#2f6bff"

// Keep this catalog in sync with the Ionicons version loaded in web/index.html.
//
//go:embed ionicons-7.1.0.txt
var libraryIconCatalog string
var libraryIcons = strings.Fields(libraryIconCatalog)
var libraryIconSet = func() map[string]struct{} {
	icons := make(map[string]struct{}, len(libraryIcons))
	for _, icon := range libraryIcons {
		icons[icon] = struct{}{}
	}
	return icons
}()
var libraryAIRunning sync.Map

func libraryUser(r *http.Request) uint {
	return r.Context().Value(constants.USER_CONTEXT_AUTH_KEY).(*models.AuthUser).Id
}

func libraryJSON(w http.ResponseWriter, r *http.Request, target any) bool {
	return libraryJSONLimit(w, r, target, 2<<20)
}

func libraryJSONLimit(w http.ResponseWriter, r *http.Request, target any, limit int64) bool {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		sendJobResponse(w, 400, nil, "Invalid library request")
		return false
	}
	if decoder.Decode(new(any)) != io.EOF {
		sendJobResponse(w, 400, nil, "Send one JSON object")
		return false
	}
	return true
}

func LibraryHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user := libraryUser(r)
	books := []libraryBook{}
	rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT b.id, b.title, b.author, b.description, b.isbn, b.publication_date, b.location, b.shelf_id, b.shelf_section_id, COALESCE(b.cover_image_id,''), COALESCE(b.original_image_id,''), COALESCE(i.kind,''), b.chapter_summaries, b.review_required, COALESCE(b.review_warning,''), EXISTS(SELECT 1 FROM asset_read_status ars WHERE ars.user_id=b.user_id AND ars.book_id=b.id), b.reading_started, b.current_page, b.total_pages, b.created_at, b.started_at, (SELECT ars.completed_at FROM asset_read_status ars WHERE ars.user_id=b.user_id AND ars.book_id=b.id) FROM books b LEFT JOIN library_images i ON i.id=b.cover_image_id AND i.user_id=b.user_id WHERE b.user_id=? ORDER BY b.created_at DESC, b.id DESC`, user)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load library")
		return
	}
	for rows.Next() {
		var book libraryBook
		var chapters sql.NullString
		if err = rows.Scan(&book.ID, &book.Title, &book.Author, &book.Description, &book.ISBN, &book.PublicationDate, &book.Location, &book.ShelfID, &book.ShelfSectionID, &book.CoverImageID, &book.OriginalImageID, &book.CoverKind, &chapters, &book.ReviewRequired, &book.ReviewWarning, &book.IsRead, &book.ReadingStarted, &book.CurrentPage, &book.TotalPages, &book.CreatedAt, &book.StartedAt, &book.FinishedAt); err != nil {
			break
		}
		items := []lib.BookChapter{}
		if chapters.Valid {
			if err = json.Unmarshal([]byte(chapters.String), &items); err != nil {
				break
			}
		}
		book.Chapters = &items
		book.CategoryIDs, book.ListIDs = []int64{}, []int64{}
		books = append(books, book)
	}
	rowErr := rows.Err()
	rows.Close()
	if err != nil || rowErr != nil {
		sendJobResponse(w, 500, nil, "Could not read library")
		return
	}
	indices := map[int64]int{}
	for i, book := range books {
		indices[book.ID] = i
	}
	for _, kind := range []string{"subject", "list"} {
		rows, err = RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT book_id, `+kind+`_id FROM book_`+kind+`_memberships WHERE user_id=?`, user)
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not load book memberships")
			return
		}
		for rows.Next() {
			var bookID, groupID int64
			if err = rows.Scan(&bookID, &groupID); err != nil {
				break
			}
			if i, ok := indices[bookID]; ok {
				if kind == "subject" {
					books[i].CategoryIDs = append(books[i].CategoryIDs, groupID)
				} else {
					books[i].ListIDs = append(books[i].ListIDs, groupID)
				}
			}
		}
		rowErr = rows.Err()
		rows.Close()
		if err != nil || rowErr != nil {
			sendJobResponse(w, 500, nil, "Could not read memberships")
			return
		}
	}
	categories, err := libraryGroups(r, "categories")
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load categories")
		return
	}
	lists, err := libraryGroups(r, "lists")
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load lists")
		return
	}
	shelves, err := libraryShelves(r)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load shelves")
		return
	}
	sendJobResponse(w, 200, map[string]any{"books": books, "categories": categories, "lists": lists, "shelves": shelves, "icons": libraryIcons}, "")
}

func libraryShelves(r *http.Request) ([]libraryShelf, error) {
	user := libraryUser(r)
	rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT id, name, description, icon, color FROM book_shelves WHERE user_id=? ORDER BY name, id`, user)
	if err != nil {
		return nil, err
	}
	shelves := []libraryShelf{}
	indices := map[int64]int{}
	for rows.Next() {
		var shelf libraryShelf
		if err = rows.Scan(&shelf.ID, &shelf.Name, &shelf.Description, &shelf.Icon, &shelf.Color); err != nil {
			rows.Close()
			return nil, err
		}
		shelf.Sections = []libraryShelfSection{}
		indices[shelf.ID] = len(shelves)
		shelves = append(shelves, shelf)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	rows, err = RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT id, shelf_id, name, position FROM book_shelf_sections WHERE user_id=? ORDER BY position, id`, user)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var section libraryShelfSection
		var shelfID int64
		if err = rows.Scan(&section.ID, &shelfID, &section.Name, &section.Position); err != nil {
			return nil, err
		}
		if i, ok := indices[shelfID]; ok {
			shelves[i].Sections = append(shelves[i].Sections, section)
		}
	}
	return shelves, rows.Err()
}

// normalizeBookShelf treats zero/negative IDs as unassigned and rejects a section without its shelf.
func normalizeBookShelf(book *libraryBook) error {
	if book.ShelfID != nil && *book.ShelfID <= 0 {
		book.ShelfID = nil
	}
	if book.ShelfSectionID != nil && *book.ShelfSectionID <= 0 {
		book.ShelfSectionID = nil
	}
	if book.ShelfSectionID != nil && book.ShelfID == nil {
		return fmt.Errorf("Choose a shelf before assigning one of its sections")
	}
	return nil
}

// validateBookShelf ensures the shelf and section exist for the owner and that the section belongs to the shelf.
func validateBookShelf(ctx context.Context, q interface {
	QueryRowContext(context.Context, string, ...any) *sql.Row
}, user uint, shelfID, sectionID *int64) error {
	if shelfID != nil {
		var found int64
		if err := q.QueryRowContext(ctx, `SELECT id FROM book_shelves WHERE id=? AND user_id=?`, *shelfID, user).Scan(&found); err != nil {
			return fmt.Errorf("Selected shelf is unavailable")
		}
	}
	if sectionID != nil {
		var found int64
		if err := q.QueryRowContext(ctx, `SELECT id FROM book_shelf_sections WHERE id=? AND shelf_id=? AND user_id=?`, *sectionID, *shelfID, user).Scan(&found); err != nil {
			return fmt.Errorf("Selected shelf section is unavailable")
		}
	}
	return nil
}

func libraryGroups(r *http.Request, kind string) ([]libraryGroup, error) {
	columns := "id, name, COALESCE(description, ''), color, parent_id"
	if kind == "lists" {
		columns = "id, name, description, icon, color"
	}
	table := "subjects"
	if kind == "lists" {
		table = "book_lists"
	}
	rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT `+columns+` FROM `+table+` WHERE user_id=? ORDER BY name, id`, libraryUser(r))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	groups := []libraryGroup{}
	for rows.Next() {
		var g libraryGroup
		if kind == "lists" {
			err = rows.Scan(&g.ID, &g.Name, &g.Description, &g.Icon, &g.Color)
		} else {
			err = rows.Scan(&g.ID, &g.Name, &g.Description, &g.Color, &g.ParentID)
		}
		if err != nil {
			return nil, err
		}
		groups = append(groups, g)
	}
	return groups, rows.Err()
}

// Lock the owner before editing relationships, serializing hierarchy changes and
// preventing concurrent category moves from introducing cycles.
func libraryTransaction(r *http.Request) (*sql.Tx, error) {
	tx, err := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
	if err != nil {
		return nil, err
	}
	var id uint
	if err := tx.QueryRowContext(r.Context(), "SELECT id FROM users WHERE id=? FOR UPDATE", libraryUser(r)).Scan(&id); err != nil {
		tx.Rollback()
		return nil, err
	}
	return tx, nil
}

func validLibraryPageCount(count int) bool {
	return count >= 1 && count <= 1000000
}

func nullableLibraryPageCount(count int) any {
	if validLibraryPageCount(count) {
		return count
	}
	return nil
}

func validLibraryDate(value string) bool {
	if value == "" {
		return true
	}
	for _, layout := range []string{"2006", "2006-01", "2006-01-02"} {
		if parsed, err := time.Parse(layout, value); err == nil && parsed.Year() > 0 && parsed.Format(layout) == value {
			return true
		}
	}
	return false
}

func validLibraryISBN(value string) bool {
	if value == "" {
		return true
	}
	if len(value) == 10 {
		sum := 0
		for i, ch := range value {
			n := int(ch - '0')
			if i == 9 && ch == 'X' {
				n = 10
			}
			if n < 0 || n > 9 && !(i == 9 && n == 10) {
				return false
			}
			sum += (10 - i) * n
		}
		return sum%11 == 0
	}
	if len(value) == 13 && (strings.HasPrefix(value, "978") || strings.HasPrefix(value, "979")) {
		sum := 0
		for i, ch := range value {
			if ch < '0' || ch > '9' {
				return false
			}
			weight := 1
			if i%2 == 1 {
				weight = 3
			}
			sum += int(ch-'0') * weight
		}
		return sum%10 == 0
	}
	return false
}

func validateBookChapters(chapters []lib.BookChapter) error {
	if len(chapters) > 200 {
		return fmt.Errorf("A book can have at most 200 chapter summaries")
	}
	for i := range chapters {
		chapter := &chapters[i]
		chapter.Title, chapter.Summary = strings.TrimSpace(chapter.Title), strings.TrimSpace(chapter.Summary)
		if chapter.Title == "" || chapter.Summary == "" || utf8.RuneCountInString(chapter.Title) > 500 || utf8.RuneCountInString(chapter.Summary) > lib.MaxBookChapterSummaryRunes {
			return fmt.Errorf("Each chapter needs a title (up to 500 characters) and summary (up to %d characters)", lib.MaxBookChapterSummaryRunes)
		}
	}
	return nil
}

// LibraryBookChaptersHandler saves only chapter summaries, leaving other book fields untouched.
func LibraryBookChaptersHandler(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if id <= 0 {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	var input struct {
		Chapters *[]lib.BookChapter `json:"chapters"`
	}
	if !libraryJSONLimit(w, r, &input, 16<<20) {
		return
	}
	if input.Chapters == nil {
		sendJobResponse(w, 400, nil, "Chapter summaries are required")
		return
	}
	if err := validateBookChapters(*input.Chapters); err != nil {
		sendJobResponse(w, 400, nil, err.Error())
		return
	}
	chapters, err := json.Marshal(input.Chapters)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save chapter summaries")
		return
	}
	tx, err := libraryTransaction(r)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save chapter summaries")
		return
	}
	defer tx.Rollback()
	var found int64
	if err = tx.QueryRowContext(r.Context(), "SELECT id FROM books WHERE id=? AND user_id=? AND review_required=0", id, libraryUser(r)).Scan(&found); err == sql.ErrNoRows {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	} else if err != nil {
		sendJobResponse(w, 500, nil, "Could not save chapter summaries")
		return
	}
	if _, err = tx.ExecContext(r.Context(), "UPDATE books SET chapter_summaries=? WHERE id=? AND user_id=?", string(chapters), id, libraryUser(r)); err != nil {
		sendJobResponse(w, 500, nil, "Could not save chapter summaries")
		return
	}
	if err = tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not save chapter summaries")
		return
	}
	sendJobResponse(w, 200, map[string]any{"id": id}, "")
}

func LibraryBookHandler(w http.ResponseWriter, r *http.Request) {
	user := libraryUser(r)
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if r.Method != http.MethodPost && id <= 0 {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	var book libraryBook
	if r.Method != http.MethodDelete {
		if !libraryJSONLimit(w, r, &book, 16<<20) {
			return
		}
		book.Title, book.Author = strings.TrimSpace(book.Title), strings.TrimSpace(book.Author)
		book.Description = strings.TrimSpace(book.Description)
		book.PublicationDate = strings.TrimSpace(book.PublicationDate)
		book.ISBN = strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(strings.TrimSpace(book.ISBN)))
		if book.BatchKey != "" && (r.Method != http.MethodPost || !book.ReviewRequired || !regexp.MustCompile(`^[a-f0-9-]{36}$`).MatchString(book.BatchKey)) {
			sendJobResponse(w, 400, nil, "Invalid batch request")
			return
		}
		if book.Title == "" || book.Author == "" || utf8.RuneCountInString(book.Title) > 500 || utf8.RuneCountInString(book.Author) > 500 || len(book.Description) > 60000 || len(book.ReviewWarning) > 60000 || len(book.CategoryIDs) > 500 || len(book.ListIDs) > 500 {
			sendJobResponse(w, 400, nil, "Title and author are required (up to 500 characters); description up to 60 KB")
			return
		}
		if err := normalizeBookShelf(&book); err != nil {
			sendJobResponse(w, 400, nil, err.Error())
			return
		}
		if !validLibraryDate(book.PublicationDate) {
			sendJobResponse(w, 400, nil, "Publication date must be YYYY, YYYY-MM, or YYYY-MM-DD")
			return
		}
		if book.TotalPages != nil && !validLibraryPageCount(*book.TotalPages) {
			sendJobResponse(w, 400, nil, "Total pages must be between 1 and 1,000,000, or left blank")
			return
		}
		if !validLibraryISBN(book.ISBN) {
			sendJobResponse(w, 400, nil, "Enter a valid ISBN-10 or ISBN-13, or leave it blank")
			return
		}
		if book.Chapters != nil {
			if err := validateBookChapters(*book.Chapters); err != nil {
				sendJobResponse(w, 400, nil, err.Error())
				return
			}
		}
		if book.Progress != nil {
			p := book.Progress
			if r.Method != http.MethodPut || p.CurrentPage == nil || *p.CurrentPage < 0 || *p.CurrentPage > 1000000 || (p.TotalPages == nil && *p.CurrentPage != 0) || (p.TotalPages != nil && (*p.TotalPages < 1 || *p.TotalPages > 1000000 || *p.CurrentPage > *p.TotalPages)) {
				sendJobResponse(w, 400, nil, "Enter a total from 1 to 1,000,000 and a current page between 0 and the total, or leave the total blank with current page 0")
				return
			}
		}
	}
	tx, err := libraryTransaction(r)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save book")
		return
	}
	defer tx.Rollback()
	fileUndo := &models.FileUndo{}
	committed := false
	defer func() {
		if !committed {
			if err := fileUndo.Rollback(); err != nil {
				log.Printf("could not restore linked lesson files: %v", err)
			}
		}
	}()
	var oldCover, oldOriginal string
	var oldTitle, oldAuthor string
	var oldSubjects []int64
	var needsReview bool
	var removedImages []string
	var progressResult bookProgressResult
	if id > 0 {
		if tx.QueryRowContext(r.Context(), "SELECT COALESCE(cover_image_id,''), COALESCE(original_image_id,''), review_required,title,author FROM books WHERE id=? AND user_id=? FOR UPDATE", id, user).Scan(&oldCover, &oldOriginal, &needsReview, &oldTitle, &oldAuthor) != nil {
			sendJobResponse(w, 404, nil, "Book not found")
			return
		}
		if needsReview {
			sendJobResponse(w, 409, nil, "Review this book before changing it")
			return
		}
		if r.Method == http.MethodPut {
			oldSubjects, err = models.MetadataSubjects(r.Context(), tx, user, "book", id)
			if err != nil {
				sendJobResponse(w, 500, nil, "Could not load book subjects")
				return
			}
		}
	}
	if id == 0 && book.BatchKey != "" {
		var existing int64
		if err = tx.QueryRowContext(r.Context(), "SELECT id FROM books WHERE user_id=? AND batch_key=?", user, book.BatchKey).Scan(&existing); err == nil {
			sendJobResponse(w, 200, map[string]any{"id": existing}, "")
			return
		} else if err != sql.ErrNoRows {
			sendJobResponse(w, 500, nil, "Could not save book")
			return
		}
	}
	if r.Method == http.MethodDelete {
		if err = garden.RetireBookCascade(r.Context(), tx, int64(user), id); err == nil {
			_, err = tx.ExecContext(r.Context(), "DELETE FROM books WHERE id=? AND user_id=?", id, user)
		}
		if err == nil && needsReview {
			for _, imageID := range []string{oldCover, oldOriginal} {
				if imageID == "" {
					continue
				}
				var result sql.Result
				result, err = tx.ExecContext(r.Context(), `DELETE FROM library_images WHERE id=? AND user_id=? AND NOT EXISTS (SELECT 1 FROM books WHERE user_id=? AND (cover_image_id=? OR original_image_id=?))`, imageID, user, user, imageID, imageID)
				if err != nil {
					break
				}
				if count, _ := result.RowsAffected(); count > 0 {
					removedImages = append(removedImages, imageID)
				}
			}
		}
	} else {
		for _, imageID := range []string{book.CoverImageID, book.OriginalImageID} {
			if imageID == "" {
				continue
			}
			var found string
			if !lessonFileID.MatchString(imageID) || tx.QueryRowContext(r.Context(), "SELECT id FROM library_images WHERE id=? AND user_id=?", imageID, user).Scan(&found) != nil {
				sendJobResponse(w, 400, nil, "Selected image is unavailable")
				return
			}
		}
		if err == nil {
			err = validateBookShelf(r.Context(), tx, user, book.ShelfID, book.ShelfSectionID)
			if err != nil {
				sendJobResponse(w, 400, nil, err.Error())
				return
			}
		}
		args := []any{book.Title, book.Author, book.Description, book.ISBN, book.PublicationDate, book.ShelfID, book.ShelfSectionID, nullableLibraryImage(book.CoverImageID), nullableLibraryImage(book.OriginalImageID), book.TotalPages}
		if id == 0 {
			var result sql.Result
			var key any
			if book.BatchKey != "" {
				key = book.BatchKey
			}
			result, err = tx.ExecContext(r.Context(), `INSERT INTO books(title,author,description,isbn,publication_date,shelf_id,shelf_section_id,cover_image_id,original_image_id,total_pages,user_id,review_required,batch_key,review_warning) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, append(args, user, book.ReviewRequired, key, book.ReviewWarning)...)
			if err == nil {
				id, err = result.LastInsertId()
				if err == nil {
					_, err = garden.EnsureSource(r.Context(), tx, garden.Identity{UserID: int64(user), App: "zapohteh", SourceType: "book", SourceKey: strconv.FormatInt(id, 10)})
				}
			}
		} else {
			_, err = tx.ExecContext(r.Context(), `UPDATE books SET title=?,author=?,description=?,isbn=?,publication_date=?,shelf_id=?,shelf_section_id=?,cover_image_id=?,original_image_id=?,total_pages=COALESCE(?,total_pages) WHERE id=? AND user_id=?`, append(args, id, user)...)
		}
		if err == nil && book.Progress != nil {
			progressResult, err = saveBookProgress(r.Context(), tx, user, id, *book.Progress.CurrentPage, book.Progress.TotalPages)
		}
		if err == nil && book.Chapters != nil {
			var chapters []byte
			chapters, err = json.Marshal(book.Chapters)
			if err == nil {
				_, err = tx.ExecContext(r.Context(), `UPDATE books SET chapter_summaries=? WHERE id=? AND user_id=?`, string(chapters), id, user)
			}
		}
		if err == nil {
			for _, kind := range []string{"subject", "list"} {
				_, err = tx.ExecContext(r.Context(), `DELETE FROM book_`+kind+`_memberships WHERE book_id=? AND user_id=?`, id, user)
				if err != nil {
					break
				}
				ids := book.CategoryIDs
				table := "subjects"
				if kind == "list" {
					ids = book.ListIDs
					table = "book_lists"
				}
				seen := map[int64]bool{}
				for _, groupID := range ids {
					if seen[groupID] {
						continue
					}
					seen[groupID] = true
					var found int64
					if tx.QueryRowContext(r.Context(), `SELECT id FROM `+table+` WHERE id=? AND user_id=?`, groupID, user).Scan(&found) != nil {
						sendJobResponse(w, 400, nil, "A selected category or list is unavailable")
						return
					}
					_, err = tx.ExecContext(r.Context(), `INSERT INTO book_`+kind+`_memberships(user_id,book_id,`+kind+`_id) VALUES(?,?,?)`, user, id, groupID)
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
	if err == nil && r.Method == http.MethodPut {
		changes := models.MetadataChanges{}
		if oldTitle != book.Title {
			changes.Title = &book.Title
		}
		if oldAuthor != book.Author {
			changes.Author = &book.Author
		}
		if !models.SameMetadataSubjects(oldSubjects, book.CategoryIDs) {
			changes.Subjects = &book.CategoryIDs
		}
		err = models.SyncLinkedMetadata(r.Context(), tx, fileUndo, user, "book", id, changes)
		if err != nil {
			sendJobResponse(w, 409, nil, "Could not synchronize linked content: "+err.Error())
			return
		}
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save book")
		return
	}
	if err = tx.Commit(); err != nil {
		sendJobResponse(w, 500, nil, "Could not save book")
		return
	}
	committed = true
	if r.Method == http.MethodDelete {
		for _, imageID := range removedImages {
			removeLibraryImageFiles(user, imageID)
		}
		dir, cleanupErr := utils.BookExcerptDir(user, id)
		if cleanupErr == nil {
			cleanupErr = os.RemoveAll(filepath.Dir(dir))
		}
		if cleanupErr != nil {
			log.Printf("could not remove excerpt photos for deleted book %d: %v", id, cleanupErr)
		}
		legacy, legacyErr := utils.AttachmentDir()
		if legacyErr == nil {
			legacyErr = os.RemoveAll(filepath.Join(legacy, fmt.Sprintf("user_%d", user), fmt.Sprintf("book_%d", id)))
		}
		if legacyErr != nil {
			log.Printf("could not remove legacy excerpt photos for deleted book %d: %v", id, legacyErr)
		}
	}
	result := map[string]any{"id": id}
	if book.Progress != nil {
		result["progress"] = map[string]any{"id": id, "currentPage": *book.Progress.CurrentPage, "totalPages": book.Progress.TotalPages, "started": progressResult.Started, "completed": progressResult.Completed, "firstCompletion": progressResult.FirstCompletion, "targets": progressResult.Targets}
	}
	sendJobResponse(w, 200, result, "")
}

func LibraryBookReviewHandler(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if id <= 0 {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	result, err := RouterConfig.DB.Conn.ExecContext(r.Context(), "UPDATE books SET review_required=0, review_warning=NULL WHERE id=? AND user_id=? AND review_required=1 AND NOT EXISTS (SELECT 1 FROM course_jobs WHERE result_book_id=books.id AND user_id=books.user_id AND status IN ('queued','running'))", id, libraryUser(r))
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not mark book reviewed")
		return
	}
	count, err := result.RowsAffected()
	if err != nil || count == 0 {
		sendJobResponse(w, 409, nil, "Book not found, already reviewed, or still being created")
		return
	}
	sendJobResponse(w, 200, map[string]any{"id": id}, "")
}

func nullableLibraryImage(value string) any {
	if value == "" {
		return nil
	}
	return value
}

func libraryShelfGroupHandler(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if r.Method != http.MethodPost && id <= 0 {
		sendJobResponse(w, 404, nil, "Shelf not found")
		return
	}
	var input libraryShelfInput
	if r.Method != http.MethodDelete {
		if !libraryJSON(w, r, &input) {
			return
		}
		input.Name, input.Description = strings.TrimSpace(input.Name), strings.TrimSpace(input.Description)
		if input.Name == "" || utf8.RuneCountInString(input.Name) > 255 || len(input.Description) > 60000 {
			sendJobResponse(w, 400, nil, "Name is required (up to 255 characters); description up to 60 KB")
			return
		}
		if _, valid := libraryIconSet[input.Icon]; !valid {
			sendJobResponse(w, 400, nil, "Choose a shelf icon")
			return
		}
		if input.Color == "" {
			input.Color = libraryDefaultIconColor
		}
		if !libraryColor.MatchString(input.Color) {
			sendJobResponse(w, 400, nil, "Choose a shelf icon color")
			return
		}
		if input.Sections != nil {
			if len(*input.Sections) > 500 {
				sendJobResponse(w, 400, nil, "A shelf can have at most 500 sections")
				return
			}
			seen := map[string]bool{}
			for i := range *input.Sections {
				section := &(*input.Sections)[i]
				section.Name = strings.TrimSpace(section.Name)
				if section.Name == "" || utf8.RuneCountInString(section.Name) > 255 {
					sendJobResponse(w, 400, nil, "Each shelf section needs a name up to 255 characters")
					return
				}
				key := strings.ToLower(section.Name)
				if seen[key] {
					sendJobResponse(w, 400, nil, "Section names must be unique within a shelf")
					return
				}
				seen[key] = true
				if section.ID != nil && *section.ID <= 0 {
					section.ID = nil
				}
			}
		}
	}
	tx, err := libraryTransaction(r)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save shelf")
		return
	}
	defer tx.Rollback()
	user := libraryUser(r)
	if id > 0 {
		var found int64
		if tx.QueryRowContext(r.Context(), `SELECT id FROM book_shelves WHERE id=? AND user_id=?`, id, user).Scan(&found) != nil {
			sendJobResponse(w, 404, nil, "Shelf not found")
			return
		}
	}
	if r.Method == http.MethodDelete {
		if _, err = tx.ExecContext(r.Context(), `DELETE FROM book_shelves WHERE id=? AND user_id=?`, id, user); err != nil {
			sendJobResponse(w, 500, nil, "Could not delete shelf")
			return
		}
		if tx.Commit() != nil {
			sendJobResponse(w, 500, nil, "Could not delete shelf")
			return
		}
		sendJobResponse(w, 200, map[string]any{"id": id}, "")
		return
	}
	if id == 0 {
		var result sql.Result
		result, err = tx.ExecContext(r.Context(), `INSERT INTO book_shelves(name,description,icon,color,user_id) VALUES(?,?,?,?,?)`, input.Name, input.Description, input.Icon, input.Color, user)
		if err == nil {
			id, err = result.LastInsertId()
		}
	} else {
		_, err = tx.ExecContext(r.Context(), `UPDATE book_shelves SET name=?,description=?,icon=?,color=? WHERE id=? AND user_id=?`, input.Name, input.Description, input.Icon, input.Color, id, user)
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save shelf")
		return
	}
	if input.Sections != nil {
		existing := map[int64]bool{}
		rows, queryErr := tx.QueryContext(r.Context(), `SELECT id FROM book_shelf_sections WHERE shelf_id=? AND user_id=?`, id, user)
		if queryErr != nil {
			sendJobResponse(w, 500, nil, "Could not save shelf")
			return
		}
		for rows.Next() {
			var sectionID int64
			if err = rows.Scan(&sectionID); err != nil {
				break
			}
			existing[sectionID] = true
		}
		rowErr := rows.Err()
		rows.Close()
		if err != nil || rowErr != nil {
			sendJobResponse(w, 500, nil, "Could not save shelf")
			return
		}
		keep := map[int64]bool{}
		for position, section := range *input.Sections {
			if section.ID != nil {
				if !existing[*section.ID] {
					sendJobResponse(w, 400, nil, "A shelf section is unavailable")
					return
				}
				if _, err = tx.ExecContext(r.Context(), `UPDATE book_shelf_sections SET name=?,position=? WHERE id=? AND shelf_id=? AND user_id=?`, section.Name, position, *section.ID, id, user); err != nil {
					break
				}
				keep[*section.ID] = true
				continue
			}
			var result sql.Result
			result, err = tx.ExecContext(r.Context(), `INSERT INTO book_shelf_sections(user_id,shelf_id,name,position) VALUES(?,?,?,?)`, user, id, section.Name, position)
			if err != nil {
				break
			}
			if newID, idErr := result.LastInsertId(); idErr == nil {
				keep[newID] = true
			}
		}
		if err == nil {
			for existingID := range existing {
				if keep[existingID] {
					continue
				}
				if _, err = tx.ExecContext(r.Context(), `DELETE FROM book_shelf_sections WHERE id=? AND shelf_id=? AND user_id=?`, existingID, id, user); err != nil {
					break
				}
			}
		}
		if err != nil {
			sendJobResponse(w, 500, nil, "Could not save shelf")
			return
		}
	}
	sections := []libraryShelfSection{}
	rows, queryErr := tx.QueryContext(r.Context(), `SELECT id, name, position FROM book_shelf_sections WHERE shelf_id=? AND user_id=? ORDER BY position, id`, id, user)
	if queryErr != nil {
		sendJobResponse(w, 500, nil, "Could not save shelf")
		return
	}
	for rows.Next() {
		var section libraryShelfSection
		if err = rows.Scan(&section.ID, &section.Name, &section.Position); err != nil {
			break
		}
		sections = append(sections, section)
	}
	rowErr := rows.Err()
	rows.Close()
	if err != nil || rowErr != nil {
		sendJobResponse(w, 500, nil, "Could not save shelf")
		return
	}
	if tx.Commit() != nil {
		sendJobResponse(w, 500, nil, "Could not save shelf")
		return
	}
	sendJobResponse(w, 200, map[string]any{"id": id, "name": input.Name, "description": input.Description, "icon": input.Icon, "color": input.Color, "sections": sections}, "")
}

func LibraryGroupHandler(w http.ResponseWriter, r *http.Request) {
	kind := r.PathValue("kind")
	if kind == "shelves" {
		libraryShelfGroupHandler(w, r)
		return
	}
	if kind != "lists" {
		sendJobResponse(w, 404, nil, "Collection not found")
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if r.Method != http.MethodPost && id <= 0 {
		sendJobResponse(w, 404, nil, "Collection not found")
		return
	}
	var group libraryGroup
	if r.Method != http.MethodDelete {
		if !libraryJSON(w, r, &group) {
			return
		}
		group.Name, group.Description = strings.TrimSpace(group.Name), strings.TrimSpace(group.Description)
		if group.Name == "" || utf8.RuneCountInString(group.Name) > 255 || len(group.Description) > 60000 {
			sendJobResponse(w, 400, nil, "Name is required (up to 255 characters); description up to 60 KB")
			return
		}
		if kind == "categories" && !libraryColor.MatchString(group.Color) {
			sendJobResponse(w, 400, nil, "Choose a category color")
			return
		}
		if kind == "lists" {
			if _, valid := libraryIconSet[group.Icon]; !valid {
				sendJobResponse(w, 400, nil, "Choose a list icon")
				return
			}
			if group.Color == "" {
				group.Color = libraryDefaultIconColor
			}
			if !libraryColor.MatchString(group.Color) {
				sendJobResponse(w, 400, nil, "Choose a list icon color")
				return
			}
		}
	}
	tx, err := libraryTransaction(r)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save collection")
		return
	}
	defer tx.Rollback()
	user := libraryUser(r)
	if id > 0 {
		var found int64
		if tx.QueryRowContext(r.Context(), `SELECT id FROM book_`+kind+` WHERE id=? AND user_id=?`, id, user).Scan(&found) != nil {
			sendJobResponse(w, 404, nil, "Collection not found")
			return
		}
	}
	if kind == "categories" {
		if r.Method == http.MethodDelete {
			var count int
			err = tx.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM book_categories WHERE parent_id=? AND user_id=?", id, user).Scan(&count)
			if err != nil {
				sendJobResponse(w, 500, nil, "Could not check subcategories")
				return
			}
			if count > 0 {
				sendJobResponse(w, 409, nil, "Move or delete subcategories first. Books will not be deleted.")
				return
			}
		}
		if r.Method != http.MethodDelete && group.ParentID != nil {
			parent := *group.ParentID
			seen := map[int64]bool{}
			for {
				if parent <= 0 || parent == id || seen[parent] {
					sendJobResponse(w, 400, nil, "A category cannot be nested inside itself or its descendants")
					return
				}
				seen[parent] = true
				var next sql.NullInt64
				if tx.QueryRowContext(r.Context(), "SELECT parent_id FROM book_categories WHERE id=? AND user_id=?", parent, user).Scan(&next) != nil {
					sendJobResponse(w, 400, nil, "Parent category is unavailable")
					return
				}
				if !next.Valid {
					break
				}
				parent = next.Int64
			}
		}
	}
	if r.Method == http.MethodDelete {
		_, err = tx.ExecContext(r.Context(), `DELETE FROM book_`+kind+` WHERE id=? AND user_id=?`, id, user)
	} else {
		columns := "name,description,color,parent_id"
		args := []any{group.Name, group.Description, group.Color, group.ParentID}
		updates := "name=?,description=?,color=?,parent_id=?"
		if kind == "lists" {
			columns = "name,description,icon,color"
			args = []any{group.Name, group.Description, group.Icon, group.Color}
			updates = "name=?,description=?,icon=?,color=?"
		}
		if id == 0 {
			placeholders := "?,?,?,?,?"
			var result sql.Result
			result, err = tx.ExecContext(r.Context(), `INSERT INTO book_`+kind+` (`+columns+`,user_id) VALUES (`+placeholders+`)`, append(args, user)...)
			if err == nil {
				id, err = result.LastInsertId()
			}
		} else {
			_, err = tx.ExecContext(r.Context(), `UPDATE book_`+kind+` SET `+updates+` WHERE id=? AND user_id=?`, append(args, id, user)...)
		}
	}
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not save collection")
		return
	}
	if tx.Commit() != nil {
		sendJobResponse(w, 500, nil, "Could not save collection")
		return
	}
	sendJobResponse(w, 200, map[string]any{"id": id}, "")
}

// Validate the actual image contents, including a full decode, before using it.
func validateLibraryImage(data []byte) (image.Image, string, error) {
	if len(data) == 0 || len(data) > 10<<20 {
		return nil, "", fmt.Errorf("Choose a nonempty JPEG or PNG image up to 10 MB")
	}
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || (format != "jpeg" && format != "png") || config.Width <= 0 || config.Height <= 0 || int64(config.Width)*int64(config.Height) > 20_000_000 {
		return nil, "", fmt.Errorf("Use a valid JPEG or PNG image, at most 20 megapixels")
	}
	if format == "png" {
		animated, err := imagecompression.AnimationPresent(data, ".png")
		if err != nil || animated {
			return nil, "", fmt.Errorf("Use a valid, non-animated JPEG or PNG image")
		}
	}
	decoded, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, "", fmt.Errorf("Could not decode image")
	}
	return decoded, "." + format, nil
}

// Some image workflows, including local OCR, use a validated PNG.
func libraryPNG(data []byte) ([]byte, error) {
	decoded, _, err := validateLibraryImage(data)
	if err != nil {
		return nil, err
	}
	var output bytes.Buffer
	if err = png.Encode(&output, decoded); err != nil {
		return nil, err
	}
	if output.Len() > 10<<20 {
		bounds := decoded.Bounds()
		width, height := bounds.Dx(), bounds.Dy()
		scale := math.Sqrt(2_000_000 / float64(width*height))
		if scale > 1 {
			scale = 1
		}
		newWidth, newHeight := max(1, int(float64(width)*scale)), max(1, int(float64(height)*scale))
		resized := image.NewRGBA(image.Rect(0, 0, newWidth, newHeight))
		for y := 0; y < newHeight; y++ {
			// Sample at pixel centers and interpolate premultiplied colors.
			sy := (float64(y)+0.5)*float64(height)/float64(newHeight) - 0.5
			y0 := max(0, int(math.Floor(sy)))
			y1 := min(y0+1, height-1)
			fy := max(0, sy-float64(y0))
			for x := 0; x < newWidth; x++ {
				sx := (float64(x)+0.5)*float64(width)/float64(newWidth) - 0.5
				x0 := max(0, int(math.Floor(sx)))
				x1 := min(x0+1, width-1)
				fx := max(0, sx-float64(x0))
				r00, g00, b00, a00 := decoded.At(bounds.Min.X+x0, bounds.Min.Y+y0).RGBA()
				r10, g10, b10, a10 := decoded.At(bounds.Min.X+x1, bounds.Min.Y+y0).RGBA()
				r01, g01, b01, a01 := decoded.At(bounds.Min.X+x0, bounds.Min.Y+y1).RGBA()
				r11, g11, b11, a11 := decoded.At(bounds.Min.X+x1, bounds.Min.Y+y1).RGBA()
				channel := func(c00, c10, c01, c11 uint32) uint8 {
					return uint8(((1-fy)*((1-fx)*float64(c00)+fx*float64(c10)) + fy*((1-fx)*float64(c01)+fx*float64(c11))) / 257)
				}
				index := resized.PixOffset(x, y)
				resized.Pix[index] = channel(r00, r10, r01, r11)
				resized.Pix[index+1] = channel(g00, g10, g01, g11)
				resized.Pix[index+2] = channel(b00, b10, b01, b11)
				resized.Pix[index+3] = channel(a00, a10, a01, a11)
			}
		}
		output.Reset()
		if err = png.Encode(&output, resized); err != nil {
			return nil, err
		}
		if output.Len() > 10<<20 {
			return nil, fmt.Errorf("Could not reduce image below the 10 MiB processing limit")
		}
	}
	return output.Bytes(), nil
}

func storeLibraryImage(r *http.Request, data []byte, kind string) (string, error) {
	// Keep the existing 10 MiB limit, including after re-encoding.
	if len(data) == 0 || len(data) > 10<<20 {
		return "", fmt.Errorf("compressed image exceeds the 10 MiB library limit")
	}
	var random [16]byte
	if _, err := rand.Read(random[:]); err != nil {
		return "", err
	}
	id := hex.EncodeToString(random[:])
	tx, err := libraryTransaction(r)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	user := libraryUser(r)
	// Unattached previews expire after a day; remove files only after commit.
	rows, err := tx.QueryContext(r.Context(), `SELECT i.id FROM library_images i LEFT JOIN books b ON b.user_id=i.user_id AND (b.cover_image_id=i.id OR b.original_image_id=i.id) WHERE i.user_id=? AND b.id IS NULL AND i.created_at < NOW() - INTERVAL 1 DAY AND NOT EXISTS (SELECT 1 FROM course_jobs j WHERE j.user_id=i.user_id AND j.source='book' AND j.dismissed=0 AND j.status IN ('queued','running','paused','failed','interrupted') AND JSON_VALID(j.checkpoint_json) AND (JSON_UNQUOTE(JSON_EXTRACT(j.checkpoint_json,'$.originalId'))=i.id OR JSON_UNQUOTE(JSON_EXTRACT(j.checkpoint_json,'$.coverId'))=i.id OR (JSON_VALID(j.input_json) AND (JSON_UNQUOTE(JSON_EXTRACT(j.input_json,'$.book.coverImageId'))=i.id OR JSON_UNQUOTE(JSON_EXTRACT(j.input_json,'$.book.originalImageId'))=i.id))))`, user)
	if err != nil {
		return "", err
	}
	var expired []string
	for rows.Next() {
		var imageID string
		if err := rows.Scan(&imageID); err != nil {
			rows.Close()
			return "", err
		}
		expired = append(expired, imageID)
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return "", err
	}
	rows.Close()
	_, err = tx.ExecContext(r.Context(), `DELETE i FROM library_images i LEFT JOIN books b ON b.user_id=i.user_id AND (b.cover_image_id=i.id OR b.original_image_id=i.id) WHERE i.user_id=? AND b.id IS NULL AND i.created_at < NOW() - INTERVAL 1 DAY AND NOT EXISTS (SELECT 1 FROM course_jobs j WHERE j.user_id=i.user_id AND j.source='book' AND j.dismissed=0 AND j.status IN ('queued','running','paused','failed','interrupted') AND JSON_VALID(j.checkpoint_json) AND (JSON_UNQUOTE(JSON_EXTRACT(j.checkpoint_json,'$.originalId'))=i.id OR JSON_UNQUOTE(JSON_EXTRACT(j.checkpoint_json,'$.coverId'))=i.id OR (JSON_VALID(j.input_json) AND (JSON_UNQUOTE(JSON_EXTRACT(j.input_json,'$.book.coverImageId'))=i.id OR JSON_UNQUOTE(JSON_EXTRACT(j.input_json,'$.book.originalImageId'))=i.id))))`, user)
	if err != nil {
		return "", err
	}
	var used int64
	if err = tx.QueryRowContext(r.Context(), "SELECT COALESCE(SUM(GREATEST(size_bytes,OCTET_LENGTH(image_data))),0) FROM library_images WHERE user_id=?", user).Scan(&used); err != nil {
		return "", err
	}
	if used+int64(len(data)) > 500<<20 {
		return "", fmt.Errorf("Library image storage limit (500 MB) reached")
	}
	ext := ".webp"
	if http.DetectContentType(data) == "image/png" {
		ext = ".png"
	} else if http.DetectContentType(data) != "image/webp" {
		return "", fmt.Errorf("unsupported image format")
	}
	dir := utils.LibraryImageDir(user)
	if err = os.MkdirAll(dir, 0700); err != nil {
		return "", err
	}
	path := filepath.Join(dir, id+ext)
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return "", err
	}
	installed := false
	defer func() {
		if !installed {
			os.Remove(path)
		}
	}()
	_, err = f.Write(data)
	closeErr := f.Close()
	if err != nil {
		return "", err
	}
	if closeErr != nil {
		return "", closeErr
	}
	if _, err = tx.ExecContext(r.Context(), "INSERT INTO library_images(id,user_id,kind,image_data,size_bytes) VALUES(?,?,?,X'',?)", id, user, kind, len(data)); err != nil {
		return "", err
	}
	if err = tx.Commit(); err != nil {
		return "", err
	}
	installed = true
	for _, imageID := range expired {
		removeLibraryImageFiles(user, imageID)
	}
	return id, nil
}

func removeLibraryImageFiles(user uint, id string) {
	for _, ext := range []string{".png", ".webp"} {
		if err := os.Remove(filepath.Join(utils.LibraryImageDir(user), id+ext)); err != nil && !os.IsNotExist(err) {
			log.Printf("could not remove library image %s: %v", id, err)
		}
	}
}

func loadLibraryImage(r *http.Request, id string) ([]byte, error) {
	if !lessonFileID.MatchString(id) {
		return nil, sql.ErrNoRows
	}
	user := libraryUser(r)
	var legacy []byte
	if err := RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT image_data FROM library_images WHERE id=? AND user_id=?", id, user).Scan(&legacy); err != nil {
		return nil, err
	}
	if len(legacy) > 0 {
		return legacy, nil
	}
	root, err := os.OpenRoot(utils.LibraryImageDir(user))
	if err != nil {
		return nil, err
	}
	defer root.Close()
	for _, ext := range []string{".webp", ".png"} {
		name := id + ext
		info, err := root.Lstat(name)
		if os.IsNotExist(err) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if !info.Mode().IsRegular() || info.Size() > 10<<20 {
			return nil, fmt.Errorf("invalid stored image")
		}
		f, err := root.Open(name)
		if err != nil {
			return nil, err
		}
		data, readErr := io.ReadAll(io.LimitReader(f, (10<<20)+1))
		f.Close()
		if readErr != nil {
			return nil, readErr
		}
		if len(data) > 10<<20 {
			return nil, fmt.Errorf("invalid stored image")
		}
		return data, nil
	}
	return nil, os.ErrNotExist
}

func LibraryImageHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method == http.MethodGet {
		id := r.PathValue("id")
		data, err := loadLibraryImage(r, id)
		if err != nil {
			sendJobResponse(w, 404, nil, "Image not found")
			return
		}
		contentType := http.DetectContentType(data)
		if contentType != "image/png" && contentType != "image/webp" {
			sendJobResponse(w, 500, nil, "Stored image has an unsupported format")
			return
		}
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Write(data)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 11<<20)
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		if r.MultipartForm != nil {
			r.MultipartForm.RemoveAll()
		}
		sendJobResponse(w, 413, nil, "Upload one image up to 10 MB")
		return
	}
	defer r.MultipartForm.RemoveAll()
	file, _, err := r.FormFile("file")
	if err != nil {
		sendJobResponse(w, 400, nil, "Choose a cover image")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, (10<<20)+1))
	if err != nil {
		sendJobResponse(w, 400, nil, "Could not read image")
		return
	}
	_, ext, err := validateLibraryImage(data)
	if err != nil {
		sendJobResponse(w, 400, nil, err.Error())
		return
	}
	data, _, _, err = imagecompression.Process(r.Context(), data, ext, "attachment")
	if err != nil {
		sendJobResponse(w, 502, nil, "Could not compress cover photograph: "+err.Error())
		return
	}
	id, err := storeLibraryImage(r, data, "photo")
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not store image; storage may be full")
		return
	}
	sendJobResponse(w, 201, map[string]string{"id": id}, "")
}

func LibraryAIHandler(w http.ResponseWriter, r *http.Request) {
	user := libraryUser(r)
	if _, loaded := libraryAIRunning.LoadOrStore(user, true); loaded {
		sendJobResponse(w, 429, nil, "A library AI request is already running; wait for it to finish")
		return
	}
	defer libraryAIRunning.Delete(user)
	var input struct {
		ImageID         string `json:"imageId"`
		Title           string `json:"title"`
		Author          string `json:"author"`
		Artistic        bool   `json:"artistic"`
		ISBN            string `json:"isbn"`
		PublicationDate string `json:"publicationDate"`
		Reference       string `json:"reference"`
	}
	if !libraryJSON(w, r, &input) {
		return
	}
	if r.PathValue("action") == "reference" {
		reference := strings.TrimSpace(input.Reference)
		if reference == "" || utf8.RuneCountInString(reference) > 10000 {
			sendJobResponse(w, 400, nil, "Enter a reference up to 10,000 characters")
			return
		}
		result, err := lib.NewOpenAIService().IdentifyBookReference(r.Context(), reference)
		if err != nil {
			sendJobResponse(w, 502, nil, err.Error())
			return
		}
		result.ISBN = strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(strings.TrimSpace(result.ISBN)))
		if !validLibraryISBN(result.ISBN) {
			result.ISBN = ""
			result.Warning += " ISBN could not be verified and was left blank."
		}
		result.PublicationDate = strings.TrimSpace(result.PublicationDate)
		if !validLibraryDate(result.PublicationDate) {
			result.PublicationDate = ""
			result.Warning += " Publication date could not be verified and was left blank."
		}
		if !validLibraryPageCount(result.PageCount) {
			result.PageCount = 0
			result.Warning += " Page count could not be determined."
		}
		sendJobResponse(w, 200, result, "")
		return
	}
	if r.PathValue("action") == "chapters" {
		input.Title, input.Author = strings.TrimSpace(input.Title), strings.TrimSpace(input.Author)
		input.ISBN = strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(strings.TrimSpace(input.ISBN)))
		input.PublicationDate = strings.TrimSpace(input.PublicationDate)
		if input.Title == "" || input.Author == "" || utf8.RuneCountInString(input.Title) > 500 || utf8.RuneCountInString(input.Author) > 500 || !validLibraryISBN(input.ISBN) || !validLibraryDate(input.PublicationDate) {
			sendJobResponse(w, 400, nil, "Enter a title and author, and use a valid ISBN or publication date if provided, before generating chapters")
			return
		}
		result, err := lib.NewOpenAIService().SuggestBookChapters(r.Context(), input.Title, input.Author, input.ISBN, input.PublicationDate)
		if err != nil {
			sendJobResponse(w, 502, nil, err.Error())
			return
		}
		sendJobResponse(w, 200, result, "")
		return
	}
	action := r.PathValue("action")
	if action != "identify" && action != "cover" {
		sendJobResponse(w, 404, nil, "AI action not found")
		return
	}
	var data []byte
	if action == "identify" || input.ImageID != "" || !input.Artistic {
		var err error
		data, err = loadLibraryImage(r, input.ImageID)
		if err != nil {
			sendJobResponse(w, 404, nil, "Cover photograph not found")
			return
		}
	}
	service := lib.NewOpenAIService()
	if action == "identify" {
		result, err := service.IdentifyBook(r.Context(), data)
		if err != nil {
			sendJobResponse(w, 502, nil, err.Error())
			return
		}
		// Unverified edition data is safer left blank than accepted as a valid value.
		result.ISBN = strings.ToUpper(strings.NewReplacer("-", "", " ", "").Replace(result.ISBN))
		if !validLibraryISBN(result.ISBN) {
			result.ISBN = ""
			result.Warning += " ISBN could not be verified and was left blank."
		}
		if !validLibraryDate(result.PublicationDate) {
			result.PublicationDate = ""
			result.Warning += " Publication date could not be verified and was left blank."
		}
		if !validLibraryPageCount(result.PageCount) {
			result.PageCount = 0
			result.Warning += " Page count could not be determined."
		}
		sendJobResponse(w, 200, result, "")
		return
	}
	if strings.TrimSpace(input.Title) == "" || strings.TrimSpace(input.Author) == "" || utf8.RuneCountInString(input.Title) > 500 || utf8.RuneCountInString(input.Author) > 500 {
		sendJobResponse(w, 400, nil, "Enter the title and author before generating a cover")
		return
	}
	if _, _, err := imagecompression.Config(); err != nil {
		sendJobResponse(w, 502, nil, err.Error())
		return
	}
	var generated []byte
	var err error
	var usedArtwork bool
	if input.ImageID == "" && input.Artistic {
		generated, err = service.GenerateArtisticBookCover(r.Context(), input.Title, input.Author)
		usedArtwork = true
	} else {
		generated, usedArtwork, err = service.ReconstructBookCover(r.Context(), data, input.Title, input.Author, input.Artistic)
	}
	if err != nil {
		sendJobResponse(w, 502, nil, err.Error())
		return
	}
	generated, err = libraryPNG(generated)
	if err != nil {
		sendJobResponse(w, 502, nil, "Generated cover was not a usable PNG; your metadata and photograph are still available")
		return
	}
	generated, _, _, err = imagecompression.Process(r.Context(), generated, ".png", "cover")
	if err != nil {
		sendJobResponse(w, 502, nil, "Generated cover could not be compressed: "+err.Error())
		return
	}
	kind := "reconstructed"
	if input.Artistic || usedArtwork {
		kind = "artistic"
	}
	id, err := storeLibraryImage(r, generated, kind)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not store generated cover")
		return
	}
	sendJobResponse(w, 200, map[string]string{"id": id, "kind": kind}, "")
}
