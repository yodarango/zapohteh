package garden

import (
	"context"
	"database/sql"
	"fmt"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Tag describes a search command. Tags describe discovery, not the stable keys
// used to identify a part of a saved reference.
type Tag struct {
	Name        string `json:"name"`
	Group       string `json:"group"`
	Description string `json:"description"`
	Syntax      string `json:"syntax"`
}

var tagCatalog = []Tag{
	{"@nvbv", "notes", "Bible verse annotations", "@nvbv reference or verse text"},
	{"@nbook", "notes", "Book notes", "@nbook title | note text"},
	{"@ncourse", "notes", "Course notes", "@ncourse title | note text"},
	{"@nvirtual", "notes", "Virtual notes", "@nvirtual title | note text"},
	{"@naudible", "notes", "Audible notes", "@naudible title | note text"},
	{"@n", "notes", "All supported notes", "@n title | note text"},
	{"@pineapple", "notes", "Pineapple notes", "@pineapple note text"},
	{"@hbook", "highlights", "Book highlights", "@hbook title | highlight text"},
	{"@hcourse", "highlights", "Course highlights", "@hcourse title | highlight text"},
	{"@hvirtual", "highlights", "Virtual highlights", "@hvirtual title | highlight text"},
	{"@h", "highlights", "All supported highlights", "@h title | highlight text"},
	{"@book", "library", "Books", "@book title or author"},
	{"@course", "library", "Courses", "@course title or author"},
	{"@virtuals", "library", "Virtuals", "@virtuals title or author"},
	{"@audibles", "library", "Audibles", "@audibles title or author"},
	{"@bverse", "bible", "Bible verses", "@bverse reference or verse text"},
	{"@bchapter", "bible", "Bible chapters", "@bchapter reference"},
	{"@bbook", "bible", "Bible books", "@bbook name"},
	{"@b", "bible", "Bible books, chapters and verses", "@b reference"},
	{"@pauth", "people", "Authors", "@pauth name"},
}

// Tags returns the current discovery catalog. The returned slice is independent
// of Garden's catalog so callers cannot change it for other requests.
func Tags() []Tag {
	return append([]Tag(nil), tagCatalog...)
}

// gardenPickerSources is a fixed allowlist. Each branch enforces the native
// ownership and access rules before a graph identity can be returned.
const gardenPickerSources = `
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR) source_key,'book' kind,b.title label,b.author context,'' first_part,'' second_part
 FROM garden_neurons g JOIN books b ON g.app='zapohteh' AND g.source_type='book' AND CAST(g.source_key AS CHAR)=CAST(b.id AS CHAR) AND b.user_id=g.user_id AND b.review_required=0 WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),IF(c.source='ai','course','virtual'),c.title,COALESCE(c.author,''),'', ''
 FROM garden_neurons g JOIN courses c ON g.app='zapohteh' AND g.source_type='lesson' AND CAST(g.source_key AS CHAR)=CAST(c.id AS CHAR) AND c.user_id=g.user_id AND c.review_required=0 AND c.source IN ('ai','doc','web') WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'audible',a.title,COALESCE(a.author,''),'',''
 FROM garden_neurons g JOIN audibles a ON g.app='zapohteh' AND g.source_type='audible' AND CAST(g.source_key AS CHAR)=CAST(a.id AS CHAR) AND a.user_id=g.user_id WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'pauth',a.name,'Author','',''
 FROM garden_neurons g JOIN authors a ON g.app='zapohteh' AND g.source_type='author' AND CAST(g.source_key AS CHAR)=CAST(a.id AS CHAR) AND a.user_id=g.user_id WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'nbook',b.title,'Book note',n.body,COALESCE(n.comment_text,'')
 FROM garden_neurons g JOIN book_notes n ON g.app='zapohteh' AND g.source_type='book_note' AND CAST(g.source_key AS CHAR)=CAST(n.id AS CHAR) AND n.user_id=g.user_id JOIN books b ON b.id=n.book_id AND b.user_id=n.user_id AND b.review_required=0 WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'hbook',b.title,'Book highlight',n.content,COALESCE(n.comment_text,'')
 FROM garden_neurons g JOIN book_excerpts n ON g.app='zapohteh' AND g.source_type='book_excerpt' AND CAST(g.source_key AS CHAR)=CAST(n.id AS CHAR) AND n.user_id=g.user_id JOIN books b ON b.id=n.book_id AND b.user_id=n.user_id AND b.review_required=0 WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),IF(c.source='ai','ncourse','nvirtual'),c.title,'Lesson note',n.body,COALESCE(n.comment_text,'')
 FROM garden_neurons g JOIN notes n ON g.app='zapohteh' AND g.source_type='lesson_note' AND CAST(g.source_key AS CHAR)=CAST(n.id AS CHAR) AND n.user_id=g.user_id JOIN courses c ON c.id=n.course_id AND c.source IN ('ai','doc','web') AND c.review_required=0 AND (c.user_id=n.user_id OR EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id=c.id AND cc.user_id=n.user_id AND cc.status='accepted')) WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),IF(c.source='ai','hcourse','hvirtual'),c.title,'Lesson highlight',n.text,COALESCE(n.note,'')
 FROM garden_neurons g JOIN course_highlights n ON g.app='zapohteh' AND g.source_type='lesson_highlight' AND CAST(g.source_key AS CHAR)=CAST(n.id AS CHAR) AND n.user_id=g.user_id JOIN courses c ON c.id=n.course_id AND c.source IN ('ai','doc','web') AND c.review_required=0 AND (c.user_id=n.user_id OR EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id=c.id AND cc.user_id=n.user_id AND cc.status='accepted')) WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),IF(n.verse>0,'nbvb','annotation'),CONCAT(n.book,' ',n.chapter,IF(n.verse>0,CONCAT(':',n.verse),'')),'Bible annotation',n.text,COALESCE(n.note,'')
 FROM garden_neurons g JOIN bennana_notes n ON g.app='bennana' AND g.source_type='annotation' AND CAST(g.source_key AS CHAR)=CAST(n.id AS CHAR) AND n.user_id=g.user_id WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'verse',CONCAT(SUBSTRING_INDEX(SUBSTRING_INDEX(CAST(g.source_key AS CHAR CHARACTER SET utf8mb4),'/',2),'/',-1),' ',SUBSTRING_INDEX(SUBSTRING_INDEX(CAST(g.source_key AS CHAR CHARACTER SET utf8mb4),'/',3),'/',-1),IF(SUBSTRING_INDEX(CAST(g.source_key AS CHAR CHARACTER SET utf8mb4),'/',-1)='chapter','',CONCAT(':',SUBSTRING_INDEX(CAST(g.source_key AS CHAR CHARACTER SET utf8mb4),'/',-1)))),'Bible passage','',''
 FROM garden_neurons g WHERE g.app='bennana' AND g.source_type='passage' AND g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'bbook',CAST(g.source_key AS CHAR),'Bible book','',''
 FROM garden_neurons g WHERE g.app='bennana' AND g.source_type='bible_book' AND g.deleted_at IS NULL`

// Queryer is implemented by both *sql.DB and *sql.Tx.
type Queryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
	QueryRowContext(context.Context, string, ...any) *sql.Row
}

