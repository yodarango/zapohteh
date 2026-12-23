package api

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"zapohteh/internal/garden"
	"zapohteh/internal/models"
)

var gardenChapterReference = regexp.MustCompile(`^(.+?)\s+([1-9][0-9]{0,2})$`)

func gardenAuthenticate(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		header := r.Header.Get("Authorization")
		if !strings.HasPrefix(header, "Bearer ") || strings.TrimSpace(strings.TrimPrefix(header, "Bearer ")) == "" {
			gardenError(w, http.StatusUnauthorized, "Authentication required")
			return
		}
		user, err := models.VerifyToken(strings.TrimSpace(strings.TrimPrefix(header, "Bearer ")))
		if err != nil {
			gardenError(w, http.StatusUnauthorized, "Authentication required")
			return
		}
		if user.IsVicarious {
			gardenError(w, http.StatusForbidden, "References are not available while visiting another library")
			return
		}
		models.Authenticate(next)(w, r)
	}
}

func gardenBook(raw string) *gardenBibleBook {
	normalize := func(value string) string {
		return strings.Join(strings.Fields(strings.ToLower(strings.ReplaceAll(value, ".", ""))), " ")
	}
	name := normalize(raw)
	var found *gardenBibleBook
	for i := range gardenBibleBooks {
		book := &gardenBibleBooks[i]
		for _, value := range append([]string{book.ID, book.Name}, book.Aliases...) {
			if normalize(value) == name {
				if found != nil && found.ID != book.ID {
					return nil
				}
				found = book
			}
		}
	}
	return found
}

func gardenChapterCandidate(query string) (map[string]any, string) {
	match := gardenChapterReference.FindStringSubmatch(query)
	if match == nil {
		return nil, ""
	}
	book := gardenBook(match[1])
	chapter, err := strconv.Atoi(match[2])
	if book == nil || err != nil || chapter < 1 || chapter > book.Chapters {
		return nil, ""
	}
	key, err := garden.PassageKey(book.ID, chapter, 0, 0)
	if err != nil {
		return nil, ""
	}
	return map[string]any{"type": "passage_candidate", "label": fmt.Sprintf("%s %d", book.Name, chapter), "book": book.ID, "chapter": chapter, "verse": 0, "end_verse": 0}, key
}

var gardenRate = struct {
	sync.Mutex
	users map[uint][]time.Time
}{users: make(map[uint][]time.Time)}

// Limit per-owner requests without retaining queries or reference data.
func gardenAllowed(user uint) bool {
	now := time.Now()
	gardenRate.Lock()
	defer gardenRate.Unlock()
	for id, times := range gardenRate.users {
		if len(times) == 0 || now.Sub(times[len(times)-1]) >= time.Minute {
			delete(gardenRate.users, id)
		}
	}
	times := gardenRate.users[user]
	start := 0
	for start < len(times) && now.Sub(times[start]) >= time.Minute {
		start++
	}
	times = times[start:]
	if len(times) >= 180 {
		gardenRate.users[user] = times
		return false
	}
	gardenRate.users[user] = append(times, now)
	return true
}

func gardenRequest(w http.ResponseWriter, r *http.Request, dst any) bool {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	if r.Method != http.MethodPost {
		gardenError(w, http.StatusMethodNotAllowed, "Method not allowed")
		return false
	}
	if !gardenAllowed(libraryUser(r)) {
		gardenError(w, http.StatusTooManyRequests, "Please wait before trying again")
		return false
	}
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16384))
	decoder.DisallowUnknownFields()
	if decoder.Decode(dst) != nil || decoder.Decode(new(any)) != io.EOF {
		gardenError(w, http.StatusBadRequest, "Invalid request")
		return false
	}
	return true
}

func gardenError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(models.HttpResponse{Success: false, Error: message})
}

func gardenSuccess(w http.ResponseWriter, data any) {
	_ = json.NewEncoder(w).Encode(models.HttpResponse{Success: true, Data: data})
}

