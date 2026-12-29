package api

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"zapohteh/internal/lib"
)

// libraryBookSummary is the lightweight payload returned by the paginated book
// list. It deliberately omits heavy per-book data (chapter summaries, original
// image id, description, isbn, publication date) that is only needed once a
// book is opened or edited.
type libraryBookSummary struct {
	ID               int64               `json:"id"`
	Title            string              `json:"title"`
	Author           string              `json:"author"`
	CoverImageID     string              `json:"coverImageId"`
	ReviewRequired   bool                `json:"reviewRequired"`
	ReviewWarning    string              `json:"reviewWarning"`
	IsRead           bool                `json:"isRead"`
	ReadingStarted   bool                `json:"readingStarted"`
	CurrentPage      int                 `json:"currentPage"`
	TotalPages       *int                `json:"totalPages"`
	FinishedAt       *time.Time          `json:"finishedAt"`
	Location         string              `json:"location"`
	ShelfID          *int64              `json:"shelfId"`
	ShelfSectionID   *int64              `json:"shelfSectionId"`
	ShelfName        *string             `json:"shelfName"`
	ShelfSectionName *string             `json:"shelfSectionName"`
	CategoryIDs      []int64             `json:"categoryIds"`
	ListIDs          []int64             `json:"listIds"`
	Links            []contentLinkOption `json:"links"`
	Rating           *float64            `json:"rating"`
}

type libraryFilterClause struct {
	key   string
	value string
}

type librarySortClause struct {
	field     string
	direction string
}

var libraryDatePattern = regexp.MustCompile(`^\d{4}(-\d{2}(-\d{2})?)?$`)
var librarySortPattern = regexp.MustCompile(`^([a-z ]+?)(?:\s*:\s*|\s+)(asc|desc)$`)

func libraryFilterKey(name string) string {
	switch name {
	case "date created", "created":
		return "created"
	case "date started", "started":
		return "started"
	case "date finished", "finished":
		return "finished"
	case "subject category", "subject", "category":
		return "subject"
	case "shelf":
		return "shelf"
	case "title":
		return "title"
	case "author":
		return "author"
	case "status":
		return "status"
	case "sort":
		return "sort"
	default:
		return "invalid"
	}
}

func parseLibraryFilterClauses(query string) []libraryFilterClause {
	parts := strings.Split(query, ",")
	clauses := make([]libraryFilterClause, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		// Only @-prefixed segments are filters; bare text searches titles and
		// authors, even when it contains a colon.
		if strings.HasPrefix(part, "@") {
			body := strings.TrimSpace(part[1:])
			if colon := strings.Index(body, ":"); colon >= 0 {
				name := strings.ToLower(strings.TrimSpace(body[:colon]))
				clauses = append(clauses, libraryFilterClause{key: libraryFilterKey(name), value: strings.TrimSpace(body[colon+1:])})
			} else {
				clauses = append(clauses, libraryFilterClause{key: libraryFilterKey(body), value: ""})
			}
			continue
		}
		clauses = append(clauses, libraryFilterClause{key: "search", value: part})
	}
	return clauses
}

func libraryStatusName(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	value = strings.NewReplacer("-", " ", "_", " ").Replace(value)
	return strings.Join(strings.Fields(value), " ")
}

func libraryPlaceholders(n int) string {
	parts := make([]string, n)
	for i := range parts {
		parts[i] = "?"
	}
	return strings.Join(parts, ",")
}