type GardenPickerItem struct {
	ID            string  `json:"id"`
	App           string  `json:"app"`
	Type          string  `json:"type"`
	Label         string  `json:"label"`
	Context       string  `json:"context"`
	Content       string  `json:"content,omitempty"`
	Parts         []KeyID `json:"parts"`
	Key           string  `json:"-"`
	Kind          string  `json:"-"`
	Book          string  `json:"book,omitempty"`
	Chapter       int     `json:"chapter,omitempty"`
	Verse         int     `json:"verse,omitempty"`
	first         string
	second        string
	searchLabel   string
	searchContext string
	verseText     []string
	score         int
}

var bibleCoordinates = regexp.MustCompile(`(?i)^(.+?)[[:space:]]*([0-9]+)(?::([0-9]*))?$`)

func bibleQuery(query string) (string, int, int, bool) {
	query = strings.TrimSpace(query)
	m := bibleCoordinates.FindStringSubmatch(query)
	if m == nil || strings.TrimSpace(m[1]) == "" {
		return query, 0, 0, false
	}
	// A standalone ordinal is part of a book, not a chapter.
	if m[1] == "" || strings.TrimSpace(m[1]) == "1" || strings.TrimSpace(m[1]) == "2" || strings.TrimSpace(m[1]) == "3" {
		return query, 0, 0, false
	}
	chapter, err := strconv.Atoi(m[2])
	if err != nil || chapter < 1 {
		return query, 0, 0, false
	}
	verse := 0
	if m[3] != "" {
		verse, _ = strconv.Atoi(m[3])
	}
	return strings.TrimSpace(m[1]), chapter, verse, strings.Contains(query, ":")
}