func gardenID(raw string) (int64, bool) {
	id, err := strconv.ParseInt(raw, 10, 64)
	return id, err == nil && id > 0 && strconv.FormatInt(id, 10) == raw
}

func gardenCursor(user uint, query, kind, id string) string {
	sum := sha256.Sum256([]byte(fmt.Sprintf("%d\x00%s\x00%s\x00%s", user, query, kind, id)))
	return base64.RawURLEncoding.EncodeToString([]byte(id + ":" + fmt.Sprintf("%x", sum[:12])))
}

// Return only fixed, authorized navigation data. Unsupported exact destinations
// remain unavailable rather than deriving a URL from stored text.
func gardenDestination(ctx context.Context, owner uint, item GardenPickerItem) (map[string]string, error) {
	if item.App != "zapohteh" {
		return nil, nil
	}
	var query, native string
	switch item.Type {
	case "book":
		query = `SELECT CAST(id AS CHAR),title FROM books WHERE user_id=? AND id=? AND review_required=0`
		native = "book"
	case "book_note":
		query = `SELECT CAST(b.id AS CHAR),b.title FROM book_notes n JOIN books b ON b.id=n.book_id AND b.user_id=n.user_id WHERE n.user_id=? AND n.id=? AND b.review_required=0`
		native = "book_note"
	case "book_excerpt":
		query = `SELECT CAST(b.id AS CHAR),b.title FROM book_excerpts n JOIN books b ON b.id=n.book_id AND b.user_id=n.user_id WHERE n.user_id=? AND n.id=? AND b.review_required=0`
		native = "book_excerpt"
	case "lesson":
		query = `SELECT c.title,c.source FROM courses c WHERE c.user_id=? AND c.id=? AND c.review_required=0`
	case "lesson_note":
		query = `SELECT c.title,c.source FROM notes n JOIN courses c ON c.id=n.course_id WHERE n.user_id=? AND n.id=? AND c.review_required=0 AND (c.user_id=n.user_id OR EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id=c.id AND cc.user_id=n.user_id AND cc.status='accepted'))`
	case "lesson_highlight":
		query = `SELECT c.title,c.source FROM course_highlights n JOIN courses c ON c.id=n.course_id WHERE n.user_id=? AND n.id=? AND c.review_required=0 AND (c.user_id=n.user_id OR EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id=c.id AND cc.user_id=n.user_id AND cc.status='accepted'))`
	default:
		return nil, nil
	}
	if item.Type == "lesson" || item.Type == "lesson_note" || item.Type == "lesson_highlight" {
		var title, source string
		err := RouterConfig.DB.Conn.QueryRowContext(ctx, query, owner, item.Key).Scan(&title, &source)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		if err != nil {
			return nil, err
		}
		if source != "ai" && source != "doc" && source != "web" {
			return nil, nil
		}
		return map[string]string{"type": item.Type, "id": item.Key, "title": title, "source": source}, nil
	}
	var parent, title string
	err := RouterConfig.DB.Conn.QueryRowContext(ctx, query, owner, item.Key).Scan(&parent, &title)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return map[string]string{"type": native, "id": item.Key, "book_id": parent, "title": title}, nil
}

