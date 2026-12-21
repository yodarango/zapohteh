package garden

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"sort"
	"strconv"
	"strings"
)

// EnsureNeuron registers an already verified native identity in the caller's
// transaction. A retired source key is never silently revived.
func EnsureNeuron(ctx context.Context, tx *sql.Tx, identity Identity) (int64, error) {
	if tx == nil || !identity.valid() {
		return 0, ErrUnavailable
	}
	_, err := tx.ExecContext(ctx, `INSERT INTO garden_neurons (user_id, app, source_type, source_key)
		VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE id=id`, identity.UserID, identity.App, identity.SourceType, []byte(identity.SourceKey))
	if err != nil {
		return 0, err
	}
	var id int64
	var retired sql.NullString
	err = tx.QueryRowContext(ctx, `SELECT id, deleted_at FROM garden_neurons
		WHERE user_id=? AND app=? AND source_type=? AND source_key=? FOR UPDATE`, identity.UserID, identity.App, identity.SourceType, []byte(identity.SourceKey)).Scan(&id, &retired)
	if err != nil {
		return 0, err
	}
	if retired.Valid {
		return 0, ErrRetired
	}
	return id, nil
}

// RetireNeuron retains incoming links and removes the retired item's outgoing
// links, including self-links. Repeating the operation is safe.
func RetireNeuron(ctx context.Context, tx *sql.Tx, userID, id int64) error {
	if tx == nil || userID <= 0 || id <= 0 {
		return ErrUnavailable
	}
	var found int64
	if err := tx.QueryRowContext(ctx, `SELECT id FROM garden_neurons WHERE user_id=? AND id=? FOR UPDATE`, userID, id).Scan(&found); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrUnavailable
		}
		return err
	}
	if _, err := tx.ExecContext(ctx, `UPDATE garden_neurons SET deleted_at=COALESCE(deleted_at, UTC_TIMESTAMP(6)) WHERE user_id=? AND id=?`, userID, id); err != nil {
		return err
	}
	_, err := tx.ExecContext(ctx, `DELETE FROM garden_synapses WHERE user_id=? AND source_id=?`, userID, id)
	return err
}

type graphIdentity struct {
	id         int64
	app        string
	sourceType string
	key        string
	retired    bool
}