// libraryBookConditions builds the WHERE conditions shared by the book list,
// count, and per-list count queries. shelfID and listID are optional scalar
// filters (from the URL); clauses are the parsed query filters.
func libraryBookConditions(user uint, shelfID, listID *int64, clauses []libraryFilterClause, subjects []libraryGroup, shelves []libraryShelf) (conds []string, args []any, impossible bool) {
	conds = []string{"b.user_id=?"}
	args = []any{user}
	if shelfID != nil {
		conds = append(conds, "b.shelf_id=?")
		args = append(args, *shelfID)
	}
	if listID != nil {
		conds = append(conds, "EXISTS (SELECT 1 FROM book_list_memberships lm WHERE lm.user_id=b.user_id AND lm.book_id=b.id AND lm.list_id=?)")
		args = append(args, *listID)
	}
	for _, clause := range clauses {
		if clause.key == "sort" {
			continue
		}
		wanted := strings.ToLower(strings.TrimSpace(clause.value))
		if wanted == "" {
			continue
		}
		switch clause.key {
		case "search":
			conds = append(conds, "(INSTR(LOWER(b.title), ?) > 0 OR INSTR(LOWER(b.author), ?) > 0)")
			args = append(args, wanted, wanted)
		case "title":
			conds = append(conds, "INSTR(LOWER(b.title), ?) > 0")
			args = append(args, wanted)
		case "author":
			conds = append(conds, "INSTR(LOWER(b.author), ?) > 0")
			args = append(args, wanted)
		case "shelf":
			ids := make([]int64, 0)
			exact := false
			for _, shelf := range shelves {
				name := strings.ToLower(strings.TrimSpace(shelf.Name))
				if strings.Contains(name, wanted) {
					ids = append(ids, shelf.ID)
				}
				if name == wanted {
					exact = true
				}
			}
			if !exact {
				switch wanted {
				case "none", "no shelf", "unassigned", "unshelved":
					conds = append(conds, "b.shelf_id IS NULL")
					continue
				}
			}
			if len(ids) == 0 {
				return nil, nil, true
			}
			conds = append(conds, "b.shelf_id IN ("+libraryPlaceholders(len(ids))+")")
			for _, id := range ids {
				args = append(args, id)
			}
		case "subject":
			ids := librarySubjectDescendantIDs(subjects, wanted)
			if len(ids) == 0 {
				return nil, nil, true
			}
			conds = append(conds, "EXISTS (SELECT 1 FROM book_subject_memberships sm WHERE sm.user_id=b.user_id AND sm.book_id=b.id AND sm.subject_id IN ("+libraryPlaceholders(len(ids))+"))")
			for _, id := range ids {
				args = append(args, id)
			}
		case "status":
			switch libraryStatusName(wanted) {
			case "complete", "completed", "finished", "read":
				conds = append(conds, "ars.completed_at IS NOT NULL")
			case "in progress", "started":
				conds = append(conds, "ars.completed_at IS NULL AND b.reading_started=1")
			case "not started", "unstarted":
				conds = append(conds, "ars.completed_at IS NULL AND b.reading_started=0")
			case "incomplete", "not complete", "unread":
				conds = append(conds, "ars.completed_at IS NULL")
			case "review", "needs review", "review required", "to review":
				conds = append(conds, "b.review_required=1")
			default:
				return nil, nil, true
			}
		case "created", "started", "finished":
			if !libraryDatePattern.MatchString(wanted) {
				return nil, nil, true
			}
			column := map[string]string{"created": "b.created_at", "started": "b.started_at", "finished": "ars.completed_at"}[clause.key]
			conds = append(conds, "DATE_FORMAT("+column+", '%Y-%m-%d') LIKE ?")
			args = append(args, wanted+"%")
		default:
			return nil, nil, true
		}
	}
	return conds, args, false
}

// librarySubjectDescendantIDs returns every subject whose name contains wanted
// plus all of its descendants, matching the client-side subject filter.
func librarySubjectDescendantIDs(subjects []libraryGroup, wanted string) []int64 {
	children := map[int64][]int64{}
	for _, subject := range subjects {
		if subject.ParentID != nil {
			children[*subject.ParentID] = append(children[*subject.ParentID], subject.ID)
		}
	}
	queue := make([]int64, 0)
	for _, subject := range subjects {
		if strings.Contains(strings.ToLower(subject.Name), wanted) {
			queue = append(queue, subject.ID)
		}
	}
	seen := map[int64]bool{}
	ids := make([]int64, 0)
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		if seen[id] {
			continue
		}
		seen[id] = true
		ids = append(ids, id)
		queue = append(queue, children[id]...)
	}
	return ids
}