func GardenSearch(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Query  string  `json:"query"`
		Kind   string  `json:"kind"`
		Cursor *string `json:"cursor"`
		Limit  int     `json:"limit"`
	}
	if !gardenRequest(w, r, &body) {
		return
	}
	user := libraryUser(r)
	body.Query = strings.TrimSpace(body.Query)
	if body.Kind == "" {
		body.Kind = "all"
	}
	if body.Limit == 0 {
		body.Limit = 20
	}
	if !garden.ValidSearchKind(body.Kind) {
		gardenError(w, 400, "Invalid search")
		return
	}
	if !utf8.ValidString(body.Query) || utf8.RuneCountInString(body.Query) > 200 || len(body.Query) > 800 || body.Limit < 1 || body.Limit > 50 || body.Cursor != nil && len(*body.Cursor) > 128 {
		gardenError(w, 400, "Invalid search")
		return
	}
	var before int64
	if body.Cursor != nil && *body.Cursor != "" {
		decoded, err := base64.RawURLEncoding.DecodeString(*body.Cursor)
		if err != nil {
			gardenError(w, 400, "Invalid cursor")
			return
		}
		parts := strings.Split(string(decoded), ":")
		if len(parts) != 2 || gardenCursor(user, body.Query, body.Kind, parts[0]) != *body.Cursor {
			gardenError(w, 400, "Invalid cursor")
			return
		}
		var valid bool
		before, valid = gardenID(parts[0])
		if parts[0] == "0" && body.Kind == "verse" {
			before, valid = 0, true
		}
		if !valid {
			gardenError(w, 400, "Invalid cursor")
			return
		}
	}
	userDB := gardenPickerConn{DB: RouterConfig.DB.Conn, UserID: user}
	items, err := userDB.SearchGarden(r.Context(), body.Query, body.Kind, before, body.Limit+1)
	if err != nil {
		gardenError(w, 500, "Could not search references")
		return
	}
	var next *string
	if len(items) > body.Limit {
		items = items[:body.Limit]
		cursor := gardenCursor(user, body.Query, body.Kind, strconv.FormatInt(before+int64(len(items)), 10))
		next = &cursor
	}
	output := make([]any, 0, len(items)+1)
	for _, item := range items {
		output = append(output, item)
	}
	gardenSuccess(w, map[string]any{"items": output, "next_cursor": next})
}

// Garden validates canonical coordinates before an identity is registered.
func GardenEnsurePassage(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Book     string `json:"book"`
		Chapter  int    `json:"chapter"`
		Verse    int    `json:"verse"`
		EndVerse int    `json:"end_verse"`
	}
	if !gardenRequest(w, r, &body) {
		return
	}
	owner := libraryUser(r)
	book := gardenBook(body.Book)
	if len(body.Book) > 100 || book == nil || body.EndVerse != 0 || (body.Chapter == 0 && body.Verse != 0) {
		gardenError(w, 400, "Passage is unavailable or not supported")
		return
	}
	kind, key := "bible_book", book.ID
	if body.Chapter != 0 {
		kind = "passage"
		var err error
		key, err = garden.PassageKey(book.ID, body.Chapter, body.Verse, 0)
		if err != nil {
			gardenError(w, 400, "Passage is unavailable or not supported")
			return
		}
	}
	tx, err := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
	if err != nil {
		gardenError(w, 500, "Could not save reference")
		return
	}
	defer tx.Rollback()
	id, err := garden.EnsureSource(r.Context(), tx, garden.Identity{UserID: int64(owner), App: "bennana", SourceType: kind, SourceKey: key})
	if errors.Is(err, garden.ErrRetired) || errors.Is(err, garden.ErrUnavailable) {
		gardenError(w, 404, "Reference unavailable")
		return
	}
	if err != nil {
		gardenError(w, 500, "Could not save reference")
		return
	}
	if err = tx.Commit(); err != nil {
		gardenError(w, 500, "Could not save reference")
		return
	}
	label := book.Name
	if body.Chapter > 0 {
		label += fmt.Sprintf(" %d", body.Chapter)
	}
	if body.Verse > 0 {
		label += fmt.Sprintf(":%d", body.Verse)
	}
	gardenSuccess(w, map[string]string{"id": strconv.FormatInt(id, 10), "part": garden.KeyWhole, "label": label})
}