// SyncField reconciles one committed native field with its stored distinct
// targets. The native row must already be locked by the calling adapter. New
// targets are validated; existing unavailable targets remain unchanged.
func SyncField(ctx context.Context, tx *sql.Tx, userID, sourceID int64, field, text string) error {
	if tx == nil || userID <= 0 || sourceID <= 0 {
		return ErrUnavailable
	}
	var source graphIdentity
	var retired sql.NullString
	err := tx.QueryRowContext(ctx, `SELECT id, app, source_type, source_key, deleted_at FROM garden_neurons WHERE user_id=? AND id=? FOR UPDATE`, userID, sourceID).Scan(&source.id, &source.app, &source.sourceType, &source.key, &retired)
	if errors.Is(err, sql.ErrNoRows) || err == nil && retired.Valid {
		return ErrUnavailable
	}
	if err != nil {
		return err
	}
	spec, ok := sourceRegistry[source.app+"/"+source.sourceType]
	if !ok || !spec.fields[field] {
		return ErrUnavailable
	}
	rows, err := tx.QueryContext(ctx, `SELECT target_id, target_key_id FROM garden_synapses WHERE user_id=? AND source_id=? AND source_field=?`, userID, sourceID, field)
	if err != nil {
		return err
	}
	old := make(map[Target]bool)
	for rows.Next() {
		var target Target
		if err := rows.Scan(&target.ID, &target.Part); err != nil {
			rows.Close()
			return err
		}
		old[target] = true
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	if err := rows.Close(); err != nil {
		return err
	}
	now := make(map[Target]bool)
	var added []Target
	for _, target := range ParseMentions(text).Targets {
		now[target] = true
		if !old[target] {
			added = append(added, target)
		}
	}
	sort.Slice(added, func(i, j int) bool {
		if added[i].ID == added[j].ID {
			return added[i].Part < added[j].Part
		}
		return added[i].ID < added[j].ID
	})
	if err := validateNewTargets(ctx, tx, userID, added); err != nil {
		return err
	}
	for target := range old {
		if !now[target] {
			if _, err := tx.ExecContext(ctx, `DELETE FROM garden_synapses WHERE user_id=? AND source_id=? AND source_field=? AND target_id=? AND target_key_id=?`, userID, sourceID, field, target.ID, target.Part); err != nil {
				return err
			}
		}
	}
	for _, target := range added {
		if _, err := tx.ExecContext(ctx, `INSERT INTO garden_synapses(user_id, source_id, source_field, target_id, target_key_id) VALUES (?, ?, ?, ?, ?)`, userID, sourceID, field, target.ID, target.Part); err != nil {
			return err
		}
	}
	return nil
}

// SyncEmptyField clears outgoing links for a field whose native value is known
// to be empty at insertion time.
func SyncEmptyField(ctx context.Context, tx *sql.Tx, userID, sourceID int64, field string) error {
	return SyncField(ctx, tx, userID, sourceID, field, "")
}

const batchSize = 250

// Queries are fixed in code; no identifier is ever derived from a database row
// or request. The only generated SQL consists of placeholders.
var nativeQueries = map[string]string{
	"zapohteh/book":             `SELECT id, '', '' FROM books WHERE user_id=? AND id IN (%s)`,
	"zapohteh/lesson":           `SELECT id, '', '' FROM courses WHERE user_id=? AND id IN (%s)`,
	"zapohteh/audible":          `SELECT id, '', '' FROM audibles WHERE user_id=? AND id IN (%s)`,
	"zapohteh/author":           `SELECT id, '', '' FROM authors WHERE user_id=? AND id IN (%s)`,
	"zapohteh/book_note":        `SELECT n.id, n.body, n.comment_text FROM book_notes n JOIN books b ON b.id=n.book_id AND b.user_id=n.user_id WHERE n.user_id=? AND b.review_required=0 AND n.id IN (%s)`,
	"zapohteh/book_excerpt":     `SELECT n.id, n.content, n.comment_text FROM book_excerpts n JOIN books b ON b.id=n.book_id AND b.user_id=n.user_id WHERE n.user_id=? AND b.review_required=0 AND n.id IN (%s)`,
	"zapohteh/lesson_note":      `SELECT n.id, n.body, n.comment_text FROM notes n JOIN courses c ON c.id=n.course_id WHERE n.user_id=? AND c.review_required=0 AND (c.user_id=n.user_id OR EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id=c.id AND cc.user_id=n.user_id AND cc.status='accepted')) AND n.id IN (%s)`,
	"zapohteh/lesson_highlight": `SELECT n.id, n.text, COALESCE(n.note,'') FROM course_highlights n JOIN courses c ON c.id=n.course_id WHERE n.user_id=? AND c.review_required=0 AND (c.user_id=n.user_id OR EXISTS (SELECT 1 FROM course_collaborators cc WHERE cc.course_id=c.id AND cc.user_id=n.user_id AND cc.status='accepted')) AND n.id IN (%s)`,
	"bennana/annotation":        `SELECT id, text, COALESCE(note,'') FROM bennana_notes WHERE user_id=? AND id IN (%s)`,
	"pineapple/note":            `SELECT id, body, '' FROM pineapple_notes WHERE user_id=? AND id IN (%s)`,
}

var targetQueries = func() map[string]string {
	result := make(map[string]string, len(nativeQueries))
	for kind, query := range nativeQueries {
		result[kind] = query
	}
	result["zapohteh/book"] = `SELECT id, '', '' FROM books WHERE user_id=? AND review_required=0 AND id IN (%s)`
	result["zapohteh/lesson"] = `SELECT id, '', '' FROM courses WHERE user_id=? AND review_required=0 AND id IN (%s)`
	return result
}()

// Part availability follows the persisted character data, not merely SQL's
// space-only TRIM. NUL and invalid bytes are non-whitespace content.
func hasContent(value string) bool { return strings.TrimSpace(value) != "" }

// EnsureSource verifies the native source in the same transaction before
// registering its graph identity. Callers lock the native row first.
func EnsureSource(ctx context.Context, tx *sql.Tx, identity Identity) (int64, error) {
	if tx == nil || !identity.valid() {
		return 0, ErrUnavailable
	}
	kind := identity.App + "/" + identity.SourceType
	if kind == "bennana/passage" && !validPassageKey(identity.SourceKey) {
		return 0, ErrUnavailable
	}
	if kind != "bennana/passage" && kind != "bennana/bible_book" {
		query := nativeQueries[kind]
		if query == "" {
			return 0, ErrUnavailable
		}
		var id int64
		var first, second string
		nativeID, err := strconv.ParseInt(identity.SourceKey, 10, 64)
		if err != nil {
			return 0, ErrUnavailable
		}
		if err := tx.QueryRowContext(ctx, fmt.Sprintf(query, "?"), identity.UserID, nativeID).Scan(&id, &first, &second); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return 0, ErrUnavailable
			}
			return 0, err
		}
	}
	return EnsureNeuron(ctx, tx, identity)
}