func bibleBookRank(q string, book BibleBook) (int, bool) {
	q = normalizeSearch(q)
	if q == "" {
		return 0, true
	}
	// Do not mistake "Isa" for "1 Sa" or numbered books for unnumbered ones.
	qNumber := q[0] >= '1' && q[0] <= '3'
	bNumber := book.ID[0] >= '1' && book.ID[0] <= '3'
	if qNumber != bNumber || qNumber && q[0] != book.ID[0] {
		return 0, false
	}
	best := 1000
	for _, name := range append([]string{book.Name, book.ID}, book.Aliases...) {
		if score, ok := fuzzyRank(q, name); ok && score < best {
			best = score
		}
	}
	return best, best < 1000
}

func bibleCandidates(query, kind string) []GardenPickerItem {
	if kind != "b" && kind != "bbook" && kind != "bchapter" && kind != "bverse" && kind != "verse" {
		return nil
	}
	bookQuery, chapter, verse, colon := bibleQuery(query)
	if strings.Contains(query, ":") && chapter == 0 {
		return nil
	}
	items := []GardenPickerItem{}
	for _, book := range BibleBooks {
		rank, ok := bibleBookRank(bookQuery, book)
		if !ok {
			continue
		}
		if (kind == "b" || kind == "bbook") && chapter == 0 {
			items = append(items, GardenPickerItem{App: "bennana", Type: "bible_book_candidate", Kind: "bbook", Key: book.ID, Book: book.ID, Label: book.Name, Context: "Bible book", Parts: []string{KeyWhole}, score: rank})
		}
		for i, count := range book.Verses {
			ch := i + 1
			if chapter > 0 && chapter != ch {
				continue
			}
			if !colon && (kind == "b" || kind == "bchapter" || kind == "verse") {
				key, _ := PassageKey(book.ID, ch, 0, 0)
				items = append(items, GardenPickerItem{App: "bennana", Type: "passage_candidate", Kind: "verse", Key: key, Book: book.ID, Chapter: ch, Label: fmt.Sprintf("%s %d", book.Name, ch), Context: "Bible chapter", Parts: []string{KeyWhole}, score: rank})
			}
			if kind == "b" || kind == "bverse" {
				for v := 1; v <= count; v++ {
					if verse > 0 && verse != v {
						continue
					}
					key, _ := PassageKey(book.ID, ch, v, 0)
					items = append(items, GardenPickerItem{App: "bennana", Type: "passage_candidate", Kind: "verse", Key: key, Book: book.ID, Chapter: ch, Verse: v, Label: fmt.Sprintf("%s %d:%d", book.Name, ch, v), Context: "Bible verse", Parts: []string{KeyWhole}, score: rank})
				}
			}
		}
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].score < items[j].score })
	return items
}