func librarySortClauses(clauses []libraryFilterClause) []librarySortClause {
	out := make([]librarySortClause, 0)
	for _, clause := range clauses {
		if clause.key != "sort" {
			continue
		}
		value := strings.ToLower(strings.TrimSpace(clause.value))
		if value == "" {
			continue
		}
		match := librarySortPattern.FindStringSubmatch(value)
		if match == nil {
			continue
		}
		field := ""
		switch strings.Join(strings.Fields(match[1]), " ") {
		case "date", "created", "date created":
			field = "createdAt"
		case "started", "date started":
			field = "startedAt"
		case "finished", "date finished":
			field = "finishedAt"
		case "last read", "lastread":
			field = "lastReadAt"
		case "name", "title":
			field = "name"
		case "author":
			field = "author"
		}
		if field == "" {
			continue
		}
		out = append(out, librarySortClause{field: field, direction: match[2]})
	}
	return out
}

func libraryOrderBy(clauses []librarySortClause, sort string) string {
	if len(clauses) > 0 {
		parts := make([]string, 0, len(clauses)+1)
		for _, clause := range clauses {
			column := ""
			nullable := false
			switch clause.field {
			case "createdAt":
				column = "b.created_at"
			case "startedAt":
				column = "b.started_at"
				nullable = true
			case "finishedAt":
				column = "ars.completed_at"
				nullable = true
			case "lastReadAt":
				column = "b.created_at"
			case "name":
				column = "b.title"
			case "author":
				column = "b.author"
			}
			direction := "ASC"
			if clause.direction == "desc" {
				direction = "DESC"
			}
			if nullable {
				parts = append(parts, fmt.Sprintf("(%s IS NULL) ASC, %s %s", column, column, direction))
			} else {
				parts = append(parts, fmt.Sprintf("%s %s", column, direction))
			}
		}
		parts = append(parts, "b.id DESC")
		return strings.Join(parts, ", ")
	}
	switch sort {
	case "title":
		return "b.title ASC, b.id DESC"
	case "author":
		return "b.author ASC, b.id DESC"
	default:
		return "b.created_at DESC, b.id DESC"
	}
}

// libraryBookLinkedFormats returns the course, virtual, and audible items linked
// to each book in bookIDs, keyed by book id. The book itself is intentionally
// omitted so card links show only the other formats.
func libraryBookLinkedFormats(r *http.Request, bookIDs []int64) (map[int64][]contentLinkOption, error) {
	out := make(map[int64][]contentLinkOption, len(bookIDs))
	if len(bookIDs) == 0 {
		return out, nil
	}
	args := make([]any, 0, len(bookIDs)+1)
	args = append(args, libraryUser(r))
	for _, id := range bookIDs {
		args = append(args, id)
	}
	rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), `SELECT l.book_id, c.id, c.title, v.id, v.title, a.id, a.title
		FROM content_links l
		LEFT JOIN courses c ON c.id=l.course_id AND c.user_id=l.user_id AND c.review_required=0 AND c.source NOT IN ('doc','web')
		LEFT JOIN courses v ON v.id=l.virtual_id AND v.user_id=l.user_id AND v.review_required=0 AND v.source IN ('doc','web')
		LEFT JOIN audibles a ON a.id=l.audible_id AND a.user_id=l.user_id
		WHERE l.user_id=? AND l.book_id IN (`+libraryPlaceholders(len(bookIDs))+`)`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var bookID int64
		var ids [3]sql.NullInt64
		var titles [3]sql.NullString
		if err := rows.Scan(&bookID, &ids[0], &titles[0], &ids[1], &titles[1], &ids[2], &titles[2]); err != nil {
			return nil, err
		}
		options := []contentLinkOption{}
		for i, kind := range []string{"course", "virtual", "audible"} {
			if ids[i].Valid && titles[i].Valid {
				options = append(options, contentLinkOption{ID: ids[i].Int64, Kind: kind, Title: titles[i].String})
			}
		}
		if len(options) > 0 {
			out[bookID] = options
		}
	}
	return out, rows.Err()
}

// libraryBookRatings returns each book's personal rating, keyed by book id.
func libraryBookRatings(r *http.Request, bookIDs []int64) (map[int64]float64, error) {
	out := make(map[int64]float64, len(bookIDs))
	if len(bookIDs) == 0 {
		return out, nil
	}
	args := make([]any, 0, len(bookIDs)+1)
	args = append(args, libraryUser(r))
	for _, id := range bookIDs {
		args = append(args, id)
	}
	rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), "SELECT book_id, rating FROM content_reviews WHERE user_id=? AND book_id IN ("+libraryPlaceholders(len(bookIDs))+")", args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var bookID int64
		var rating float64
		if err := rows.Scan(&bookID, &rating); err != nil {
			return nil, err
		}
		out[bookID] = rating
	}
	return out, rows.Err()
}