// EnsureNumeric is a convenience for app adapters after inserting a native row.
func EnsureNumeric(ctx context.Context, tx *sql.Tx, userID int64, app, sourceType string, id int64) (int64, error) {
	if id <= 0 {
		return 0, ErrUnavailable
	}
	return EnsureSource(ctx, tx, Identity{UserID: userID, App: app, SourceType: sourceType, SourceKey: strconv.FormatInt(id, 10)})
}

// RetireSource retires a source identity if one was previously registered.
// The native row must be locked before this function is called.
func RetireSource(ctx context.Context, tx *sql.Tx, identity Identity) error {
	if tx == nil || !identity.valid() {
		return ErrUnavailable
	}
	var id int64
	err := tx.QueryRowContext(ctx, `SELECT id FROM garden_neurons WHERE user_id=? AND app=? AND source_type=? AND source_key=? FOR UPDATE`, identity.UserID, identity.App, identity.SourceType, []byte(identity.SourceKey)).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	return RetireNeuron(ctx, tx, identity.UserID, id)
}

// RetireBookCascade retires the book and all native children that MySQL will
// cascade, using each child's actual owner. It runs before the book is deleted.
func RetireBookCascade(ctx context.Context, tx *sql.Tx, owner, bookID int64) error {
	if tx == nil || owner <= 0 || bookID <= 0 {
		return ErrUnavailable
	}
	if err := retireRows(ctx, tx, `SELECT user_id,id FROM book_notes WHERE book_id=? ORDER BY user_id,id FOR UPDATE`, "book_note", bookID); err != nil {
		return err
	}
	if err := retireRows(ctx, tx, `SELECT user_id,id FROM book_excerpts WHERE book_id=? ORDER BY user_id,id FOR UPDATE`, "book_excerpt", bookID); err != nil {
		return err
	}
	return RetireSource(ctx, tx, Identity{UserID: owner, App: "zapohteh", SourceType: "book", SourceKey: strconv.FormatInt(bookID, 10)})
}

// RetireLessonCascade includes annotations written by collaborators. Their
// actual authors remain owners of their graph identities.
func RetireLessonCascade(ctx context.Context, tx *sql.Tx, owner, lessonID int64) error {
	if tx == nil || owner <= 0 || lessonID <= 0 {
		return ErrUnavailable
	}
	if err := retireRows(ctx, tx, `SELECT user_id,id FROM notes WHERE course_id=? ORDER BY user_id,id FOR UPDATE`, "lesson_note", lessonID); err != nil {
		return err
	}
	if err := retireRows(ctx, tx, `SELECT user_id,id FROM course_highlights WHERE course_id=? ORDER BY user_id,id FOR UPDATE`, "lesson_highlight", lessonID); err != nil {
		return err
	}
	return RetireSource(ctx, tx, Identity{UserID: owner, App: "zapohteh", SourceType: "lesson", SourceKey: strconv.FormatInt(lessonID, 10)})
}