func GardenResolve(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Targets []struct {
			ID   string `json:"id"`
			Part string `json:"part"`
		} `json:"targets"`
	}
	if !gardenRequest(w, r, &body) {
		return
	}
	if len(body.Targets) > 100 {
		gardenError(w, 400, "Too many references")
		return
	}
	user := libraryUser(r)
	ids := make([]int64, 0, len(body.Targets))
	seen := make(map[int64]bool)
	for _, target := range body.Targets {
		id, valid := gardenID(target.ID)
		_, validPart := gardenID(target.Part)
		valid = valid && validPart
		if !valid {
			gardenError(w, 400, "Invalid reference")
			return
		}
		if !seen[id] {
			ids = append(ids, id)
			seen[id] = true
		}
	}
	userDB := gardenPickerConn{DB: RouterConfig.DB.Conn, UserID: user}
	items, err := userDB.ResolveGarden(r.Context(), ids)
	if err != nil {
		gardenError(w, 500, "Could not resolve references")
		return
	}
	labels, err := garden.KeyLabels(r.Context(), RouterConfig.DB.Conn)
	if err != nil {
		gardenError(w, 500, "Could not resolve references")
		return
	}
	result := make([]map[string]any, 0, len(body.Targets))
	for _, target := range body.Targets {
		id, _ := gardenID(target.ID)
		item, exists := items[id]
		available := false
		for _, part := range item.Parts {
			if part == target.Part {
				available = true
				break
			}
		}
		entry := map[string]any{"id": target.ID, "part": target.Part, "available": exists && available}
		if exists && available {
			entry["part_label"] = labels[target.Part]
			entry["label"] = item.Label
			entry["app"] = item.App
			entry["type"] = item.Type
			entry["context"] = item.Context
			destination, err := gardenDestination(r.Context(), user, item)
			if err != nil {
				gardenError(w, http.StatusInternalServerError, "Could not resolve references")
				return
			}
			if destination != nil {
				entry["destination"] = destination
			}
		}
		result = append(result, entry)
	}
	gardenSuccess(w, result)
}

// GardenIdentityLookup maps existing owner-scoped native keys without creating
// identities. Physical-table access is independently rechecked by ResolveGarden.
func GardenIdentityLookup(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Items []struct {
			App  string `json:"app"`
			Type string `json:"type"`
			Key  string `json:"key"`
		} `json:"items"`
	}
	if !gardenRequest(w, r, &body) {
		return
	}
	owner := libraryUser(r)
	if len(body.Items) > 100 {
		gardenError(w, 400, "Too many identities")
		return
	}
	ids := make([]int64, len(body.Items))
	unique := make([]int64, 0, len(body.Items))
	seen := map[int64]bool{}
	lookedUp := map[string]int64{}
	for i, item := range body.Items {
		allowed := item.App == "zapohteh" && (item.Type == "book" || item.Type == "lesson" || item.Type == "audible" || item.Type == "lesson_note" || item.Type == "book_note" || item.Type == "lesson_highlight" || item.Type == "book_excerpt") || item.App == "bennana" && item.Type == "annotation"
		if _, valid := gardenID(item.Key); !allowed || !valid {
			gardenError(w, 400, "Invalid identity")
			return
		}
		lookupKey := item.App + "\x00" + item.Type + "\x00" + item.Key
		if found, ok := lookedUp[lookupKey]; ok {
			ids[i] = found
		} else {
			id, err := garden.LookupIdentity(r.Context(), RouterConfig.DB.Conn, garden.Identity{UserID: int64(owner), App: item.App, SourceType: item.Type, SourceKey: item.Key})
			ids[i] = id
			if err != nil && !errors.Is(err, garden.ErrUnavailable) {
				gardenError(w, 500, "Could not look up references")
				return
			}
			lookedUp[lookupKey] = ids[i]
		}
		if ids[i] > 0 && !seen[ids[i]] {
			seen[ids[i]] = true
			unique = append(unique, ids[i])
		}
	}
	items, err := (&gardenPickerConn{DB: RouterConfig.DB.Conn, UserID: owner}).ResolveGarden(r.Context(), unique)
	if err != nil {
		gardenError(w, 500, "Could not look up references")
		return
	}
	result := make([]map[string]any, 0, len(body.Items))
	for i, item := range body.Items {
		_, available := items[ids[i]]
		entry := map[string]any{"app": item.App, "type": item.Type, "key": item.Key, "available": available}
		if available {
			entry["id"] = strconv.FormatInt(ids[i], 10)
		}
		result = append(result, entry)
	}
	gardenSuccess(w, result)
}