// LibraryBooksHandler returns a paginated, filtered, and sorted list of book
// summaries. Heavy fields (chapter summaries, description, isbn, publication
// date, original image id) are excluded so each page stays small.
func LibraryBooksHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	user := libraryUser(r)
	query := r.URL.Query()

	limit := 20
	if raw := query.Get("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			if n < 1 {
				n = 1
			} else if n > 100 {
				n = 100
			}
			limit = n
		}
	}
	offset := 0
	if raw := query.Get("offset"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 {
			offset = n
		}
	}
	var listID, shelfID *int64
	if raw := query.Get("list"); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 64); err == nil && n > 0 {
			listID = &n
		}
	}
	if raw := query.Get("shelf"); raw != "" {
		if n, err := strconv.ParseInt(raw, 10, 64); err == nil && n > 0 {
			shelfID = &n
		}
	}

	subjects, err := libraryGroups(r, "categories")
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load categories")
		return
	}
	shelves, err := libraryShelves(r)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load shelves")
		return
	}

	clauses := parseLibraryFilterClauses(query.Get("query"))
	libraryTotal := 0
	_ = RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM books WHERE user_id=?", user).Scan(&libraryTotal)
	baseConds, baseArgs, impossible := libraryBookConditions(user, shelfID, nil, clauses, subjects, shelves)
	if impossible {
		sendJobResponse(w, 200, map[string]any{"books": []libraryBookSummary{}, "total": 0, "filteredTotal": 0, "libraryTotal": libraryTotal, "listCounts": map[string]int{}, "limit": limit, "offset": offset, "hasMore": false}, "")
		return
	}
	listConds := append([]string{}, baseConds...)
	listArgs := append([]any{}, baseArgs...)
	if listID != nil {
		listConds = append(listConds, "EXISTS (SELECT 1 FROM book_list_memberships lm WHERE lm.user_id=b.user_id AND lm.book_id=b.id AND lm.list_id=?)")
		listArgs = append(listArgs, *listID)
	}

	total := 0
	if err := RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM books b LEFT JOIN asset_read_status ars ON ars.user_id=b.user_id AND ars.book_id=b.id WHERE "+strings.Join(listConds, " AND "), listArgs...).Scan(&total); err != nil {
		sendJobResponse(w, 500, nil, "Could not count books")
		return
	}
	filteredTotal := 0
	if err := RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT COUNT(*) FROM books b LEFT JOIN asset_read_status ars ON ars.user_id=b.user_id AND ars.book_id=b.id WHERE "+strings.Join(baseConds, " AND "), baseArgs...).Scan(&filteredTotal); err != nil {
		sendJobResponse(w, 500, nil, "Could not count books")
		return
	}
	listCounts := map[string]int{}
	listRows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), "SELECT lm.list_id, COUNT(*) FROM book_list_memberships lm JOIN books b ON b.id=lm.book_id AND b.user_id=lm.user_id LEFT JOIN asset_read_status ars ON ars.user_id=b.user_id AND ars.book_id=b.id WHERE "+strings.Join(baseConds, " AND ")+" GROUP BY lm.list_id", baseArgs...)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not count list books")
		return
	}
	for listRows.Next() {
		var id int64
		var count int
		if err := listRows.Scan(&id, &count); err != nil {
			listRows.Close()
			sendJobResponse(w, 500, nil, "Could not read list counts")
			return
		}
		listCounts[strconv.FormatInt(id, 10)] = count
	}
	if err := listRows.Err(); err != nil {
		listRows.Close()
		sendJobResponse(w, 500, nil, "Could not read list counts")
		return
	}
	listRows.Close()
	orderBy := libraryOrderBy(librarySortClauses(clauses), query.Get("sort"))
	selectSQL := "SELECT b.id, b.title, b.author, b.location, b.shelf_id, b.shelf_section_id, bs.name, bss.name, COALESCE(b.cover_image_id,''), b.review_required, COALESCE(b.review_warning,''), b.reading_started, b.current_page, b.total_pages, ars.completed_at FROM books b LEFT JOIN asset_read_status ars ON ars.user_id=b.user_id AND ars.book_id=b.id LEFT JOIN book_shelves bs ON bs.id=b.shelf_id AND bs.user_id=b.user_id LEFT JOIN book_shelf_sections bss ON bss.id=b.shelf_section_id AND bss.shelf_id=b.shelf_id AND bss.user_id=b.user_id WHERE " + strings.Join(listConds, " AND ") + " ORDER BY " + orderBy + " LIMIT ? OFFSET ?"
	selectArgs := append(append([]any{}, listArgs...), limit, offset)
	rows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), selectSQL, selectArgs...)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load books")
		return
	}
	books := make([]libraryBookSummary, 0)
	indices := map[int64]int{}
	for rows.Next() {
		var summary libraryBookSummary
		var finished sql.NullTime
		var shelfIDNull, sectionIDNull, totalPagesNull sql.NullInt64
		var shelfNameNull, sectionNameNull sql.NullString
		if err := rows.Scan(&summary.ID, &summary.Title, &summary.Author, &summary.Location, &shelfIDNull, &sectionIDNull, &shelfNameNull, &sectionNameNull, &summary.CoverImageID, &summary.ReviewRequired, &summary.ReviewWarning, &summary.ReadingStarted, &summary.CurrentPage, &totalPagesNull, &finished); err != nil {
			rows.Close()
			sendJobResponse(w, 500, nil, "Could not read books")
			return
		}
		if shelfIDNull.Valid {
			value := shelfIDNull.Int64
			summary.ShelfID = &value
		}
		if sectionIDNull.Valid {
			value := sectionIDNull.Int64
			summary.ShelfSectionID = &value
		}
		if shelfNameNull.Valid {
			value := shelfNameNull.String
			summary.ShelfName = &value
		}
		if sectionNameNull.Valid {
			value := sectionNameNull.String
			summary.ShelfSectionName = &value
		}
		if totalPagesNull.Valid {
			value := int(totalPagesNull.Int64)
			summary.TotalPages = &value
		}
		if finished.Valid {
			value := finished.Time
			summary.FinishedAt = &value
		}
		summary.IsRead = finished.Valid
		summary.CategoryIDs = []int64{}
		summary.ListIDs = []int64{}
		indices[summary.ID] = len(books)
		books = append(books, summary)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		sendJobResponse(w, 500, nil, "Could not read books")
		return
	}
	rows.Close()
	if len(books) > 0 {
		ids := make([]any, 0, len(books))
		for _, book := range books {
			ids = append(ids, book.ID)
		}
		placeholders := libraryPlaceholders(len(books))
		for _, kind := range []string{"subject", "list"} {
			memberRows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), "SELECT book_id, "+kind+"_id FROM book_"+kind+"_memberships WHERE user_id=? AND book_id IN ("+placeholders+")", append([]any{user}, ids...)...)
			if err != nil {
				sendJobResponse(w, 500, nil, "Could not load book memberships")
				return
			}
			for memberRows.Next() {
				var bookID, groupID int64
				if err := memberRows.Scan(&bookID, &groupID); err != nil {
					memberRows.Close()
					sendJobResponse(w, 500, nil, "Could not read memberships")
					return
				}
				if index, ok := indices[bookID]; ok {
					if kind == "subject" {
						books[index].CategoryIDs = append(books[index].CategoryIDs, groupID)
					} else {
						books[index].ListIDs = append(books[index].ListIDs, groupID)
					}
				}
			}
			if err := memberRows.Err(); err != nil {
				memberRows.Close()
				sendJobResponse(w, 500, nil, "Could not read memberships")
				return
			}
			memberRows.Close()
		}
	}

	bookIDs := make([]int64, 0, len(books))
	for _, book := range books {
		bookIDs = append(bookIDs, book.ID)
	}
	links, err := libraryBookLinkedFormats(r, bookIDs)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load linked content")
		return
	}
	ratings, err := libraryBookRatings(r, bookIDs)
	if err != nil {
		sendJobResponse(w, 500, nil, "Could not load ratings")
		return
	}
	for i := range books {
		books[i].Links = links[books[i].ID]
		if books[i].Links == nil {
			books[i].Links = []contentLinkOption{}
		}
		if value, ok := ratings[books[i].ID]; ok {
			books[i].Rating = &value
		}
	}

	hasMore := offset+len(books) < total
	sendJobResponse(w, 200, map[string]any{"books": books, "total": total, "filteredTotal": filteredTotal, "libraryTotal": libraryTotal, "listCounts": listCounts, "limit": limit, "offset": offset, "hasMore": hasMore}, "")
}