// RetireHighlightCategory handles the existing category cascade to lesson
// highlights. Book excerpts are intentionally not retired: their FK is SET NULL.
func RetireHighlightCategory(ctx context.Context, tx *sql.Tx, categoryID int64) error {
	if tx == nil || categoryID <= 0 {
		return ErrUnavailable
	}
	return retireRows(ctx, tx, `SELECT user_id,id FROM course_highlights WHERE highlight_id=? ORDER BY user_id,id FOR UPDATE`, "lesson_highlight", categoryID)
}

func retireRows(ctx context.Context, tx *sql.Tx, query, sourceType string, args ...any) error {
	rows, err := tx.QueryContext(ctx, query, args...)
	if err != nil {
		return err
	}
	var identities []Identity
	for rows.Next() {
		var owner, id int64
		if err := rows.Scan(&owner, &id); err != nil {
			rows.Close()
			return err
		}
		identities = append(identities, Identity{UserID: owner, App: "zapohteh", SourceType: sourceType, SourceKey: strconv.FormatInt(id, 10)})
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return err
	}
	if err := rows.Close(); err != nil {
		return err
	}
	for _, identity := range identities {
		if err := RetireSource(ctx, tx, identity); err != nil {
			return err
		}
	}
	return nil
}

func placeholders(n int) string { return strings.TrimSuffix(strings.Repeat("?,", n), ",") }

// RenameKey changes display metadata only. The key's ID, links and markers
// remain unchanged. The caller commits the transaction.
func RenameKey(ctx context.Context, tx *sql.Tx, id int64, label string) error {
	if tx == nil || id <= 0 || label == "" || len(label) > 64 || strings.Contains(label, ",") || strings.TrimSpace(label) != label {
		return ErrUnavailable
	}
	for _, c := range label {
		if c < 0x20 || c > 0x7e {
			return ErrUnavailable
		}
	}
	var old, previous string
	if err := tx.QueryRowContext(ctx, `SELECT label,previous_labels FROM garden_synapse_keys WHERE id=? FOR UPDATE`, id).Scan(&old, &previous); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrUnavailable
		}
		return err
	}
	if old == label {
		return nil
	}
	if previous != "" {
		previous += ","
	}
	previous += old
	if len(previous) > 65535 {
		return errors.New("Garden key label history is full")
	}
	_, err := tx.ExecContext(ctx, `UPDATE garden_synapse_keys SET label=?,previous_labels=?,updated_at=UTC_TIMESTAMP(6) WHERE id=?`, label, previous, id)
	return err
}