// bibleVerseTextCandidates searches the same visible chapter rows as Bible
// annotation search, including verses without annotations or graph identities.
// Match in Go so normalization is identical for all database collations.
func bibleVerseTextCandidates(ctx context.Context, db Queryer, owner int64, query string) ([]GardenPickerItem, error) {
	q := normalizeSearch(query)
	if q == "" {
		return nil, nil
	}
	rows, err := db.QueryContext(ctx, `SELECT c.book_id,c.chapter,v.verse,v.body FROM bennana_chapters c
 JOIN bennana_verses v ON v.chapter_id=c.id
 WHERE c.user_id IN (777,?)
 AND (c.user_id=777 OR NOT EXISTS (SELECT 1 FROM bennana_chapters shared_c JOIN bennana_verses shared_v ON shared_v.chapter_id=shared_c.id WHERE shared_c.user_id=777 AND shared_c.book_id=c.book_id AND shared_c.chapter=c.chapter AND shared_c.translation_id=c.translation_id))`, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	books := make(map[string]string, len(BibleBooks))
	for _, book := range BibleBooks {
		books[book.ID] = book.Name
	}
	items := map[string]GardenPickerItem{}
	for rows.Next() {
		var book, body string
		var chapter, verse int
		if err := rows.Scan(&book, &chapter, &verse, &body); err != nil {
			return nil, err
		}
		if verse <= 0 || !strings.Contains(normalizeSearch(body), q) {
			continue
		}
		key, err := PassageKey(book, chapter, verse, 0)
		if err != nil {
			continue
		}
		content := strings.TrimSpace(RedactMentions(body))
		if existing, ok := items[key]; ok && existing.Content <= content {
			continue
		}
		items[key] = GardenPickerItem{App: "bennana", Type: "passage_candidate", Kind: "verse", Key: key, Book: book, Chapter: chapter, Verse: verse, Label: fmt.Sprintf("%s %d:%d", books[book], chapter, verse), Context: "Bible verse", Content: content, Parts: []string{KeyWhole}, score: 5}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	result := make([]GardenPickerItem, 0, len(items))
	for _, item := range items {
		result = append(result, item)
	}
	return result, nil
}

func boundedGardenLabel(s string) string {
	r := []rune(strings.TrimSpace(s))
	if len(r) > 160 {
		return string(r[:160]) + "…"
	}
	return string(r)
}

func scanGardenItem(rows *sql.Rows) (GardenPickerItem, error) {
	var item GardenPickerItem
	var id int64
	var first, second string
	err := rows.Scan(&id, &item.App, &item.Type, &item.Key, &item.Kind, &item.Label, &item.Context, &first, &second)
	if err != nil {
		return item, err
	}
	item.ID = strconv.FormatInt(id, 10)
	item.first, item.second = first, second
	item.searchLabel, item.searchContext = item.Label, item.Context
	item.Label = boundedGardenLabel(RedactMentions(item.Label))
	item.Context = boundedGardenLabel(RedactMentions(item.Context))
	item.Parts = []string{KeyWhole}
	switch item.Type {
	case "book_note", "lesson_note", "note":
		if strings.TrimSpace(first) != "" {
			item.Parts = append(item.Parts, KeyBody)
		}
	case "book_excerpt", "lesson_highlight", "annotation":
		if strings.TrimSpace(first) != "" {
			item.Parts = append(item.Parts, KeyQuote)
		}
	}
	if (item.Type == "book_note" || item.Type == "lesson_note" || item.Type == "book_excerpt" || item.Type == "lesson_highlight" || item.Type == "annotation") && strings.TrimSpace(second) != "" {
		item.Parts = append(item.Parts, KeyCommentary)
	}
	if item.Type == "passage" {
		p := strings.Split(item.Key, "/")
		if len(p) == 4 {
			item.Label = p[1] + " " + p[2]
			if p[3] != "chapter" {
				item.Label += ":" + p[3]
			}
		}
	}
	if item.Type == "bible_book" {
		for _, book := range BibleBooks {
			if item.Key == book.ID {
				item.Label = book.Name
				break
			}
		}
	}
	if item.Type == "passage" || item.Type == "bible_book" {
		item.searchLabel = item.Label
	}
	return item, nil
}

// pickerResult presents exactly one target per search result. Resolution keeps
// the complete part list so previously saved references remain valid.
func pickerResult(item GardenPickerItem) (GardenPickerItem, bool) {
	part, content := KeyWhole, ""
	switch item.Type {
	case "book_note", "lesson_note":
		part, content = KeyBody, item.first
		if !containsPart(item.Parts, part) {
			part, content = KeyCommentary, item.second
		}
	case "note": // Pineapple notes
		part, content = KeyBody, item.first
	case "book_excerpt", "lesson_highlight":
		part, content = KeyQuote, item.first
	case "annotation":
		part, content = KeyCommentary, item.second
	}
	if !containsPart(item.Parts, part) {
		return item, false
	}
	item.Parts = []KeyID{part}
	item.Content = strings.TrimSpace(RedactMentions(content))
	return item, true
}

// ValidSearchKind validates the catalog's whole command names. Compatibility
// aliases are retained for callers that have not yet refreshed their catalog.
func ValidSearchKind(kind string) bool {
	if kind == "" || kind == "all" {
		return true
	}
	for _, tag := range tagCatalog {
		if strings.TrimPrefix(tag.Name, "@") == kind {
			return true
		}
	}
	switch kind {
	case "virtual", "audible", "note", "highlight", "verse", "booknote", "pineapple", "nbvb":
		return true
	}
	return false
}

func normalizeSearch(s string) string {
	var b strings.Builder
	space := false
	for _, r := range strings.ToLower(s) {
		if unicode.IsMark(r) {
			continue
		}
		if unicode.IsLetter(r) || unicode.IsNumber(r) {
			if space && b.Len() > 0 {
				b.WriteByte(' ')
			}
			b.WriteRune(r)
			space = false
		} else {
			space = true
		}
	}
	return b.String()
}

// fuzzyRank accepts abbreviations, adjacent transpositions and small typos.
// Lower values are better. It never removes or reorders candidate words for
// literal content matching, which is handled separately.
func fuzzyRank(query, candidate string) (int, bool) {
	q, c := normalizeSearch(query), normalizeSearch(candidate)
	if q == "" {
		return 0, true
	}
	if q == c {
		return 0, true
	}
	if strings.Contains(c, q) {
		return 1, true
	}
	qw, cw := strings.Fields(q), strings.Fields(c)
	pos, score := 0, 0
	for _, word := range qw {
		best, next := 1000, -1
		for i := pos; i < len(cw); i++ {
			if strings.HasPrefix(cw[i], word) {
				best, next = 2, i+1
				break
			}
			d := editDistance([]rune(word), []rune(cw[i]))
			threshold := 1
			if utf8.RuneCountInString(word) >= 6 {
				threshold = 2
			}
			if d <= threshold && d+3 < best {
				best, next = d+3, i+1
			}
		}
		if next < 0 {
			return 0, false
		}
		score += best
		pos = next
	}
	return score, true
}

func editDistance(a, b []rune) int {
	if len(a) > 200 || len(b) > 200 {
		return 1000
	}
	prev := make([]int, len(b)+1)
	var previousPrevious []int
	for j := range prev {
		prev[j] = j
	}
	for i, ca := range a {
		row := make([]int, len(b)+1)
		row[0] = i + 1
		for j, cb := range b {
			cost := 0
			if ca != cb {
				cost = 1
			}
			row[j+1] = min(row[j]+1, prev[j+1]+1, prev[j]+cost)
			if i > 0 && j > 0 && a[i] == b[j-1] && a[i-1] == b[j] {
				row[j+1] = min(row[j+1], previousPrevious[j-1]+1)
			}
		}
		previousPrevious, prev = prev, row
	}
	return prev[len(b)]
}

func searchCategory(kind string, item GardenPickerItem) bool {
	switch kind {
	case "all":
		return true
	case "n", "note":
		return item.Kind == "nbvb" || item.Kind == "nbook" || item.Kind == "ncourse" || item.Kind == "nvirtual" || item.Kind == "note"
	case "h", "highlight":
		return item.Kind == "hbook" || item.Kind == "hcourse" || item.Kind == "hvirtual"
	case "nbook", "ncourse", "nvirtual", "naudible", "nbvb", "hbook", "hcourse", "hvirtual", "book", "course":
		return item.Kind == kind
	case "booknote":
		return item.Kind == "nbook"
	case "virtuals", "virtual":
		return item.Kind == "virtual"
	case "audibles", "audible":
		return item.Kind == "audible"
	case "pauth":
		return item.Kind == "pauth"
	case "b", "verse":
		return item.Kind == "verse" || item.Kind == "bbook"
	case "bverse":
		return item.Kind == "verse" && !strings.HasSuffix(item.Key, "/chapter") && !strings.Contains(strings.TrimPrefix(item.Key, "v1/"), "-")
	case "bchapter":
		return item.Kind == "verse" && strings.HasSuffix(item.Key, "/chapter")
	case "bbook":
		return item.Kind == "bbook"
	case "pineapple":
		return item.App == "pineapple"
	}
	return false
}

func searchRank(kind, query string, item GardenPickerItem) (int, bool) {
	if !searchCategory(kind, item) {
		return 0, false
	}
	label, context := item.searchLabel, item.searchContext
	if label == "" {
		label = item.Label
	}
	if context == "" {
		context = item.Context
	}
	if kind == "n" || kind == "note" || kind == "nbook" || kind == "ncourse" || kind == "nvirtual" || kind == "naudible" || kind == "h" || kind == "highlight" || kind == "hbook" || kind == "hcourse" || kind == "hvirtual" {
		if item.Kind == "nbvb" {
			left, right, hasBar := strings.Cut(query, "|")
			if !hasBar {
				return bibleNoteRank(query, item)
			}
			rank, ok := bibleNoteRank(left, item)
			if !ok {
				return 0, false
			}
			q := normalizeSearch(right)
			if q == "" {
				return rank, true
			}
			for _, text := range item.verseText {
				if strings.Contains(normalizeSearch(text), q) {
					return rank, true
				}
			}
			return 0, false
		}
		left, right, _ := strings.Cut(query, "|")
		rank, ok := fuzzyRank(left, label)
		if !ok {
			return 0, false
		}
		literal := normalizeSearch(right)
		if literal != "" && !strings.Contains(normalizeSearch(item.first), literal) && !strings.Contains(normalizeSearch(item.second), literal) {
			return 0, false
		}
		return rank, true
	}
	if kind == "nbvb" {
		return bibleNoteRank(query, item)
	}
	if kind == "book" || kind == "course" || kind == "virtuals" || kind == "virtual" || kind == "audibles" || kind == "audible" || kind == "pauth" {
		q := normalizeSearch(query)
		return 0, q == "" || strings.Contains(normalizeSearch(label), q) || kind != "pauth" && strings.Contains(normalizeSearch(context), q)
	}
	if kind == "all" {
		q := normalizeSearch(query)
		return 0, q == "" || strings.Contains(normalizeSearch(label+" "+context+" "+item.first+" "+item.second), q)
	}
	return fuzzyRank(query, label)
}

func bibleNoteRank(query string, item GardenPickerItem) (int, bool) {
	label := item.searchLabel
	if label == "" {
		label = item.Label
	}
	if score, ok := fuzzyRank(query, label); ok {
		return score, true
	}
	queryBook, queryChapter, queryVerse, colon := bibleQuery(query)
	itemBook, itemChapter, itemVerse, _ := bibleQuery(label)
	if queryChapter > 0 && itemChapter == queryChapter && (queryVerse == 0 || queryVerse == itemVerse) {
		for _, book := range BibleBooks {
			if book.ID == itemBook {
				if score, ok := bibleBookRank(queryBook, book); ok {
					return score, true
				}
				break
			}
		}
	}
	if !colon {
		for _, book := range BibleBooks {
			if book.ID == itemBook {
				if score, ok := bibleBookRank(queryBook, book); ok {
					return score, true
				}
				break
			}
		}
	}
	q := normalizeSearch(query)
	if q != "" {
		for _, text := range item.verseText {
			if strings.Contains(normalizeSearch(text), q) {
				return 5, true
			}
		}
	}
	return 0, false
}

// SearchGarden scopes all native candidates to the owner, then filters and
// ranks before pagination. before is a one-based offset in ranked results.
func SearchGarden(ctx context.Context, db Queryer, owner int64, query, kind string, before int64, limit int) ([]GardenPickerItem, error) {
	if db == nil || owner <= 0 || before < 0 || limit < 1 || limit > 501 || len(query) > 800 || !utf8.ValidString(query) {
		return nil, fmt.Errorf("invalid search")
	}
	if kind == "" {
		kind = "all"
	}
	if !ValidSearchKind(kind) {
		return nil, fmt.Errorf("invalid search")
	}
	// Keep the internal category and legacy API clients unchanged.
	if kind == "nvbv" {
		kind = "nbvb"
	}
	sources, err := pickerSources(ctx, db)
	if err != nil {
		return nil, err
	}
	statement := `SELECT id,app,source_type,source_key,kind,label,context,first_part,second_part FROM (` + sources + `) x WHERE user_id=?`
	rows, err := db.QueryContext(ctx, statement, owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	type ranked struct {
		item GardenPickerItem
		rank int
	}
	items := []ranked{}
	var notes []GardenPickerItem
	for rows.Next() {
		item, err := scanGardenItem(rows)
		if err != nil {
			return nil, err
		}
		if item.Type == "passage" && !validPassageKey(item.Key) || item.Type == "bible_book" && !canonicalBooks[item.Key] {
			continue
		}
		if kind == "b" || kind == "bbook" || kind == "bchapter" || kind == "bverse" || kind == "verse" {
			continue
		}
		if item.Kind == "nbvb" && (kind == "nbvb" || kind == "n" || kind == "note") {
			notes = append(notes, item)
			continue
		}
		rank, ok := searchRank(kind, query, item)
		if !ok {
			continue
		}
		item, ok = pickerResult(item)
		if !ok {
			continue
		}
		items = append(items, ranked{item, rank})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if err := rows.Close(); err != nil {
		return nil, err
	}
	if len(notes) > 0 {
		byID := map[string][]int{}
		for i, item := range notes {
			byID[item.Key] = append(byID[item.Key], i)
		}
		for start := 0; start < len(notes); start += batchSize {
			end := min(start+batchSize, len(notes))
			args := []any{owner}
			for _, item := range notes[start:end] {
				args = append(args, item.Key)
			}
			// Bennana gives the shared chapter precedence over a personal copy
			// of the same translation, even if a particular verse is missing.
			// Query the authoritative rows directly so edits and deletions are
			// visible immediately and another user's translations stay private.
			statement := `SELECT n.id,v.body FROM bennana_notes n
 JOIN bennana_chapters c ON c.user_id IN (777,n.user_id) AND c.book_id=n.book AND c.chapter=n.chapter
 JOIN bennana_verses v ON v.chapter_id=c.id AND v.verse=n.verse
 WHERE n.user_id=? AND n.id IN (` + placeholders(end-start) + `)
 AND (c.user_id=777 OR NOT EXISTS (SELECT 1 FROM bennana_chapters shared_c JOIN bennana_verses shared_v ON shared_v.chapter_id=shared_c.id WHERE shared_c.user_id=777 AND shared_c.book_id=c.book_id AND shared_c.chapter=c.chapter AND shared_c.translation_id=c.translation_id))`
			verses, err := db.QueryContext(ctx, statement, args...)
			if err != nil {
				return nil, err
			}
			for verses.Next() {
				var id int64
				var body string
				if err := verses.Scan(&id, &body); err != nil {
					verses.Close()
					return nil, err
				}
				for _, index := range byID[strconv.FormatInt(id, 10)] {
					notes[index].verseText = append(notes[index].verseText, body)
				}
			}
			if err := verses.Err(); err != nil {
				verses.Close()
				return nil, err
			}
			if err := verses.Close(); err != nil {
				return nil, err
			}
		}
		for _, item := range notes {
			if rank, ok := searchRank(kind, query, item); ok {
				if item, ok = pickerResult(item); ok {
					items = append(items, ranked{item, rank})
				}
			}
		}
	}
	candidates := bibleCandidates(query, kind)
	if kind == "bverse" {
		textCandidates, err := bibleVerseTextCandidates(ctx, db, owner, query)
		if err != nil {
			return nil, err
		}
		byKey := make(map[string]int, len(candidates))
		for i, candidate := range candidates {
			byKey[candidate.Key] = i
		}
		for _, candidate := range textCandidates {
			if i, ok := byKey[candidate.Key]; ok {
				candidates[i].Content = candidate.Content
				if candidate.score < candidates[i].score {
					candidates[i].score = candidate.score
				}
			} else {
				candidates = append(candidates, candidate)
			}
		}
	}
	for _, candidate := range candidates {
		items = append(items, ranked{candidate, candidate.score})
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].rank != items[j].rank {
			return items[i].rank < items[j].rank
		}
		if items[i].item.Context != items[j].item.Context && (items[i].item.Context == "Bible book" || items[j].item.Context == "Bible book") {
			return items[i].item.Context == "Bible book"
		}
		if items[i].item.Label != items[j].item.Label {
			return items[i].item.Label < items[j].item.Label
		}
		if items[i].item.ID != items[j].item.ID {
			return items[i].item.ID < items[j].item.ID
		}
		if items[i].item.App != items[j].item.App {
			return items[i].item.App < items[j].item.App
		}
		if items[i].item.Type != items[j].item.Type {
			return items[i].item.Type < items[j].item.Type
		}
		return items[i].item.Key < items[j].item.Key
	})
	if before > int64(len(items)) {
		return []GardenPickerItem{}, nil
	}
	end := min(int(before)+limit, len(items))
	result := make([]GardenPickerItem, 0, end-int(before))
	for _, item := range items[int(before):end] {
		result = append(result, item.item)
	}
	return result, nil
}

// EnrichPassagePreviews fills missing previews for verse candidates using the
// caller's language, without replacing text that matched a search query.
func EnrichPassagePreviews(ctx context.Context, db Queryer, owner int64, language string, items []GardenPickerItem) error {
	if db == nil || owner <= 0 || len(items) == 0 {
		return nil
	}
	language = strings.TrimSpace(language)
	if language == "" {
		language = "eng"
	}
	type passageRef struct {
		book    string
		chapter int
	}
	chapters := map[passageRef]bool{}
	for _, item := range items {
		if item.Type == "passage_candidate" && item.Content == "" && item.Verse > 0 && item.Chapter > 0 && item.Book != "" {
			chapters[passageRef{item.Book, item.Chapter}] = true
		}
	}
	if len(chapters) == 0 {
		return nil
	}
	const sharedOwner = 777
	versesByChapter := make(map[passageRef]map[int]string, len(chapters))
	for ref := range chapters {
		rows, err := db.QueryContext(ctx, `SELECT v.verse, v.body FROM bennana_verses v JOIN (SELECT c.id FROM bennana_chapters c JOIN bennana_translations t ON t.id=c.translation_id WHERE c.book_id=? AND c.chapter=? AND t.language=? AND c.user_id IN (?,?) AND EXISTS (SELECT 1 FROM bennana_verses vv WHERE vv.chapter_id=c.id) ORDER BY (c.user_id=?) DESC LIMIT 1) chosen ON chosen.id=v.chapter_id ORDER BY v.verse`, ref.book, ref.chapter, language, sharedOwner, owner, sharedOwner)
		if err != nil {
			return err
		}
		verses := map[int]string{}
		for rows.Next() {
			var number int
			var body string
			if err := rows.Scan(&number, &body); err != nil {
				rows.Close()
				return err
			}
			verses[number] = body
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		if err := rows.Close(); err != nil {
			return err
		}
		versesByChapter[ref] = verses
	}
	for i := range items {
		if items[i].Type == "passage_candidate" && items[i].Content == "" && items[i].Verse > 0 {
			if body, ok := versesByChapter[passageRef{items[i].Book, items[i].Chapter}][items[i].Verse]; ok {
				items[i].Content = strings.TrimSpace(RedactMentions(body))
			}
		}
	}
	return nil
}

func containsPart(parts []string, part string) bool {
	for _, value := range parts {
		if value == part {
			return true
		}
	}
	return false
}

func ResolveGarden(ctx context.Context, db Queryer, owner int64, ids []int64) (map[int64]GardenPickerItem, error) {
	items := make(map[int64]GardenPickerItem)
	if db == nil || owner <= 0 || len(ids) > 1000 {
		return nil, ErrUnavailable
	}
	if len(ids) == 0 {
		return items, nil
	}
	sources, err := pickerSources(ctx, db)
	if err != nil {
		return nil, err
	}
	args := []any{owner}
	for _, id := range ids {
		args = append(args, id)
	}
	statement := `SELECT id,app,source_type,source_key,kind,label,context,first_part,second_part FROM (` + sources + `) x WHERE user_id=? AND id IN (` + strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",") + `)`
	rows, err := db.QueryContext(ctx, statement, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		item, err := scanGardenItem(rows)
		if err != nil {
			return nil, err
		}
		if item.Type == "passage" && !validPassageKey(item.Key) || item.Type == "bible_book" && !canonicalBooks[item.Key] {
			continue
		}
		id, _ := strconv.ParseInt(item.ID, 10, 64)
		items[id] = item
	}
	return items, rows.Err()
}

// KeyLabels returns current presentation labels keyed by immutable decimal ID.
func KeyLabels(ctx context.Context, db Queryer) (map[string]string, error) {
	rows, err := db.QueryContext(ctx, `SELECT id,label FROM garden_synapse_keys ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	labels := map[string]string{}
	for rows.Next() {
		var id int64
		var label string
		if err := rows.Scan(&id, &label); err != nil {
			return nil, err
		}
		labels[strconv.FormatInt(id, 10)] = label
	}
	return labels, rows.Err()
}

// Include Pineapple only after its optional migration is installed.
func pickerSources(ctx context.Context, db Queryer) (string, error) {
	var count int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name='pineapple_notes'`).Scan(&count); err != nil {
		return "", err
	}
	if count == 0 {
		return gardenPickerSources, nil
	}
	return gardenPickerSources + `
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'note',COALESCE(NULLIF(p.title,''),NULLIF(LEFT(TRIM(p.body),100),''),'Untitled'),'Pineapple note',p.body,''
 FROM garden_neurons g JOIN pineapple_notes p ON g.app='pineapple' AND g.source_type='note' AND CAST(g.source_key AS CHAR)=CAST(p.id AS CHAR) AND p.user_id=g.user_id WHERE g.deleted_at IS NULL`, nil
}

// LookupIdentity finds an active graph identity without creating one.
func LookupIdentity(ctx context.Context, db Queryer, identity Identity) (int64, error) {
	id, retired, err := ReadIdentity(ctx, db, identity)
	if err != nil {
		return 0, err
	}
	if retired {
		return 0, ErrUnavailable
	}
	return id, nil
}

// ReadIdentity also reports retired identities for maintenance operations.
func ReadIdentity(ctx context.Context, db Queryer, identity Identity) (int64, bool, error) {
	if db == nil || !identity.valid() {
		return 0, false, ErrUnavailable
	}
	var id int64
	var retired bool
	err := db.QueryRowContext(ctx, `SELECT id, deleted_at IS NOT NULL FROM garden_neurons WHERE user_id=? AND app=? AND source_type=? AND source_key=?`, identity.UserID, identity.App, identity.SourceType, []byte(identity.SourceKey)).Scan(&id, &retired)
	if err == sql.ErrNoRows {
		return 0, false, ErrUnavailable
	}
	return id, retired, err
}
