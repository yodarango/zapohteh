package api

import (
	"context"
	"database/sql"
	"fmt"
	"strconv"
	"strings"

	"zapohteh/internal/garden"
)

// Keep these adapter queries cross-checked with Bennana's physical-table
// picker; they intentionally bypass neither application's authentication.

// gardenPickerSources is a fixed allowlist. Each branch enforces the native
// ownership and access rules before a graph identity can be returned.
const gardenPickerSources = `
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR) source_key,'book' kind,b.title label,b.author context,'' first_part,'' second_part
 FROM garden_neurons g JOIN books b ON g.app='zapohteh' AND g.source_type='book' AND CAST(g.source_key AS CHAR)=CAST(b.id AS CHAR) AND b.user_id=g.user_id AND b.review_required=0 WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),IF(c.source='ai','course','virtual'),c.title,'','', ''
 FROM garden_neurons g JOIN courses c ON g.app='zapohteh' AND g.source_type='lesson' AND CAST(g.source_key AS CHAR)=CAST(c.id AS CHAR) AND c.user_id=g.user_id AND c.review_required=0 AND c.source IN ('ai','doc','web') WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'audible',a.title,COALESCE(a.author,''),'',''
 FROM garden_neurons g JOIN audibles a ON g.app='zapohteh' AND g.source_type='audible' AND CAST(g.source_key AS CHAR)=CAST(a.id AS CHAR) AND a.user_id=g.user_id WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'note',b.title,'Book note',n.body,n.comment_text
 FROM garden_neurons g JOIN book_notes n ON g.app='zapohteh' AND g.source_type='book_note' AND CAST(g.source_key AS CHAR)=CAST(n.id AS CHAR) AND n.user_id=g.user_id JOIN books b ON b.id=n.book_id AND b.user_id=n.user_id AND b.review_required=0 WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'highlight',b.title,'Book highlight',n.content,COALESCE(n.comment_text,'')
 FROM garden_neurons g JOIN book_excerpts n ON g.app='zapohteh' AND g.source_type='book_excerpt' AND CAST(g.source_key AS CHAR)=CAST(n.id AS CHAR) AND n.user_id=g.user_id JOIN books b ON b.id=n.book_id AND b.user_id=n.user_id AND b.review_required=0 WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'note',c.title,'Lesson note',n.body,COALESCE(n.comment_text,'')
 FROM garden_neurons g JOIN notes n ON g.app='zapohteh' AND g.source_type='lesson_note' AND CAST(g.source_key AS CHAR)=CAST(n.id AS CHAR) AND n.user_id=g.user_id JOIN courses c ON c.id=n.course_id AND c.review_required=0 AND (c.user_id=n.user_id OR EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id=c.id AND cc.user_id=n.user_id AND cc.status='accepted')) WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'highlight',c.title,'Lesson highlight',n.text,COALESCE(n.note,'')
 FROM garden_neurons g JOIN course_highlights n ON g.app='zapohteh' AND g.source_type='lesson_highlight' AND CAST(g.source_key AS CHAR)=CAST(n.id AS CHAR) AND n.user_id=g.user_id JOIN courses c ON c.id=n.course_id AND c.review_required=0 AND (c.user_id=n.user_id OR EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id=c.id AND cc.user_id=n.user_id AND cc.status='accepted')) WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'annotation',CONCAT(n.book,' ',n.chapter,IF(n.verse>0,CONCAT(':',n.verse),'')),'Bible annotation',n.text,COALESCE(n.note,'')
 FROM garden_neurons g JOIN bennana_notes n ON g.app='bennana' AND g.source_type='annotation' AND CAST(g.source_key AS CHAR)=CAST(n.id AS CHAR) AND n.user_id=g.user_id WHERE g.deleted_at IS NULL
UNION ALL
SELECT g.id,g.user_id,g.app,g.source_type,CAST(g.source_key AS CHAR),'verse',CAST(g.source_key AS CHAR CHARACTER SET utf8mb4) COLLATE utf8mb4_0900_bin,'Bible passage','',''
 FROM garden_neurons g WHERE g.app='bennana' AND g.source_type='passage' AND g.deleted_at IS NULL`