func validateTargets(ctx context.Context, tx *sql.Tx, userID int64, targets []Target) (map[Target]bool, error) {
	ids := make([]int64, 0, len(targets))
	for _, target := range targets {
		if len(ids) == 0 || ids[len(ids)-1] != target.ID {
			ids = append(ids, target.ID)
		}
	}
	identities := make(map[int64]graphIdentity, len(ids))
	for start := 0; start < len(ids); start += batchSize {
		end := min(start+batchSize, len(ids))
		args := []any{userID}
		for _, id := range ids[start:end] {
			args = append(args, id)
		}
		query := `SELECT id, app, source_type, source_key, deleted_at IS NOT NULL FROM garden_neurons WHERE user_id=? AND id IN (` + placeholders(end-start) + `) ORDER BY id FOR SHARE`
		rows, err := tx.QueryContext(ctx, query, args...)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var identity graphIdentity
			if err := rows.Scan(&identity.id, &identity.app, &identity.sourceType, &identity.key, &identity.retired); err != nil {
				rows.Close()
				return nil, err
			}
			identities[identity.id] = identity
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		rows.Close()
	}
	type nativeItem struct{ graphID, nativeID int64 }
	groups := make(map[string][]nativeItem)
	available := make(map[int64]map[string]bool)
	for _, id := range ids {
		identity, ok := identities[id]
		if !ok || identity.retired || !(Identity{UserID: userID, App: identity.app, SourceType: identity.sourceType, SourceKey: identity.key}).valid() {
			continue
		}
		kind := identity.app + "/" + identity.sourceType
		if kind == "bennana/passage" && !validPassageKey(identity.key) {
			continue
		}
		if kind == "bennana/passage" || kind == "bennana/bible_book" {
			available[id] = map[string]bool{KeyWhole: true}
			continue
		}
		nativeID, err := strconv.ParseInt(identity.key, 10, 64)
		if err != nil || targetQueries[kind] == "" {
			continue
		}
		groups[kind] = append(groups[kind], nativeItem{id, nativeID})
	}
	kinds := make([]string, 0, len(groups))
	for kind := range groups {
		kinds = append(kinds, kind)
	}
	sort.Strings(kinds)
	for _, kind := range kinds {
		items := groups[kind]
		for start := 0; start < len(items); start += batchSize {
			end := min(start+batchSize, len(items))
			args := []any{userID}
			graphByNative := make(map[int64]int64, end-start)
			for _, item := range items[start:end] {
				args = append(args, item.nativeID)
				graphByNative[item.nativeID] = item.graphID
			}
			// A locking read observes the current native row, not an earlier
			// REPEATABLE READ snapshot. Concurrent conflicting writers may deadlock;
			// MySQL aborts one complete transaction and callers surface the error.
			rows, err := tx.QueryContext(ctx, fmt.Sprintf(targetQueries[kind], placeholders(end-start))+" FOR SHARE", args...)
			if err != nil {
				return nil, err
			}
			for rows.Next() {
				var id int64
				var first, second string
				if err := rows.Scan(&id, &first, &second); err != nil {
					rows.Close()
					return nil, err
				}
				parts := map[string]bool{KeyWhole: true}
				if hasContent(first) {
					parts[KeyBody] = true
					parts[KeyQuote] = true
				}
				if hasContent(second) {
					parts[KeyCommentary] = true
				}
				available[graphByNative[id]] = parts
			}
			if err := rows.Err(); err != nil {
				rows.Close()
				return nil, err
			}
			rows.Close()
		}
	}
	result := make(map[Target]bool, len(targets))
	for _, target := range targets {
		identity := identities[target.ID]
		result[target] = sourceRegistry[identity.app+"/"+identity.sourceType].parts[target.Part] && available[target.ID][target.Part]
	}
	return result, nil
}

func validateNewTargets(ctx context.Context, tx *sql.Tx, userID int64, targets []Target) error {
	valid, err := validateTargets(ctx, tx, userID, targets)
	if err != nil {
		return err
	}
	for _, target := range targets {
		if !valid[target] {
			return ErrUnavailable
		}
	}
	return nil
}

// ValidateTargets checks current ownership and part availability for display
// and selection. Database errors remain distinct from unavailable references.
func ValidateTargets(ctx context.Context, tx *sql.Tx, userID int64, targets []Target) (map[Target]bool, error) {
	if tx == nil || userID <= 0 || len(targets) > 10000 {
		return nil, ErrUnavailable
	}
	ordered := append([]Target(nil), targets...)
	sort.Slice(ordered, func(i, j int) bool {
		if ordered[i].ID == ordered[j].ID {
			return ordered[i].Part < ordered[j].Part
		}
		return ordered[i].ID < ordered[j].ID
	})
	return validateTargets(ctx, tx, userID, ordered)
}

// Reference is one distinct source-field to target-part edge.
type Reference struct {
	SourceID  int64
	Field     string
	TargetID  int64
	Part      KeyID
	Available bool
}