// Backlinks use the existing filtered-offset semantics, so concurrent writes
// can change the results between pages; no snapshot is promised.
func GardenBacklinks(w http.ResponseWriter, r *http.Request) {
	var body struct {
		ID     string  `json:"id"`
		Cursor *string `json:"cursor"`
		Limit  int     `json:"limit"`
	}
	if !gardenRequest(w, r, &body) {
		return
	}
	owner := libraryUser(r)
	id, valid := gardenID(body.ID)
	if body.Limit == 0 {
		body.Limit = 20
	}
	if !valid || body.Limit < 1 || body.Limit > 50 || body.Cursor != nil && len(*body.Cursor) > 128 {
		gardenError(w, 400, "Invalid reference")
		return
	}
	offset := 0
	if body.Cursor != nil && *body.Cursor != "" {
		decoded, err := base64.RawURLEncoding.DecodeString(*body.Cursor)
		parts := strings.Split(string(decoded), ":")
		if err != nil || len(parts) != 2 || gardenCursor(owner, "backlinks", body.ID, parts[0]) != *body.Cursor {
			gardenError(w, 400, "Invalid cursor")
			return
		}
		offset, err = strconv.Atoi(parts[0])
		if err != nil || offset < 1 || offset > 1000000 || strconv.Itoa(offset) != parts[0] {
			gardenError(w, 400, "Invalid cursor")
			return
		}
	}
	tx, err := RouterConfig.DB.Conn.BeginTx(r.Context(), nil)
	if err != nil {
		gardenError(w, 500, "Could not load references")
		return
	}
	defer tx.Rollback()
	edges, err := garden.Backlinks(r.Context(), tx, int64(owner), id, offset, body.Limit+1)
	if errors.Is(err, garden.ErrUnavailable) {
		gardenError(w, 404, "Reference unavailable")
		return
	}
	if err != nil {
		gardenError(w, 500, "Could not load references")
		return
	}
	if err = tx.Commit(); err != nil {
		gardenError(w, 500, "Could not load references")
		return
	}
	var next *string
	if len(edges) > body.Limit {
		edges = edges[:body.Limit]
		cursor := gardenCursor(owner, "backlinks", body.ID, strconv.Itoa(offset+len(edges)))
		next = &cursor
	}
	ids := make([]int64, 0, len(edges))
	seen := map[int64]bool{}
	for _, edge := range edges {
		if !seen[edge.SourceID] {
			seen[edge.SourceID] = true
			ids = append(ids, edge.SourceID)
		}
	}
	items, err := (&gardenPickerConn{DB: RouterConfig.DB.Conn, UserID: owner}).ResolveGarden(r.Context(), ids)
	if err != nil {
		gardenError(w, 500, "Could not load references")
		return
	}
	result := make([]map[string]any, 0, len(edges))
	labels, err := garden.KeyLabels(r.Context(), RouterConfig.DB.Conn)
	if err != nil {
		gardenError(w, 500, "Could not load references")
		return
	}
	for _, edge := range edges {
		item, ok := items[edge.SourceID]
		if !ok {
			continue
		}
		entry := map[string]any{"id": item.ID, "app": item.App, "type": item.Type, "label": item.Label, "field": edge.Field, "target_part": edge.Part, "target_part_label": labels[edge.Part]}
		destination, err := gardenDestination(r.Context(), owner, item)
		if err != nil {
			gardenError(w, 500, "Could not load references")
			return
		}
		if destination != nil {
			entry["destination"] = destination
		}
		result = append(result, entry)
	}
	gardenSuccess(w, map[string]any{"items": result, "next_cursor": next})
}