// LibraryBookGetHandler returns the full record for a single book, including
// chapter summaries and other fields the paginated list omits.
func LibraryBookGetHandler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if id <= 0 {
		sendJobResponse(w, 404, nil, "Book not found")
		return
	}
	book, err := loadLibraryBook(r, id)
	if err != nil {
		if err == sql.ErrNoRows {
			sendJobResponse(w, 404, nil, "Book not found")
			return
		}
		sendJobResponse(w, 500, nil, "Could not load book")
		return
	}
	sendJobResponse(w, 200, map[string]any{"book": book}, "")
}

func loadLibraryBook(r *http.Request, id int64) (*libraryBook, error) {
	user := libraryUser(r)
	var book libraryBook
	var chapters sql.NullString
	var finished sql.NullTime
	row := RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT b.id, b.title, b.author, b.description, b.isbn, b.publication_date, b.location, b.shelf_id, b.shelf_section_id, COALESCE(b.cover_image_id,''), COALESCE(b.original_image_id,''), COALESCE(i.kind,''), b.chapter_summaries, b.review_required, COALESCE(b.review_warning,''), b.reading_started, b.current_page, b.total_pages, b.created_at, b.started_at, ars.completed_at FROM books b LEFT JOIN library_images i ON i.id=b.cover_image_id AND i.user_id=b.user_id LEFT JOIN asset_read_status ars ON ars.user_id=b.user_id AND ars.book_id=b.id WHERE b.user_id=? AND b.id=?", user, id)
	if err := row.Scan(&book.ID, &book.Title, &book.Author, &book.Description, &book.ISBN, &book.PublicationDate, &book.Location, &book.ShelfID, &book.ShelfSectionID, &book.CoverImageID, &book.OriginalImageID, &book.CoverKind, &chapters, &book.ReviewRequired, &book.ReviewWarning, &book.ReadingStarted, &book.CurrentPage, &book.TotalPages, &book.CreatedAt, &book.StartedAt, &finished); err != nil {
		return nil, err
	}
	if finished.Valid {
		value := finished.Time
		book.FinishedAt = &value
	}
	book.IsRead = finished.Valid
	items := []lib.BookChapter{}
	if chapters.Valid && chapters.String != "" {
		if err := json.Unmarshal([]byte(chapters.String), &items); err != nil {
			return nil, err
		}
	}
	book.Chapters = &items
	book.CategoryIDs = []int64{}
	book.ListIDs = []int64{}
	for _, kind := range []string{"subject", "list"} {
		memberRows, err := RouterConfig.DB.Conn.QueryContext(r.Context(), "SELECT "+kind+"_id FROM book_"+kind+"_memberships WHERE user_id=? AND book_id=?", user, id)
		if err != nil {
			return nil, err
		}
		for memberRows.Next() {
			var groupID int64
			if err := memberRows.Scan(&groupID); err != nil {
				memberRows.Close()
				return nil, err
			}
			if kind == "subject" {
				book.CategoryIDs = append(book.CategoryIDs, groupID)
			} else {
				book.ListIDs = append(book.ListIDs, groupID)
			}
		}
		if err := memberRows.Err(); err != nil {
			memberRows.Close()
			return nil, err
		}
		memberRows.Close()
	}

	var rating sql.NullFloat64
	if err := RouterConfig.DB.Conn.QueryRowContext(r.Context(), "SELECT rating FROM content_reviews WHERE user_id=? AND book_id=?", user, id).Scan(&rating); err != nil && err != sql.ErrNoRows {
		return nil, err
	}
	if rating.Valid {
		value := rating.Float64
		book.Rating = &value
	}

	return &book, nil
}