type gardenPickerConn struct {
	DB     *sql.DB
	UserID uint
}

type GardenPickerItem struct {
	ID      string   `json:"id"`
	App     string   `json:"app"`
	Type    string   `json:"type"`
	Label   string   `json:"label"`
	Context string   `json:"context"`
	Parts   []string `json:"parts"`
	Key     string   `json:"-"`
	Kind    string   `json:"-"`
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
	item.Label = boundedGardenLabel(garden.RedactMentions(item.Label))
	item.Context = boundedGardenLabel(garden.RedactMentions(item.Context))
	item.Parts = []string{"whole"}
	switch item.Type {
	case "book_note", "lesson_note":
		if strings.TrimSpace(first) != "" {
			item.Parts = append(item.Parts, "body")
		}
	case "book_excerpt", "lesson_highlight", "annotation":
		if strings.TrimSpace(first) != "" {
			item.Parts = append(item.Parts, "quote")
		}
	}
	if (item.Kind == "note" || item.Kind == "highlight" || item.Kind == "annotation") && strings.TrimSpace(second) != "" {
		item.Parts = append(item.Parts, "commentary")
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
	return item, nil
}

// SearchGarden is read-only and scoped to this connection's authenticated user.
// Ordering by graph ID gives stable keyset pagination without JS number conversion.
func (u *gardenPickerConn) SearchGarden(ctx context.Context, query, kind string, before int64, limit int) ([]GardenPickerItem, error) {
	if u == nil || u.DB == nil || u.UserID == 0 || before < 0 || limit < 1 || limit > 51 {
		return nil, fmt.Errorf("invalid search")
	}
	// Nonblank filtering occurs before LIMIT, including Unicode whitespace. Go's
	// TrimSpace remains authoritative when assembling the part list.
	blank := `^[[:space:]\x{0085}\x{00A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}]*$`
	statement := `SELECT id,app,source_type,source_key,kind,label,context,first_part,second_part FROM (` + gardenPickerSources + `) x WHERE user_id=? AND (?=0 OR id<?) AND (?='all' OR kind=? OR (? IN ('note','highlight') AND kind='annotation') OR (?='note' AND kind='highlight')) AND (? <> 'highlight' OR NOT REGEXP_LIKE(first_part, ?)) AND (? <> 'note' OR kind='note' OR NOT REGEXP_LIKE(second_part, ?)) AND (?='' OR LOCATE(LOWER(?),LOWER(CONCAT(label,' ',context,' ',first_part,' ',second_part)))>0 OR (kind='verse' AND LOCATE(LOWER(REPLACE(?,' ','/')),LOWER(source_key))>0)) ORDER BY id DESC LIMIT ?`
	rows, err := u.DB.QueryContext(ctx, statement, u.UserID, before, before, kind, kind, kind, kind, kind, blank, kind, blank, query, query, query, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]GardenPickerItem, 0, limit)
	for rows.Next() {
		item, err := scanGardenItem(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (u *gardenPickerConn) ResolveGarden(ctx context.Context, ids []int64) (map[int64]GardenPickerItem, error) {
	items := make(map[int64]GardenPickerItem)
	if u == nil || u.DB == nil || u.UserID == 0 || len(ids) == 0 || len(ids) > 100 {
		return items, nil
	}
	args := []any{u.UserID}
	for _, id := range ids {
		args = append(args, id)
	}
	statement := `SELECT id,app,source_type,source_key,kind,label,context,first_part,second_part FROM (` + gardenPickerSources + `) x WHERE user_id=? AND id IN (` + strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",") + `)`
	rows, err := u.DB.QueryContext(ctx, statement, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		item, err := scanGardenItem(rows)
		if err != nil {
			return nil, err
		}
		id, _ := strconv.ParseInt(item.ID, 10, 64)
		items[id] = item
	}
	return items, rows.Err()
}