// Outgoing returns one owner-scoped page of links from an active source. The
// cursor is an offset into the ordered edge list; callers should use a stable
// transaction if writes can happen while paging.
func Outgoing(ctx context.Context, tx *sql.Tx, userID, sourceID int64, offset, limit int) ([]Reference, error) {
	return readReferences(ctx, tx, userID, sourceID, offset, limit, false)
}

// Backlinks returns one page of links to an accessible target, excluding
// retired or inaccessible sources. Retired targets remain visible as
// unavailable when traversing an authorized surviving source.
func Backlinks(ctx context.Context, tx *sql.Tx, userID, targetID int64, offset, limit int) ([]Reference, error) {
	return readReferences(ctx, tx, userID, targetID, offset, limit, true)
}

func readReferences(ctx context.Context, tx *sql.Tx, userID, id int64, offset, limit int, incoming bool) ([]Reference, error) {
	if tx == nil || userID <= 0 || id <= 0 || offset < 0 || limit <= 0 || limit > 500 {
		return nil, ErrUnavailable
	}
	anchor := []Target{{ID: id, Part: KeyWhole}}
	valid, err := validateTargets(ctx, tx, userID, anchor)
	if err != nil {
		return nil, err
	}
	if !incoming && !valid[anchor[0]] {
		return nil, ErrUnavailable
	}
	if incoming && !valid[anchor[0]] {
		// Incoming links to retired targets are retained for auditing and appear
		// unavailable when traversing their source. Do not expose backlinks via
		// an endpoint whose original access can no longer be established.
		return nil, ErrUnavailable
	}
	query := `SELECT e.source_id, e.source_field, e.target_id, e.target_key_id FROM garden_synapses e JOIN garden_neurons n ON n.user_id=e.user_id AND n.id=e.source_id AND n.deleted_at IS NULL WHERE e.user_id=? AND e.source_id=? ORDER BY e.source_field,e.target_id,e.target_key_id LIMIT ? OFFSET ?`
	if incoming {
		query = `SELECT e.source_id, e.source_field, e.target_id, e.target_key_id FROM garden_synapses e JOIN garden_neurons n ON n.user_id=e.user_id AND n.id=e.source_id AND n.deleted_at IS NULL WHERE e.user_id=? AND e.target_id=? ORDER BY e.source_id,e.source_field,e.target_key_id LIMIT ? OFFSET ?`
	}
	result := make([]Reference, 0, limit)
	// Offset counts only visible edges. Fetch further chunks when revoked source
	// access removes entries, so callers never mistake a filtered page for EOF.
	for rawOffset, skipped := 0, 0; ; {
		rows, err := tx.QueryContext(ctx, query, userID, id, batchSize, rawOffset)
		if err != nil {
			return nil, err
		}
		var edges []Reference
		for rows.Next() {
			var edge Reference
			if err := rows.Scan(&edge.SourceID, &edge.Field, &edge.TargetID, &edge.Part); err != nil {
				rows.Close()
				return nil, err
			}
			edges = append(edges, edge)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		if err := rows.Close(); err != nil {
			return nil, err
		}
		var sources, targets []Target
		for _, edge := range edges {
			sources = append(sources, Target{ID: edge.SourceID, Part: KeyWhole})
			targets = append(targets, Target{ID: edge.TargetID, Part: edge.Part})
		}
		sort.Slice(sources, func(i, j int) bool { return sources[i].ID < sources[j].ID })
		sort.Slice(targets, func(i, j int) bool { return targets[i].ID < targets[j].ID })
		validSources, err := validateTargets(ctx, tx, userID, sources)
		if err != nil {
			return nil, err
		}
		validTargets, err := validateTargets(ctx, tx, userID, targets)
		if err != nil {
			return nil, err
		}
		for _, edge := range edges {
			if !validSources[Target{ID: edge.SourceID, Part: KeyWhole}] {
				continue
			}
			if skipped < offset {
				skipped++
				continue
			}
			edge.Available = validTargets[Target{ID: edge.TargetID, Part: edge.Part}]
			result = append(result, edge)
			if len(result) == limit {
				return result, nil
			}
		}
		if len(edges) < batchSize {
			return result, nil
		}
		rawOffset += len(edges)
	}
}

// CheckSchema verifies the required tables, column shapes, indexes and owner
// foreign keys without executing DDL.
func CheckSchema(ctx context.Context, db *sql.DB) error {
	if db == nil {
		return errors.New("Garden schema is unavailable; run the migration")
	}
	type column struct {
		table, name, dataType, columnType, nullable string
		max                                         int64
	}
	want := []column{
		{"garden_neurons", "id", "bigint", "bigint", "NO", 0},
		{"garden_neurons", "user_id", "bigint", "bigint", "NO", 0},
		{"garden_neurons", "app", "varchar", "varchar(48)", "NO", 48},
		{"garden_neurons", "source_type", "varchar", "varchar(64)", "NO", 64},
		{"garden_neurons", "source_key", "varbinary", "varbinary(512)", "NO", 512},
		{"garden_neurons", "created_at", "datetime", "datetime(6)", "NO", 0},
		{"garden_neurons", "deleted_at", "datetime", "datetime(6)", "YES", 0},
		{"garden_synapses", "user_id", "bigint", "bigint", "NO", 0},
		{"garden_synapses", "source_id", "bigint", "bigint", "NO", 0},
		{"garden_synapses", "source_field", "varchar", "varchar(64)", "NO", 64},
		{"garden_synapses", "target_id", "bigint", "bigint", "NO", 0},
		{"garden_synapses", "target_key_id", "bigint", "bigint", "NO", 0},
		{"garden_synapses", "created_at", "datetime", "datetime(6)", "NO", 0},
		{"garden_synapse_keys", "id", "bigint", "bigint", "NO", 0},
		{"garden_synapse_keys", "label", "varchar", "varchar(64)", "NO", 64},
		{"garden_synapse_keys", "previous_labels", "text", "text", "NO", 65535},
		{"garden_synapse_keys", "created_at", "datetime", "datetime(6)", "NO", 0},
		{"garden_synapse_keys", "updated_at", "datetime", "datetime(6)", "NO", 0},
		{"garden_verse_texts", "owner_id", "bigint", "bigint", "NO", 0},
		{"garden_verse_texts", "book", "varchar", "varchar(64)", "NO", 64},
		{"garden_verse_texts", "chapter", "int", "int", "NO", 0},
		{"garden_verse_texts", "verse", "int", "int", "NO", 0},
		{"garden_verse_texts", "language", "varchar", "varchar(16)", "NO", 16},
		{"garden_verse_texts", "body", "longtext", "longtext", "NO", 4294967295},
	}
	for _, expected := range want {
		var dataType, columnType, nullable, collation string
		var max int64
		err := db.QueryRowContext(ctx, `SELECT DATA_TYPE,COLUMN_TYPE,IS_NULLABLE,COALESCE(CHARACTER_MAXIMUM_LENGTH,0),COALESCE(COLLATION_NAME,'') FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND COLUMN_NAME=?`, expected.table, expected.name).Scan(&dataType, &columnType, &nullable, &max, &collation)
		if err != nil || dataType != expected.dataType || columnType != expected.columnType || nullable != expected.nullable || max != expected.max || dataType == "varchar" && collation != "ascii_bin" {
			return errors.New("Garden schema is missing or incompatible; run the reviewed migration")
		}
	}
	type index struct {
		table, name, columns string
		unique               int
	}
	indexes := []index{
		{"garden_neurons", "PRIMARY", "id", 0}, {"garden_neurons", "garden_source", "user_id,app,source_type,source_key", 0},
		{"garden_neurons", "garden_owner_id", "user_id,id", 0}, {"garden_synapses", "PRIMARY", "user_id,source_id,source_field,target_id,target_key_id", 0},
		{"garden_synapses", "garden_incoming", "user_id,target_id,source_id", 1},
		{"garden_synapse_keys", "PRIMARY", "id", 0}, {"garden_synapse_keys", "garden_key_label", "label", 0},
		{"garden_verse_texts", "PRIMARY", "owner_id,book,chapter,verse,language", 0},
	}
	for _, expected := range indexes {
		var columns sql.NullString
		var nonUnique sql.NullInt64
		err := db.QueryRowContext(ctx, `SELECT GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX SEPARATOR ','), MIN(NON_UNIQUE) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND INDEX_NAME=?`, expected.table, expected.name).Scan(&columns, &nonUnique)
		if err != nil || !columns.Valid || columns.String != expected.columns || !nonUnique.Valid || nonUnique.Int64 != int64(expected.unique) {
			return errors.New("Garden schema indexes are missing or incompatible; run the reviewed migration")
		}
	}
	for _, fk := range []struct{ table, name, parent, columns, referenced string }{
		{"garden_neurons", "garden_owner_fk", "users", "user_id", "id"},
		{"garden_synapses", "garden_from_fk", "garden_neurons", "user_id,source_id", "user_id,id"},
		{"garden_synapses", "garden_to_fk", "garden_neurons", "user_id,target_id", "user_id,id"},
	} {
		var parent, cols, refs, rule sql.NullString
		err := db.QueryRowContext(ctx, `SELECT MIN(k.REFERENCED_TABLE_NAME),GROUP_CONCAT(k.COLUMN_NAME ORDER BY k.ORDINAL_POSITION SEPARATOR ','),GROUP_CONCAT(k.REFERENCED_COLUMN_NAME ORDER BY k.ORDINAL_POSITION SEPARATOR ','),MIN(r.DELETE_RULE) FROM information_schema.KEY_COLUMN_USAGE k JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA=k.CONSTRAINT_SCHEMA AND r.TABLE_NAME=k.TABLE_NAME AND r.CONSTRAINT_NAME=k.CONSTRAINT_NAME WHERE k.CONSTRAINT_SCHEMA=DATABASE() AND k.TABLE_NAME=? AND k.CONSTRAINT_NAME=?`, fk.table, fk.name).Scan(&parent, &cols, &refs, &rule)
		if err != nil || !parent.Valid || parent.String != fk.parent || !cols.Valid || cols.String != fk.columns || !refs.Valid || refs.String != fk.referenced || !rule.Valid || rule.String != "CASCADE" {
			return errors.New("Garden schema foreign keys are missing or incompatible; run the reviewed migration")
		}
	}
	var keyFK int
	err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM information_schema.KEY_COLUMN_USAGE WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='garden_synapses' AND CONSTRAINT_NAME='garden_key_fk' AND COLUMN_NAME='target_key_id' AND REFERENCED_TABLE_NAME='garden_synapse_keys' AND REFERENCED_COLUMN_NAME='id'`).Scan(&keyFK)
	if err != nil || keyFK != 1 {
		return errors.New("Garden key foreign key is missing or incompatible")
	}
	var keyCount int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM garden_synapse_keys WHERE id IN (1,2,3,4)`).Scan(&keyCount); err != nil || keyCount != 4 {
		return errors.New("Garden stable keys are missing")
	}
	return nil
}

// CheckSchemaOrPending is restricted to an explicit read-only maintenance
// preview. A half-installed schema is always an error.
func CheckSchemaOrPending(ctx context.Context, db *sql.DB) (bool, error) {
	if db == nil {
		return false, errors.New("Garden database is unavailable")
	}
	var count int
	if err := db.QueryRowContext(ctx, `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('garden_neurons','garden_synapses')`).Scan(&count); err != nil {
		return false, err
	}
	if count == 0 {
		return true, nil
	}
	if count != 2 {
		return false, errors.New("Garden schema is partially present")
	}
	if err := CheckSchema(ctx, db); err != nil {
		return false, err
	}
	return false, nil
}
